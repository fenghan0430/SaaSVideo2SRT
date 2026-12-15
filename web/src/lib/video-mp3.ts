import { registerMp3Encoder } from "@mediabunny/mp3-encoder"
import {
  ALL_FORMATS,
  AudioBufferSink,
  AudioBufferSource,
  BlobSource,
  Input,
  type InputAudioTrack,
  Mp3OutputFormat,
  Output,
  StreamTarget,
  type StreamTargetChunk,
} from "mediabunny"
import { ProjectError } from "./opfs-projects"

registerMp3Encoder()

const sampleRate = 44100
const bitrate = 128000

// Keep just one render window and the next decoded buffer from each track.
async function* mixTracks(tracks: InputAudioTrack[], signal: AbortSignal) {
  const streams = tracks.map((track) => new AudioBufferSink(track).buffers())
  try {
    const heads = await Promise.all(streams.map((stream) => stream.next()))
    let start = Math.min(
      ...heads.map((head) => head.value?.timestamp ?? Infinity)
    )
    while (heads.some((head) => !head.done)) {
      signal.throwIfAborted()
      const context = new OfflineAudioContext(2, sampleRate * 2, sampleRate)
      const end = start + context.length / sampleRate
      const gain = context.createGain()
      gain.gain.value = 1 / tracks.length
      gain.connect(context.destination)
      let last = start
      for (const [index, stream] of streams.entries()) {
        while (true) {
          signal.throwIfAborted()
          const frame = heads[index].value
          if (!frame || frame.timestamp >= end) break
          const until = frame.timestamp + frame.buffer.duration
          if (until > start) {
            const source = context.createBufferSource()
            source.buffer = frame.buffer
            source.connect(gain)
            source.start(
              Math.max(0, frame.timestamp - start),
              Math.max(0, start - frame.timestamp)
            )
            last = Math.max(last, until)
          }
          if (until > end) break
          heads[index] = await stream.next()
        }
      }
      const rendered = await context.startRendering()
      const frames = heads.some((head) => !head.done)
        ? rendered.length
        : Math.round((last - start) * sampleRate)
      if (frames <= 0) break
      if (frames < rendered.length) {
        const tail = context.createBuffer(2, frames, sampleRate)
        for (const channel of [0, 1])
          tail.copyToChannel(
            rendered.getChannelData(channel).subarray(0, frames),
            channel
          )
        yield tail
      } else yield rendered
      start = end
    }
  } finally {
    await Promise.all(streams.map((stream) => stream.return()))
  }
}

export async function extractMp3(
  file: File,
  target: FileSystemFileHandle,
  signal: AbortSignal,
  progress: (fraction: number) => void
) {
  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(file),
  })
  const abort = () => input.dispose()
  signal.throwIfAborted()
  signal.addEventListener("abort", abort, { once: true })
  try {
    const tracks = await input.getAudioTracks()
    if (!tracks.length) throw new ProjectError("视频没有音轨，无法提取 MP3。")
    for (const track of tracks) {
      if (!(await track.canDecode()))
        throw new ProjectError("当前浏览器无法解码此视频的音轨。")
    }
    const duration =
      ((await input.getDurationFromMetadata(tracks)) ??
        (await input.computeDuration(tracks))) -
      (await input.getFirstTimestamp(tracks))
    const estimate = await navigator.storage.estimate?.().catch(() => undefined)
    if (
      estimate?.quota !== undefined &&
      estimate.usage !== undefined &&
      (duration * bitrate) / 8 > estimate.quota - estimate.usage
    ) {
      throw new DOMException("Insufficient storage", "QuotaExceededError")
    }
    signal.throwIfAborted()
    const writable = await target.createWritable()
    // Only commit OPFS after a successful finalize, even if the muxer closes on cancel.
    const stream = new WritableStream<StreamTargetChunk>({
      write: (chunk) => writable.write(chunk),
    })
    const output = new Output({
      format: new Mp3OutputFormat(),
      target: new StreamTarget(stream, {
        chunked: true,
        chunkSize: 256 * 1024,
      }),
    })
    try {
      const audio = new AudioBufferSource({
        codec: "mp3",
        bitrate,
        bitrateMode: "constant",
        transform: { numberOfChannels: 2, sampleRate },
      })
      output.addAudioTrack(audio)
      await output.start()
      let seconds = 0
      let lastUpdate = 0
      const append = async (buffer: AudioBuffer) => {
        signal.throwIfAborted()
        await audio.add(buffer)
        seconds += buffer.duration
        if (duration > 0 && performance.now() - lastUpdate > 100) {
          progress(Math.min(0.99, seconds / duration))
          lastUpdate = performance.now()
        }
      }
      if (tracks.length === 1) {
        for await (const { buffer } of new AudioBufferSink(tracks[0]).buffers())
          await append(buffer)
      } else {
        for await (const buffer of mixTracks(tracks, signal))
          await append(buffer)
      }
      signal.throwIfAborted()
      if (!seconds) throw new ProjectError("视频中没有可读取的音频。")
      await output.finalize()
      signal.throwIfAborted()
      progress(1)
      await writable.close()
    } catch (error) {
      if (output.state === "started") await output.cancel().catch(() => {})
      await writable.abort().catch(() => {})
      throw error
    }
  } finally {
    signal.removeEventListener("abort", abort)
    input.dispose()
  }
}
