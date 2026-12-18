import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { isSubtitle, sameFile, saveSelection } from "@/lib/opfs-files"
import { errorMessage, type LocalProject } from "@/lib/opfs-projects"
import { readSubtitles, subtitleDragType } from "@/lib/subtitles"
import { SubtitleDocument } from "./subtitle-document"

const idle = () => 0
const unsubscribe = () => () => {}

export function useSubtitles(project: LocalProject, files: File[]) {
  const reference = project.subtitle
  const file = files.find(
    (item) => isSubtitle(item) && sameFile(item, reference)
  )
  const [loaded, setLoaded] = useState<SubtitleDocument>()
  useSyncExternalStore(
    loaded?.subscribe ?? unsubscribe,
    loaded?.snapshot ?? idle
  )
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const prepared = useRef<SubtitleDocument | null>(null)
  const protectedDoc = !!(loaded?.dirty || loaded?.draft || loaded?.saving)
  const data =
    loaded && (protectedDoc || file?.name === loaded.source.name)
      ? loaded
      : undefined
  useEffect(() => {
    if (protectedDoc || sameFile(loaded?.source, file)) return
    let stale = false
    async function load() {
      if (!file) {
        setLoaded(undefined)
        return
      }
      try {
        const cached = prepared.current
        const doc =
          cached && sameFile(cached.source, file)
            ? cached
            : new SubtitleDocument(project.id, file, await readSubtitles(file))
        if (!stale) {
          prepared.current = null
          setLoaded(doc)
          setError("")
        }
      } catch (reason) {
        if (!stale) setError(errorMessage(reason, "字幕读取失败。"))
      }
    }
    // A save updates the document before the workspace receives its new file list.
    if (
      loaded &&
      file?.name === loaded.source.name &&
      file.lastModified < loaded.source.lastModified
    )
      return
    void load()
    return () => {
      stale = true
    }
  }, [file, protectedDoc, loaded, project.id])

  useEffect(() => {
    if (!data) return
    function guard(event: BeforeUnloadEvent) {
      if (data?.dirty || data?.draft) {
        event.preventDefault()
        event.returnValue = true
      }
    }
    function leave(event: MouseEvent) {
      if (
        !(event.target instanceof Element) ||
        !event.target.closest('a[href="/projects"]') ||
        !data
      )
        return
      if (!data.apply() || data.dirty) {
        event.preventDefault()
        void data.save()
        setError("字幕尚未保存，请确认已保存后再返回。")
      }
    }
    function keyboard(event: KeyboardEvent) {
      if (
        !data ||
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        document.querySelector('[aria-modal="true"],dialog[open]')
      )
        return
      const cmd = event.ctrlKey || event.metaKey
      if (cmd && event.code === "KeyS") {
        event.preventDefault()
        if (data.apply()) void data.save()
        return
      }
      if (
        data.draft ||
        (event.target instanceof Element &&
          event.target.closest("textarea,input,select,[contenteditable]"))
      )
        return
      if (cmd && (event.code === "KeyZ" || event.code === "KeyY")) {
        event.preventDefault()
        data.travel(event.shiftKey || event.code === "KeyY")
      }
      if (
        event.target instanceof Element &&
        event.target.closest("[data-subtitles]")
      ) {
        if (event.key === "Delete") {
          event.preventDefault()
          data.remove()
        }
        if (event.key === "Escape") data.select([])
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault()
          data.nudge(
            (event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? 100 : 10)
          )
        }
      }
    }
    window.addEventListener("beforeunload", guard)
    document.addEventListener("click", leave, true)
    window.addEventListener("keydown", keyboard)
    return () => {
      window.removeEventListener("beforeunload", guard)
      document.removeEventListener("click", leave, true)
      window.removeEventListener("keydown", keyboard)
    }
  }, [data])

  async function open(next: File | null) {
    if (pending.current || (next && data && sameFile(next, file))) return
    if (data && !data.apply()) return
    pending.current = true
    setBusy(true)
    setError("")
    try {
      if (data?.dirty) {
        await data.save()
        if (data.dirty) {
          setError("请先保存当前字幕或撤销空稿。")
          return
        }
      }
      prepared.current = next
        ? new SubtitleDocument(project.id, next, await readSubtitles(next))
        : null
      await saveSelection(
        project.id,
        "subtitle",
        data?.source ?? reference,
        next
      )
    } catch (reason) {
      prepared.current = null
      setError(errorMessage(reason, "无法更新字幕，请刷新后重试。"))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  function dropSubtitle(transfer: DataTransfer) {
    try {
      const payload = JSON.parse(transfer.getData(subtitleDragType))
      const next = files.find(
        (item) => isSubtitle(item) && sameFile(item, payload.file)
      )
      if (payload.id === project.id && next) {
        void open(next)
        return
      }
    } catch {
      /* Only project references are accepted. */
    }
    setError("请从当前项目的文件列表拖入 SRT 字幕。")
  }
  return { reference, file, data, busy, error, open, setError, dropSubtitle }
}
