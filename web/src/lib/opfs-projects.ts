import { forgetHandle } from "./video-handles"
export type FileReference = Pick<File, "name" | "size" | "lastModified">
export type VideoLink = FileReference & {
  bindingId: string
  offsetMs: number
  origin: "extracted" | "manual"
  durationMs?: number
  width?: number
  height?: number
}
export type AudioProperty = { audio: FileReference; video: VideoLink }

function validReference(file?: FileReference) {
  return (
    file &&
    typeof file.name === "string" &&
    Number.isSafeInteger(file.size) &&
    Number.isFinite(file.lastModified)
  )
}

export type LocalProject = {
  schemaVersion: 1
  id: string
  name: string
  description: string
  createdAt: number
  updatedAt: number
  timeline?: { audio: FileReference }
  subtitle?: FileReference
  audioProperties?: AudioProperty[]
}

export type ProjectDraft = Pick<LocalProject, "name" | "description"> & {
  id?: string
}

const projectId = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/
const channelName = "videoasr:projects"
export class ProjectError extends Error {}

export function errorMessage(error: unknown, fallback: string) {
  if (error instanceof ProjectError) return error.message
  if (error instanceof DOMException && error.name === "QuotaExceededError") {
    return "浏览器存储空间不足，请释放空间后重试。"
  }
  return fallback
}

export function notifyProjects() {
  window.dispatchEvent(new Event(channelName))
  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel(channelName)
    channel.postMessage(null)
    channel.close()
  }
}

export function watchProjects(refresh: () => void) {
  const channel =
    typeof BroadcastChannel !== "undefined"
      ? new BroadcastChannel(channelName)
      : null
  channel?.addEventListener("message", refresh)
  window.addEventListener(channelName, refresh)
  window.addEventListener("focus", refresh)
  return () => {
    channel?.close()
    window.removeEventListener(channelName, refresh)
    window.removeEventListener("focus", refresh)
  }
}

function requireStorage() {
  if (
    !window.isSecureContext ||
    !navigator.storage?.getDirectory ||
    !navigator.locks ||
    !window.FileSystemFileHandle?.prototype.createWritable ||
    !window.TransformStream ||
    !Blob.prototype.stream
  ) {
    throw new ProjectError(
      "当前环境不支持项目存储，请使用支持 OPFS 和 Web Locks 的浏览器，通过 HTTPS 或 localhost 打开。"
    )
  }
}

async function projectsDirectory(create = false) {
  requireStorage()
  const root = await navigator.storage.getDirectory()
  return root.getDirectoryHandle("projects", { create })
}

export function lockName(id: string) {
  return `videoasr:project:${id}`
}

async function readMetadata(directory: FileSystemDirectoryHandle) {
  const handle = await directory.getFileHandle("project.json")
  const data: LocalProject = JSON.parse(await (await handle.getFile()).text())
  if (
    data?.schemaVersion !== 1 ||
    !projectId.test(directory.name) ||
    data.id !== directory.name ||
    typeof data.name !== "string" ||
    !data.name.trim() ||
    typeof data.description !== "string" ||
    ![data.createdAt, data.updatedAt].every(
      (value) =>
        Number.isFinite(value) && Number.isFinite(new Date(value).getTime())
    )
  ) {
    throw new ProjectError("项目元数据无效。")
  }
  if (!validReference(data.timeline?.audio)) delete data.timeline
  if (!validReference(data.subtitle)) delete data.subtitle
  if (Array.isArray(data.audioProperties)) {
    data.audioProperties = data.audioProperties.filter(
      (item) =>
        validReference(item?.audio) &&
        validReference(item.video) &&
        typeof item.video.bindingId === "string" &&
        projectId.test(item.video.bindingId) &&
        Number.isSafeInteger(item.video.offsetMs)
    )
  } else delete data.audioProperties
  return data
}

export async function openProject(id: string) {
  if (!projectId.test(id)) throw new ProjectError("找不到此项目。")
  let directory: FileSystemDirectoryHandle
  try {
    directory = await (await projectsDirectory()).getDirectoryHandle(id)
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError")
      throw new ProjectError("找不到此项目。")
    throw error
  }
  try {
    const project = await readMetadata(directory)
    const files = await directory.getDirectoryHandle("files")
    return { directory, project, files }
  } catch {
    throw new ProjectError("项目元数据或文件目录损坏，无法打开。")
  }
}

export async function readLocalProjects() {
  const projects: LocalProject[] = []
  const invalid: string[] = []
  let parent: FileSystemDirectoryHandle
  try {
    parent = await projectsDirectory()
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError")
      return { projects, invalid }
    throw error
  }
  for await (const entry of parent.values()) {
    if (entry.kind !== "directory") continue
    try {
      projects.push(await readMetadata(entry as FileSystemDirectoryHandle))
    } catch {
      invalid.push(entry.name)
    }
  }
  return { projects, invalid }
}

export async function writeMetadata(
  directory: FileSystemDirectoryHandle,
  project: LocalProject,
  create = false
) {
  const handle = await directory.getFileHandle("project.json", { create })
  const stream = await handle.createWritable()
  try {
    await stream.write(JSON.stringify(project, null, 2))
    await stream.close()
  } catch (error) {
    await stream.abort().catch(() => {})
    throw error
  }
}

export async function saveLocalProject({
  id,
  name,
  description,
}: ProjectDraft) {
  requireStorage()
  const key = id ?? crypto.randomUUID()
  await navigator.locks.request(lockName(key), async () => {
    if (id !== undefined) {
      const { directory, project } = await openProject(id)
      await writeMetadata(directory, {
        ...project,
        name,
        description,
        updatedAt: Date.now(),
      })
      return
    }
    const parent = await projectsDirectory(true)
    try {
      await parent.getDirectoryHandle(key)
      throw new ProjectError("项目 ID 已被占用，请重试。")
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "NotFoundError"))
        throw error
    }
    const directory = await parent.getDirectoryHandle(key, { create: true })
    try {
      await directory.getDirectoryHandle("files", { create: true })
      const now = Date.now()
      await writeMetadata(
        directory,
        {
          schemaVersion: 1,
          id: key,
          name,
          description,
          createdAt: now,
          updatedAt: now,
        },
        true
      )
    } catch (error) {
      await parent.removeEntry(key, { recursive: true }).catch(() => {})
      throw error
    }
  })
  notifyProjects()
}

export async function deleteLocalProject(id: string, confirmation: string) {
  requireStorage()
  try {
    await navigator.locks.request(
      lockName(id),
      { ifAvailable: true },
      async (lock) => {
        if (!lock) throw new ProjectError("项目正在写入，请稍后再删除。")
        const { project } = await openProject(id)
        if (!confirmation || confirmation !== project.name)
          throw new ProjectError("项目名称已变更，请重新打开项目编辑窗口。")
        const parent = await projectsDirectory()
        await parent.removeEntry(id, { recursive: true })
        await forgetHandle(id)
      }
    )
  } finally {
    notifyProjects()
  }
}
