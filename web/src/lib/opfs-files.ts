import { removeWaveform } from "./opfs-waveforms"
import { forgetHandle, storeHandle, type LocalHandle } from "./video-handles"
import type { LocalProject, VideoLink } from "./opfs-projects"
import { readSubtitles, serialize, type Cue } from "./subtitles"
import {
  type FileReference,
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

export function videoFor(project: LocalProject, audio?: FileReference) {
  return project.audioProperties?.find((p) => sameFile(p.audio, audio))?.video
}
function assignVideo(project: LocalProject, audio: File, video?: VideoLink) {
  project.audioProperties = (project.audioProperties ?? []).filter(
    (p) => p.audio.name !== audio.name
  )
  if (video)
    project.audioProperties.push({ audio: fileReference(audio), video })
}
export async function saveVideoLink(
  id: string,
  audio: File,
  previous: VideoLink | undefined,
  video: VideoLink | undefined,
  handle?: LocalHandle,
  requireCurrent = false,
  name = audio.name
) {
  const warning = await navigator.locks.request(lockName(id), async () => {
    const { project, directory, files } = await openProject(id)
    const current = videoFor(project, audio)
    if (
      !sameFile(
        audio,
        await (await files.getFileHandle(audio.name)).getFile()
      ) ||
      current?.bindingId !== previous?.bindingId ||
      current?.offsetMs !== previous?.offsetMs ||
      (requireCurrent && !sameFile(project.timeline?.audio, audio))
    )
      throw new ProjectError("音频或绑定已变化，请重新选择。")
    const source = (await files.getFileHandle(
      audio.name
    )) as FileSystemFileHandle & { move?(name: string): Promise<void> }
    const rename = name !== audio.name
    if (rename) {
      if (
        !name.endsWith(audio.name.slice(audio.name.lastIndexOf("."))) ||
        /[\\/]/.test(name)
      )
        throw new ProjectError("音频名称无效。")
      for await (const entry of files.values()) {
        if (entry.name !== audio.name && nameKey(entry.name) === nameKey(name))
          throw new ProjectError(`项目中已有「${entry.name}」，请换一个名称。`)
      }
      if (!source.move) throw new ProjectError("当前浏览器不支持项目文件改名。")
      await source.move(name)
    }
    try {
      const next = rename ? await source.getFile() : audio
      if (rename) {
        assignVideo(project, audio)
        if (sameFile(project.timeline?.audio, audio))
          project.timeline = { audio: fileReference(next) }
      }
      assignVideo(project, next, video)
      await writeMetadata(directory, { ...project, updatedAt: Date.now() })
    } catch (error) {
      if (rename) await source.move!(audio.name)
      throw error
    }
    if (rename) void removeWaveform(id, audio.name).catch(() => {})
    if (previous && previous.bindingId !== video?.bindingId)
      await forgetHandle(id, previous.bindingId)
    if (video && handle)
      return storeHandle(id, video.bindingId, handle).then(
        () => "",
        () => "绑定已保存，但浏览器无法记住文件句柄，重开需重新定位。"
      )
    return ""
  })
  notifyProjects()
  return warning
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

export function fileReference({ name, size, lastModified }: FileReference) {
  return { name, size, lastModified }
}

export function sameFile(a?: FileReference, b?: FileReference) {
  return (
    a?.name === b?.name &&
    a?.size === b?.size &&
    a?.lastModified === b?.lastModified
  )
}

export function isProjectAudio(file: File) {
  return /\.(mp3|wav|m4a|aac|flac|ogg|opus)$/i.test(file.name)
}

export function isSubtitle(file: File) {
  return /\.srt$/i.test(file.name)
}

export async function saveSubtitleFile(id: string, source: File, cues: Cue[]) {
  if (!cues.length || !isSubtitle(source))
    throw new ProjectError("无法用空字幕覆盖文件。")
  const text = serialize(cues)
  const parsed = await readSubtitles(new File([text], source.name))
  if (
    parsed.readonly ||
    parsed.cues.length !== cues.length ||
    parsed.cues.some(
      (c, i) =>
        c.text !== cues[i].text ||
        c.start !== cues[i].start ||
        c.end !== cues[i].end
    )
  )
    throw new ProjectError("字幕校验失败，未覆盖文件。")
  return navigator.locks.request(lockName(id), async () => {
    const { directory, project, files } = await openProject(id)
    const handle = await files.getFileHandle(source.name)
    const current = await handle.getFile()
    if (!sameFile(project.subtitle, source))
      throw new ProjectError("字幕已在其他窗口变更，请先下载副本。")
    // After a metadata write failure only retry the reference update for identical bytes.
    if (!sameFile(current, source)) {
      if ((await current.text()) !== text)
        throw new ProjectError("文件已变更，已停止覆盖，请下载副本。")
    } else {
      const stream = await handle.createWritable()
      try {
        await stream.write(text)
        await stream.close()
      } catch (error) {
        await stream.abort().catch(() => {})
        throw error
      }
    }
    const saved = await handle.getFile()
    if ((await saved.text()) !== text)
      throw new ProjectError("写回校验失败，请下载副本。")
    await writeMetadata(directory, {
      ...project,
      subtitle: fileReference(saved),
      updatedAt: Date.now(),
    })
    return saved
  })
}

export async function saveSelection(
  id: string,
  kind: "audio" | "subtitle",
  previous: FileReference | undefined,
  next: File | null
) {
  await navigator.locks.request(
    lockName(id),
    { ifAvailable: true },
    async (lock) => {
      if (!lock) throw new ProjectError("项目正在写入，请稍后重试。")
      const { directory, project, files } = await openProject(id)
      const audio = kind === "audio"
      if (
        !sameFile(audio ? project.timeline?.audio : project.subtitle, previous)
      ) {
        throw new ProjectError("文件选择已在其他窗口更新，请刷新后重试。")
      }
      if (next) {
        const handle = await files.getFileHandle(next.name)
        if (
          !(audio ? isProjectAudio(next) : isSubtitle(next)) ||
          !sameFile(next, await handle.getFile())
        ) {
          throw new ProjectError("文件已变更，请刷新后重新放入。")
        }
        if (audio) project.timeline = { audio: fileReference(next) }
        else project.subtitle = fileReference(next)
      } else if (audio) {
        delete project.timeline
      } else {
        delete project.subtitle
      }
      await writeMetadata(directory, { ...project, updatedAt: Date.now() })
    }
  )
  notifyProjects()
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
      const link = videoFor(project, file)
      if (link) {
        assignVideo(project, file)
        await forgetHandle(id, link.bindingId)
      }
      if (sameFile(project.timeline?.audio, file)) delete project.timeline
      if (sameFile(project.subtitle, file)) delete project.subtitle
      try {
        await writeMetadata(directory, { ...project, updatedAt: Date.now() })
      } catch {
        return "文件已删除，项目更新时间未更新。"
      }
    }
  )
  notifyProjects()
  if (isProjectAudio(file)) {
    // Release the project lock and notify running workers before waiting for cache cleanup.
    void removeWaveform(id, file.name).catch(() => {})
  }
  return warning
}

export async function importProjectFile(
  id: string,
  file: File,
  signal: AbortSignal,
  progress: (bytes: number) => void,
  binding?: { handle?: LocalHandle; onBound: (link: VideoLink) => void }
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
      const link: VideoLink | undefined = video
        ? {
            ...fileReference(file),
            bindingId: crypto.randomUUID(),
            offsetMs: 0,
            origin: "extracted",
          }
        : undefined
      if (link) assignVideo(project, await target.getFile(), link)
      try {
        await writeMetadata(directory, { ...project, updatedAt: Date.now() })
      } catch {
        return link
          ? "MP3 已保存，但视频关联写入失败，请从音频属性重新绑定。"
          : "文件已保存，项目更新时间未更新。"
      }
      if (link) {
        binding?.onBound(link)
        if (!binding?.handle) return "原片已关联，重开项目需重新定位。"
        try {
          await storeHandle(id, link.bindingId, binding.handle)
        } catch {
          return "原片已关联，浏览器无法保存句柄，重开需重新定位。"
        }
      }
    }
  )
  notifyProjects()
  return warning
}
