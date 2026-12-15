import {
  lockName,
  notifyProjects,
  openProject,
  ProjectError,
  writeMetadata,
} from "./opfs-projects"

const videoExtensions = [
  ".mp4",
  ".mov",
  ".mkv",
  ".webm",
  ".m4v",
  ".avi",
  ".ts",
  ".m2ts",
  ".3gp",
]
export const acceptedFiles = [
  ".mp3,.wav,.m4a,.aac,.flac,.ogg,.opus,.srt",
  ...videoExtensions,
].join(",")
export function isVideo(file: File) {
  return videoExtensions.some((ext) => file.name.toLowerCase().endsWith(ext))
}
const nameKey = (name: string) => name.normalize("NFC").toLowerCase()

export async function readWorkspace(id: string) {
  const { project, files } = await openProject(id)
  const entries: File[] = []
  const empty: string[] = []
  for await (const handle of files.values()) {
    if (handle.kind !== "file") continue
    try {
      const file = await (handle as FileSystemFileHandle).getFile()
      if (file.size) entries.push(file)
      else empty.push(file.name)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "NotFoundError"))
        throw error
    }
  }
  // A new OPFS file stays empty until the writable stream commits on close.
  if (empty.length) {
    await navigator.locks.request(
      lockName(id),
      { ifAvailable: true },
      async (lock) => {
        if (!lock) return
        for (const name of empty) {
          try {
            const handle = await files.getFileHandle(name)
            if (!(await handle.getFile()).size) await files.removeEntry(name)
          } catch {
            /* A stale placeholder can be cleaned up on the next refresh. */
          }
        }
      }
    )
  }
  return {
    project,
    files: entries.sort((a, b) =>
      a.name.localeCompare(b.name, "zh-CN", { numeric: true })
    ),
  }
}

export async function deleteProjectFile(id: string, file: File) {
  const warning = await navigator.locks.request(
    lockName(id),
    { ifAvailable: true },
    async (lock) => {
      if (!lock) throw new ProjectError("项目正在写入，请稍后再删除。")
      const { directory, project, files } = await openProject(id)
      const handle = await files.getFileHandle(file.name)
      const current = await handle.getFile()
      if (
        current.size !== file.size ||
        current.lastModified !== file.lastModified
      ) {
        throw new ProjectError("文件已变更，请重新确认后再删除。")
      }
      await files.removeEntry(file.name)
      try {
        await writeMetadata(directory, { ...project, updatedAt: Date.now() })
      } catch {
        return "文件已删除，项目更新时间未更新。"
      }
    }
  )
  notifyProjects()
  return warning
}

export async function importProjectFile(
  id: string,
  file: File,
  signal: AbortSignal,
  progress: (bytes: number) => void
) {
  const video = isVideo(file)
  const name = video ? file.name.replace(/\.[^.]+$/, ".mp3") : file.name
  const key = nameKey(name)
  if (!file.size) throw new ProjectError("不能导入空文件。")
  if (
    /[\\/]/.test(key) ||
    !acceptedFiles.split(",").some((ext) => key.endsWith(ext))
  ) {
    throw new ProjectError("请选择支持的视频、音频或 SRT 文件。")
  }
  const warning = await navigator.locks.request(
    lockName(id),
    { signal },
    async () => {
      const { directory, project, files } = await openProject(id)
      for await (const entry of files.values()) {
        if (nameKey(entry.name) !== key) continue
        if (
          entry.kind === "file" &&
          !(await (entry as FileSystemFileHandle).getFile()).size
        ) {
          await files.removeEntry(entry.name)
          continue
        }
        throw new ProjectError(
          `项目中已有「${entry.name}」，请将待导入文件改名后重试。`
        )
      }
      const estimate = video
        ? undefined
        : await navigator.storage.estimate?.().catch(() => undefined)
      if (
        estimate?.quota !== undefined &&
        estimate.usage !== undefined &&
        file.size > estimate.quota - estimate.usage
      ) {
        throw new DOMException("Insufficient storage", "QuotaExceededError")
      }
      signal.throwIfAborted()
      const target = await files.getFileHandle(name, { create: true })
      try {
        if (video) {
          const { extractMp3 } = await import("./video-mp3")
          await extractMp3(file, target, signal, (fraction) =>
            progress(fraction * file.size)
          )
          if (!(await target.getFile()).size)
            throw new ProjectError("未能生成 MP3。")
        } else {
          let bytes = 0
          let last = 0
          const counter = new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
              controller.enqueue(chunk)
              bytes += chunk.byteLength
              const now = performance.now()
              if (now - last >= 100 || bytes === file.size) {
                progress(bytes)
                last = now
              }
            },
          })
          const source = file.stream().pipeThrough(counter)
          await source.pipeTo(await target.createWritable(), { signal })
          if ((await target.getFile()).size !== file.size)
            throw new ProjectError("写入不完整，请重试。")
        }
      } catch (error) {
        await files.removeEntry(name).catch(() => {})
        if (
          video &&
          !signal.aborted &&
          !(error instanceof ProjectError) &&
          !(
            error instanceof DOMException && error.name === "QuotaExceededError"
          )
        ) {
          throw new ProjectError(
            "视频转 MP3 失败，请检查视频格式、音频编码和浏览器支持。"
          )
        }
        throw error
      }
      try {
        await writeMetadata(directory, { ...project, updatedAt: Date.now() })
      } catch {
        return "文件已保存，项目更新时间未更新。"
      }
    }
  )
  notifyProjects()
  return warning
}
