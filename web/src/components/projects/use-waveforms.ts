import { useCallback, useEffect, useRef, useState } from "react"
import { fileReference, isProjectAudio, sameFile } from "@/lib/opfs-files"
import { pruneWaveforms } from "@/lib/opfs-waveforms"
import type {
  WaveformJob,
  WaveformReply,
  WaveformStatus,
} from "@/lib/opfs-waveforms"

type Entry = WaveformJob & { status?: WaveformStatus }

// The workspace file list is refreshed after every committed import, including video → MP3.
// Reconciling it also picks up older projects, interrupted work and other tabs' imports.
function createQueue(
  projectId: string,
  update: (entry?: Entry) => void,
  inspect: (entry?: Entry) => void
) {
  let inspected: Entry | undefined
  let worker: Worker | undefined
  let active: Entry | undefined
  let selected: Entry | undefined
  let entries: Entry[] = []
  let sequence = 0

  function stop() {
    worker?.terminate()
    worker = undefined
    active = undefined
  }

  function next() {
    if (active) return
    const entry =
      selected && !selected.status
        ? selected
        : entries.find((item) => !item.status)
    if (!entry) return
    active = entry
    try {
      if (!worker) {
        worker = new Worker(
          new URL("../../workers/waveform.worker.ts", import.meta.url),
          { type: "module" }
        )
        worker.onmessage = ({ data }: MessageEvent<WaveformReply>) => {
          if (!active || active.jobId !== data.jobId) return
          active.status = data
          if (active === selected) update({ ...active })
          if (active === inspected) inspect({ ...active })
          if (data.state !== "generating") {
            active = undefined
            next()
          }
        }
        worker.onerror = worker.onmessageerror = fail
      }
      worker.postMessage({
        projectId,
        source: entry.source,
        jobId: entry.jobId,
      })
    } catch {
      fail()
    }
  }

  function fail() {
    for (const entry of entries) {
      if (!entry.status || entry === active)
        entry.status = { state: "failed", reason: "无法启动波形处理，请重试。" }
    }
    stop()
    if (inspected) inspect({ ...inspected })
    if (selected) update({ ...selected })
  }

  function sync(files: File[], current?: File, view?: File) {
    const previous = new Map(entries.map((entry) => [entry.source.name, entry]))
    entries = files.filter(isProjectAudio).map((file) => {
      const old = previous.get(file.name)
      if (old && sameFile(old.source, file)) return old
      return { projectId, source: fileReference(file), jobId: ++sequence }
    })
    // Termination also releases a worker blocked on another tab's Web Lock.
    if (active && !entries.includes(active)) stop()
    selected = entries.find((entry) => sameFile(current, entry.source))
    inspected = entries.find((entry) => sameFile(view, entry.source))
    inspect(inspected ? { ...inspected } : undefined)
    update(selected ? { ...selected } : undefined)
    next()
  }

  function retry(entry = selected) {
    if (!entry || active === entry) return
    entry.status = undefined
    entry.jobId = ++sequence
    if (entry === selected) update({ ...entry })
    if (entry === inspected) inspect({ ...entry })
    next()
  }
  function readError() {
    if (!selected) return
    selected.status = { state: "failed", reason: "波形缓存读取失败。" }
    update({ ...selected })
  }
  return { sync, retry, stop, readError, retryView: () => retry(inspected) }
}

export function useWaveforms(
  projectId: string,
  files: File[],
  current?: File,
  view?: File
) {
  const [detail, inspect] = useState<Entry>()
  const queue = useRef<ReturnType<typeof createQueue> | null>(null)
  const [entry, setEntry] = useState<Entry>()
  useEffect(() => {
    const instance = createQueue(projectId, setEntry, inspect)
    void pruneWaveforms(projectId).catch(() => {})
    queue.current = instance
    return () => {
      instance.stop()
      queue.current = null
    }
  }, [projectId])
  useEffect(() => {
    queue.current?.sync(files, current, view)
  }, [files, current, view])
  return {
    detail: sameFile(detail?.source, view) ? detail?.status : undefined,
    retryView: () => queue.current?.retryView(),
    waveform:
      entry?.projectId === projectId && sameFile(entry.source, current)
        ? entry.status
        : undefined,
    retry: () => queue.current?.retry(),
    onReadError: useCallback(() => queue.current?.readError(), []),
  }
}
