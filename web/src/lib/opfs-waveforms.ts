import type { FileReference } from "./opfs-projects"
import { bucketWidths, reducePeaks, swapIfNeeded } from "./waveform-peaks"

const version = 1
const format = "int16-le-minmax"
const manifestName = "manifest.json"
const levelName = (index: number) => `L${index}.bin`

type Manifest = {
  version: number
  source: FileReference
  durationSeconds: number
  sampleRate: number
  channelCount: number
  channelMode: "extrema"
  format: string
  levels: { file: string; bucketMs: number; count: number }[]
}

export type WaveformJob = {
  projectId: string
  source: FileReference
  jobId: number
}
export type WaveformStatus =
  | { state: "generating"; percent?: number }
  | {
      state: "ready"
      levels: File[]
      info: Pick<Manifest, "durationSeconds" | "sampleRate" | "channelCount">
    }
  | { state: "failed"; reason: string }
export type WaveformReply = WaveformStatus & { jobId: number }

export const waveformLock = (id: string, name: string) =>
  `videoasr:waveform:${id}:${name}`

export async function getProjectDirectory(id: string) {
  const root = await navigator.storage.getDirectory()
  const projects = await root.getDirectoryHandle("projects")
  return projects.getDirectoryHandle(id)
}

export async function removeWaveform(id: string, name: string) {
  await navigator.locks.request(waveformLock(id, name), async () => {
    const project = await getProjectDirectory(id)
    const files = await project.getDirectoryHandle("files")
    try {
      await files.getFileHandle(name)
      return // A new import already owns this name.
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "NotFoundError"))
        throw error
    }
    const root = await project.getDirectoryHandle("waveforms")
    await root.removeEntry(name, { recursive: true })
  })
}

// Recover when a tab closed between removing an audio file and cleaning up its cache.
export async function pruneWaveforms(id: string) {
  const project = await getProjectDirectory(id)
  const files = await project.getDirectoryHandle("files")
  const root = await project.getDirectoryHandle("waveforms")
  const names = new Set<string>()
  for await (const name of files.keys()) names.add(name)
  for await (const entry of root.values()) {
    if (entry.kind === "directory" && !names.has(entry.name)) {
      // removeWaveform rechecks the source under the same lock used by generation.
      await removeWaveform(id, entry.name).catch(() => {})
    }
  }
}

async function getLevelFiles(
  directory: FileSystemDirectoryHandle,
  manifest: Manifest
) {
  const files: File[] = []
  const count = manifest.levels[0].count
  if (!Number.isSafeInteger(count) || count <= 0)
    throw new Error("无效的波形长度")
  for (const [index, ms] of bucketWidths.entries()) {
    const level = manifest.levels[index]
    if (
      level.file !== levelName(index) ||
      level.bucketMs !== ms ||
      level.count !== Math.ceil(count / ms)
    )
      throw new Error("波形层级不匹配")
    const file = await (await directory.getFileHandle(level.file)).getFile()
    if (file.size !== level.count * 4) throw new Error("波形文件不完整")
    files.push(file)
  }
  return files
}

export async function readWaveform(
  directory: FileSystemDirectoryHandle,
  source: FileReference
) {
  try {
    const handle = await directory.getFileHandle(manifestName)
    const manifest: Manifest = JSON.parse(await (await handle.getFile()).text())
    if (
      manifest.version !== version ||
      manifest.format !== format ||
      manifest.channelMode !== "extrema" ||
      manifest.source.name !== source.name ||
      manifest.source.size !== source.size ||
      manifest.source.lastModified !== source.lastModified ||
      manifest.levels.length !== bucketWidths.length
    )
      return null
    const { durationSeconds, sampleRate, channelCount } = manifest
    return {
      levels: await getLevelFiles(directory, manifest),
      info: { durationSeconds, sampleRate, channelCount },
    }
  } catch {
    return null
  }
}

export async function writeWaveform(
  directory: FileSystemDirectoryHandle,
  source: FileReference,
  generate: (
    write: (block: Int16Array<ArrayBuffer>) => Promise<void>
  ) => Promise<
    Pick<Manifest, "durationSeconds" | "channelCount" | "sampleRate">
  >,
  commit: (publish: () => Promise<void>) => Promise<void>
) {
  try {
    await directory.removeEntry(manifestName)
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "NotFoundError"))
      throw error
  }
  const levels = bucketWidths.map((bucketMs, i) => ({
    file: levelName(i),
    bucketMs,
    count: 0,
  }))
  const streams: FileSystemWritableFileStream[] = []
  try {
    for (const level of levels) {
      const handle = await directory.getFileHandle(level.file, { create: true })
      streams.push(await handle.createWritable())
    }
    const info = await generate(async (block) => {
      let data = block
      for (const [index, stream] of streams.entries()) {
        const next = index + 1 < streams.length ? reducePeaks(data) : null
        levels[index].count += data.length / 2
        swapIfNeeded(data)
        await stream.write(data)
        if (next) data = next
      }
    })
    await Promise.all(streams.map((stream) => stream.close()))
    const manifest: Manifest = {
      version,
      source,
      ...info,
      channelMode: "extrema",
      format,
      levels,
    }
    const files = await getLevelFiles(directory, manifest)
    await commit(async () => {
      const handle = await directory.getFileHandle(manifestName, {
        create: true,
      })
      const stream = await handle.createWritable()
      streams.push(stream)
      await stream.write(JSON.stringify(manifest, null, 2))
      await stream.close()
    })
    return { levels: files, info }
  } catch (error) {
    await Promise.allSettled(streams.map((stream) => stream.abort()))
    throw error
  }
}
