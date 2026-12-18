import { useEffect, useState, useCallback, useEffectEvent } from "react"
import { fileReference, sameFile } from "@/lib/opfs-files"
import {
  type LocalProject,
  type VideoLink,
  ProjectError,
} from "@/lib/opfs-projects"
import {
  getHandle,
  type LocalHandle,
  type LocalFile,
} from "@/lib/video-handles"

export type Access = {
  metadata?: { durationMs: number; width: number; height: number }
  state: "已连接" | "待授权" | "视频脱机" | "文件已变更" | "无法解码"
  file?: File
  handle?: LocalHandle
}

async function restore(
  project: string,
  link: VideoLink,
  authorize?: LocalHandle
): Promise<Access> {
  try {
    const handle = authorize ?? (await getHandle(project, link.bindingId))
    if (!handle) return { state: "视频脱机" }
    const permission = authorize
      ? await handle.requestPermission({ mode: "read" })
      : await handle.queryPermission({ mode: "read" })
    if (permission !== "granted")
      return { state: permission === "prompt" ? "待授权" : "视频脱机", handle }
    const file = await handle.getFile()
    return sameFile(link, file)
      ? { state: "已连接", file, handle }
      : { state: "文件已变更" }
  } catch {
    return { state: "视频脱机" }
  }
}

export function useVideoLinks(project: LocalProject) {
  const [access, setAccess] = useState<Record<string, Access>>({})
  const remember = useCallback((link: VideoLink, local: LocalFile) => {
    setAccess((old) => ({
      ...old,
      [link.bindingId]: { state: "已连接", ...local },
    }))
  }, [])
  const failed = useCallback(
    (id: string) =>
      setAccess((old) => ({ ...old, [id]: { state: "无法解码" } })),
    []
  )
  const links = project.audioProperties
  const currentAccess = useEffectEvent(() => access)
  useEffect(() => {
    let stale = false
    const ids = new Set(links?.map((p) => p.video.bindingId))
    const existing = currentAccess()
    const removed = Object.keys(existing).filter((id) => !ids.has(id))
    if (removed.length)
      queueMicrotask(() => {
        if (!stale)
          setAccess((old) => {
            const next = { ...old }
            for (const id of removed) delete next[id]
            return next
          })
      })
    for (const { video } of links ?? []) {
      const key = video.bindingId
      if (existing[key]) continue
      void restore(project.id, video).then((result) => {
        if (!stale)
          setAccess((old) => (old[key] ? old : { ...old, [key]: result }))
      })
    }
    return () => {
      stale = true
    }
  }, [links, project.id])
  async function authorize(link: VideoLink) {
    const result = await restore(
      project.id,
      link,
      access[link.bindingId]?.handle
    )
    setAccess((old) => ({ ...old, [link.bindingId]: result }))
  }
  function loaded(id: string, node: HTMLVideoElement) {
    if (!node.videoWidth || !Number.isFinite(node.duration)) return
    const metadata = {
      durationMs: Math.round(node.duration * 1000),
      width: node.videoWidth,
      height: node.videoHeight,
    }
    setAccess((old) =>
      old[id]?.file ? { ...old, [id]: { ...old[id], metadata } } : old
    )
  }
  return { access, authorize, remember, failed, loaded }
}
export type VideoLinks = ReturnType<typeof useVideoLinks>

export async function probeVideo(file: File): Promise<VideoLink> {
  const video = document.createElement("video")
  const url = URL.createObjectURL(file)
  video.muted = true
  video.playsInline = true
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () => {
        clearTimeout(timer)
        reject(
          new ProjectError("无法读取视频画面，请选择浏览器支持的本机视频。")
        )
      }
      const timer = window.setTimeout(fail, 15000)
      video.onerror = fail
      video.onloadeddata = () => {
        if (
          !video.videoWidth ||
          !Number.isFinite(video.duration) ||
          video.duration <= 0
        ) {
          fail()
          return
        }
        clearTimeout(timer)
        resolve()
      }
      video.src = url
    })
    return {
      ...fileReference(file),
      bindingId: crypto.randomUUID(),
      origin: "manual",
      offsetMs: 0,
      durationMs: Math.round(video.duration * 1000),
      width: video.videoWidth,
      height: video.videoHeight,
    }
  } finally {
    video.onerror = null
    video.onloadeddata = null
    video.removeAttribute("src")
    video.load()
    URL.revokeObjectURL(url)
  }
}
