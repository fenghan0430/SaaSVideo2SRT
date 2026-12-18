import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from "mediabunny"
import { lockName, ProjectError, errorMessage } from "../lib/opfs-projects"
import {
  getProjectDirectory,
  readWaveform,
  waveformLock,
  writeWaveform,
  type WaveformJob,
  type WaveformReply,
} from "../lib/opfs-waveforms"
import { PeakAccumulator } from "../lib/waveform-peaks"

function send(reply: WaveformReply) {
  self.postMessage(reply)
}

async function decode(
  file: File,
  jobId: number,
  write: (block: Int16Array<ArrayBuffer>) => Promise<void>
) {
  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(file),
  })
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track || !(await track.canDecode()))
      throw new ProjectError("当前浏览器无法在后台解码此音频。")
    const duration = await track.getDurationFromMetadata()
    const estimate = await navigator.storage.estimate?.().catch(() => undefined)
    if (
      duration &&
      estimate?.quota !== undefined &&
      estimate.usage !== undefined &&
      duration * 4572 > estimate.quota - estimate.usage
    ) {
      throw new ProjectError("浏览器存储空间不足，无法生成波形。")
    }
    let peaks: PeakAccumulator | undefined
    let planes: Float32Array[] = []
    let last = 0
    for await (const sample of new AudioSampleSink(track).samples()) {
      try {
        peaks ??= new PeakAccumulator(sample.sampleRate, write)
        if (peaks.rate !== sample.sampleRate)
          throw new ProjectError("暂不支持采样率变化的音频。")
        if (
          planes.length !== sample.numberOfChannels ||
          planes[0].length < sample.numberOfFrames
        ) {
          planes = Array.from(
            { length: sample.numberOfChannels },
            () => new Float32Array(sample.numberOfFrames)
          )
        }
        for (const [planeIndex, plane] of planes.entries()) {
          sample.copyTo(plane, { planeIndex, format: "f32-planar" })
        }
        await peaks.add(planes, sample.numberOfFrames, sample.timestamp)
        const now = performance.now()
        if (duration && duration > 0 && now - last >= 100) {
          send({
            jobId,
            state: "generating",
            percent: Math.min(99, Math.floor((100 * peaks.seconds) / duration)),
          })
          last = now
        }
      } finally {
        sample.close()
      }
    }
    if (!peaks) throw new ProjectError("音频中没有可读取的样本。")
    await peaks.finish()
    return {
      durationSeconds: peaks.seconds,
      channelCount: planes.length,
      sampleRate: peaks.rate,
    }
  } finally {
    input.dispose()
  }
}

async function generate({ projectId, source, jobId }: WaveformJob) {
  const project = await getProjectDirectory(projectId)
  const files = await project.getDirectoryHandle("files")
  const verify = async () => {
    const file = await (await files.getFileHandle(source.name)).getFile()
    if (file.size !== source.size || file.lastModified !== source.lastModified)
      throw new ProjectError("音频文件已变更。")
    return file
  }
  const { file, root, directory } = await navigator.locks.request(
    lockName(projectId),
    async () => {
      const file = await verify()
      const root = await project.getDirectoryHandle("waveforms", {
        create: true,
      })
      const directory = await root.getDirectoryHandle(source.name, {
        create: true,
      })
      return { file, root, directory }
    }
  )
  const cached = await readWaveform(directory, source)
  if (cached) return cached
  send({ jobId, state: "generating" })
  try {
    return await writeWaveform(
      directory,
      source,
      (write) => decode(file, jobId, write),
      (publish) =>
        navigator.locks.request(lockName(projectId), async () => {
          await verify()
          await publish()
        })
    )
  } catch (error) {
    await root.removeEntry(source.name, { recursive: true }).catch(() => {})
    throw error
  }
}

self.onmessage = async ({ data }: MessageEvent<WaveformJob>) => {
  try {
    const result = await navigator.locks.request(
      waveformLock(data.projectId, data.source.name),
      () => generate(data)
    )
    send({ jobId: data.jobId, state: "ready", ...result })
  } catch (error) {
    send({
      jobId: data.jobId,
      state: "failed",
      reason: errorMessage(error, "波形生成失败，请重试。"),
    })
  }
}
