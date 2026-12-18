import {
  memo,
  useSyncExternalStore,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from "react"
import { bounds, ms, shifted, type Action } from "@/lib/subtitle-edit"
import { clock, type Cue } from "@/lib/subtitles"
import { cn } from "@/lib/utils"
import type { SubtitleDocument } from "./subtitle-document"
import { createPortal } from "react-dom"

type Props = {
  onTrim: (time: number) => void
  toolbar: HTMLDivElement | null
  doc: SubtitleDocument
  active: number
  scale: number
  left: number
  width: number
  trackWidth: number
  player: RefObject<HTMLAudioElement | null>
}
type Gesture = {
  pointer: number
  origin: number
  x: number
  start: number
  cue?: Cue
  action: Action
  ids: Set<number>
  low: number
  high: number
  scale: number
  cues: Cue[]
  delta: number
  moved: boolean
  extend: boolean
  draw: boolean
  alt: boolean
}

export const SubtitleTrack = memo(function SubtitleTrack({
  onTrim,
  toolbar,
  doc,
  active,
  scale,
  left,
  width,
  trackWidth,
  player,
}: Props) {
  useSyncExternalStore(doc.subscribe, doc.snapshot)
  const lane = useRef<HTMLDivElement>(null)
  const session = useRef<Gesture | null>(null)
  const [preview, setPreview] = useState<Gesture | null>(null)
  const lastClick = useRef({ id: 0, time: 0 })
  const blankClick = useRef({ x: 0, time: -Infinity })
  const selected = doc.selected
  const revealSelection = useEffectEvent(() => {
    const view = lane.current?.parentElement
    const cue = doc.draft?.cue ?? doc.cues.find((c) => c.id === selected.at(-1))
    if (
      view &&
      cue &&
      !session.current &&
      (cue.end * scale < view.scrollLeft ||
        cue.start * scale > view.scrollLeft + view.clientWidth)
    )
      view.scrollLeft = Math.max(0, cue.start * scale - view.clientWidth / 3)
  })
  useEffect(() => {
    revealSelection()
  }, [doc, selected])

  function cancel() {
    session.current = null
    setPreview(null)
  }
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && session.current) {
        e.preventDefault()
        cancel()
      }
    }
    window.addEventListener("blur", cancel)
    window.addEventListener("keydown", escape, true)
    return () => {
      window.removeEventListener("blur", cancel)
      window.removeEventListener("keydown", escape, true)
    }
  }, [])

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || session.current || doc.readonly || !doc.apply())
      return
    const node = e.currentTarget
    const target = (e.target as HTMLElement).closest<HTMLElement>("[data-cue]")
    const cue = doc.cues.find((c) => c.id === Number(target?.dataset.cue))
    const origin = e.clientX - node.getBoundingClientRect().left
    if (cue) blankClick.current.time = -Infinity
    node.focus({ preventScroll: true })
    if (doc.cutting) {
      if (!cue) return
      player.current?.pause()
      doc.split(cue, ms(origin / scale) / 1000)
      return
    }
    const extend = e.ctrlKey || e.metaKey
    if (cue && extend) {
      doc.select(
        selected.includes(cue.id)
          ? selected.filter((id) => id !== cue.id)
          : [...selected, cue.id]
      )
      return
    }
    if (cue && e.shiftKey && selected.length) {
      const a = doc.cues.findIndex((c) => c.id === selected[0]),
        b = doc.cues.indexOf(cue)
      const range = doc.cues
        .slice(Math.min(a, b), Math.max(a, b) + 1)
        .map((c) => c.id)
      doc.select(a > b ? range.reverse() : range)
      return
    }
    const edge = (e.target as HTMLElement).dataset.edge
    const action = edge === "start" || edge === "end" ? edge : "move"
    const ids = new Set(
      cue
        ? action === "move" && selected.includes(cue.id)
          ? selected
          : [cue.id]
        : []
    )
    const draw = !cue && e.altKey
    const limits = bounds(doc.cues, ids, action)
    if (draw) {
      const at = ms(origin / scale)
      limits.low = 0
      limits.high = ms(trackWidth / scale)
      for (const c of doc.cues) {
        if (ms(c.end) <= at) limits.low = Math.max(limits.low, ms(c.end))
        else if (ms(c.start) >= at) {
          limits.high = ms(c.start)
          break
        } else {
          doc.warn("请从 S1 空白处开始绘制。")
          return
        }
      }
    }
    node.setPointerCapture(e.pointerId)
    session.current = {
      pointer: e.pointerId,
      start: e.clientX,
      x: e.clientX,
      origin,
      cue,
      action,
      ids,
      ...limits,
      draw,
      scale,
      cues: doc.cues,
      delta: 0,
      moved: false,
      extend,
      alt: e.altKey,
    }
  }

  function compute(g: Gesture) {
    const node = lane.current!
    const x = g.x - node.getBoundingClientRect().left
    if (g.draw) {
      const end = Math.min(g.high, Math.max(g.low, ms(x / g.scale)))
      g.delta = (end / 1000) * g.scale - g.origin
    } else if (!g.cue) {
      const lo = Math.min(x, g.origin),
        hi = Math.max(x, g.origin)
      g.delta = x - g.origin
      g.ids = new Set(g.extend ? selected : [])
      for (const c of g.cues)
        if (c.start * g.scale <= hi && c.end * g.scale >= lo) g.ids.add(c.id)
    } else {
      let delta = ms((x - g.origin) / g.scale)
      const head = player.current
      if (!g.alt && head?.duration) {
        const snap =
          ms(head.currentTime) -
          ms(g.action === "end" ? g.cue.end : g.cue.start)
        if (
          Math.abs(snap - delta) * g.scale <= 6000 &&
          snap >= g.low &&
          snap <= g.high
        )
          delta = snap
      }
      g.delta = Math.max(g.low, Math.min(g.high, delta))
    }
    setPreview({ ...g })
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const g = session.current
    if (!g || g.pointer !== e.pointerId) return
    if (g.scale !== scale || g.cues !== doc.cues) {
      cancel()
      return
    }
    if (!g.moved && Math.abs(e.clientX - g.start) < 4) return
    if (!g.moved) {
      player.current?.pause()
      lastClick.current.id = 0
      blankClick.current.time = -Infinity
    }
    g.moved = true
    g.x = e.clientX
    g.alt = e.altKey
    compute(g)
  }
  useEffect(() => {
    if (!preview) return
    const view = lane.current!.parentElement!
    const rect = view.getBoundingClientRect()
    const dx =
      preview.x < rect.left + 18 ? -10 : preview.x > rect.right - 18 ? 10 : 0
    if (!dx) return
    const frame = requestAnimationFrame(() => {
      const g = session.current
      if (!g) return
      const old = view.scrollLeft
      view.scrollLeft += dx
      if (view.scrollLeft !== old) compute(g)
    })
    return () => cancelAnimationFrame(frame)
  })
  function up(e: PointerEvent<HTMLDivElement>) {
    const g = session.current
    if (!g || g.pointer !== e.pointerId) return
    move(e)
    if (!session.current) return
    cancel()
    if (!g.cue) {
      lastClick.current.id = 0
      if (g.draw && g.moved) {
        const a = g.origin / g.scale,
          b = (g.origin + g.delta) / g.scale
        doc.add(Math.min(a, b), Math.max(a, b))
        return
      }
      if (!g.moved && !g.extend && !g.alt) {
        if (
          e.timeStamp - blankClick.current.time < 450 &&
          Math.abs(g.origin - blankClick.current.x) < 5
        ) {
          blankClick.current.time = -Infinity
          player.current?.pause()
          doc.add(g.origin / g.scale)
          return
        }
        blankClick.current = { time: e.timeStamp, x: g.origin }
      }
      doc.select(g.moved ? [...g.ids] : [])
      return
    }
    if (!g.moved) {
      if (
        lastClick.current.id === g.cue.id &&
        e.timeStamp - lastClick.current.time < 450
      ) {
        player.current?.pause()
        doc.edit(g.cue)
        lastClick.current.id = 0
      } else {
        doc.select([g.cue.id])
        lastClick.current = { id: g.cue.id, time: e.timeStamp }
      }
      return
    }
    const before = g.cues.filter((c) => g.ids.has(c.id))
    if (!g.delta) {
      doc.warn("未移动：已到边界或吸附位置。按住 Alt 可关闭吸附。")
      return
    }
    const committed = doc.commit(
      g.action === "move" ? `移动 ${before.length} 条` : "调整字幕边缘",
      before,
      before.map((c) => shifted(c, g.action, g.delta)),
      [...g.ids]
    )
    if (committed && g.action !== "move")
      onTrim(shifted(g.cue, g.action, g.delta)[g.action])
  }
  const selection = preview?.ids ?? new Set(selected)
  const draft = doc.preview
  const pending =
    doc.draft && !doc.draft.cue.text ? (draft ?? doc.draft.cue) : undefined
  const marker =
    preview?.cue && shifted(preview.cue, preview.action, preview.delta)
  return (
    <div
      ref={lane}
      tabIndex={0}
      role="group"
      aria-label="S1 字幕编辑"
      title="双击空白新增字幕，Alt + 拖动绘制字幕，T 在播放头新增"
      data-subtitles=""
      style={{ width: trackWidth }}
      className="absolute top-8 left-0 h-10 touch-none overflow-clip outline-none focus-visible:ring-1 focus-visible:ring-yellow-200 focus-visible:ring-inset"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onLostPointerCapture={cancel}
      onPointerCancel={cancel}
    >
      {doc.cues.map((original, i) => {
        const chosen = selection.has(original.id)
        const c =
          chosen && preview?.cue
            ? shifted(original, preview.action, preview.delta)
            : draft?.id === original.id
              ? draft
              : original
        const start = c.start * scale,
          w = (c.end - c.start) * scale
        if (start + w < left - 100 || start > left + width + 100) return null
        return (
          <div
            key={c.id}
            data-cue={c.id}
            title={`${clock(c.start)} → ${clock(c.end)}\n${c.text}`}
            className={cn(
              "absolute inset-y-1.5 flex items-center overflow-clip rounded-sm text-yellow-950 shadow-[inset_-1px_0_var(--workspace-canvas)]",
              doc.cutting ? "cursor-crosshair" : "cursor-grab",
              active === i
                ? "bg-yellow-200"
                : "bg-yellow-400/90 hover:bg-yellow-300",
              chosen && "ring-2 ring-white ring-inset"
            )}
            style={{ left: start, width: Math.max(1, w) }}
          >
            {w > 24 && (
              <span
                className="sticky left-0 truncate px-1.5"
                style={{ maxWidth: width }}
              >
                {c.text}
              </span>
            )}
            {!doc.cutting &&
              w >= 10 &&
              (["start", "end"] as const).map((edge) => (
                <span
                  key={edge}
                  data-edge={edge}
                  className={cn(
                    "absolute inset-y-0 cursor-ew-resize hover:bg-black/30",
                    edge === "start" ? "left-0" : "right-0"
                  )}
                  style={{ width: Math.min(7, w / 4) }}
                />
              ))}
          </div>
        )
      })}
      {pending && (
        <div
          className="pointer-events-none absolute inset-y-1.5 truncate rounded-sm border border-dashed border-white bg-yellow-400/75 text-yellow-950"
          style={{
            left: pending.start * scale,
            width: (pending.end - pending.start) * scale,
          }}
        >
          {pending.text || "新增字幕"}
        </div>
      )}
      {preview && !preview.cue && (
        <div
          className={cn(
            "pointer-events-none absolute border border-white",
            preview.draw
              ? "inset-y-1.5 rounded-sm bg-yellow-400/75"
              : "inset-y-0 bg-white/15"
          )}
          style={{
            left: preview.origin + Math.min(0, preview.delta),
            width: Math.abs(preview.delta),
          }}
        />
      )}
      {marker &&
        preview &&
        toolbar &&
        createPortal(
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-workspace-bar px-1 font-mono text-workspace-text">
            {clock(marker.start)} → {clock(marker.end)} · {preview.delta} ms
          </span>,
          toolbar
        )}
    </div>
  )
})
