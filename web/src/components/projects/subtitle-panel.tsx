import {
  FileTextIcon,
  XIcon,
  Undo2Icon,
  Redo2Icon,
  Trash2Icon,
  DownloadIcon,
  PlusIcon,
  PencilIcon,
} from "lucide-react"
import { useEffect, useRef, useState, type RefObject } from "react"
import { Button } from "@/components/ui/button"
import { subtitleDragType, clock, timestamp } from "@/lib/subtitles"
import type { SubtitleDocument } from "./subtitle-document"
import { cn } from "@/lib/utils"
import { timecode } from "./timeline-scale"
import type { useSubtitles } from "./use-subtitles"

type Playback = {
  player: RefObject<HTMLAudioElement | null>
  active: number
  duration: number
  seekAudio: RefObject<((time: number) => void) | null>
}
type Props = Playback & {
  subtitles: ReturnType<typeof useSubtitles>
}

export function SubtitlePanel({ subtitles, ...playback }: Props) {
  const { reference, file, data, busy, error, open, setError } = subtitles
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const clear = () => setDragging(false)
    window.addEventListener("dragend", clear)
    return () => window.removeEventListener("dragend", clear)
  }, [])

  return (
    <section
      aria-label="文字编辑"
      className="relative flex min-h-80 min-w-0 flex-col bg-workspace-panel lg:col-start-3 lg:row-span-2 lg:row-start-1"
      onDragOver={(event) => {
        event.preventDefault()
        const accept =
          !busy && event.dataTransfer.types.includes(subtitleDragType)
        event.dataTransfer.dropEffect =
          accept || event.dataTransfer.types.includes("Files") ? "copy" : "none"
        setDragging(accept)
      }}
      onDragLeave={(event) => {
        if (!(
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        ))
          setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        subtitles.dropSubtitle(event.dataTransfer)
      }}
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-workspace-divider bg-workspace-bar pr-1 pl-3 text-xs">
        <h2 className="mr-auto font-medium tracking-wide">文字编辑</h2>
        {data && (
          <span className="text-workspace-muted">
            {data.cues.length} 条字幕
          </span>
        )}
        {reference && (
          <Button
            variant="ghost"
            size="icon-sm"
            title="关闭字幕，保留源文件"
            aria-label="关闭字幕"
            disabled={busy}
            onClick={() => open(null)}
          >
            <XIcon />
          </Button>
        )}
      </div>
      {reference && (
        <div className="flex items-center gap-2 border-b border-workspace-divider px-3 py-2.5 text-xs text-workspace-accent">
          <FileTextIcon aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate" title={reference.name}>
            {reference.name}
          </span>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 bg-workspace-canvas px-3 py-2 text-xs"
        >
          <span className="flex-1 wrap-anywhere">{error}</span>
          <Button size="xs" variant="ghost" onClick={() => setError("")}>
            关闭
          </Button>
        </div>
      )}
      {data?.readonly && (
        <p className="px-3 py-2 text-xs text-workspace-muted">
          只读：
          {data.skipped
            ? `跳过 ${data.skipped} 条格式异常的字幕`
            : "含附加时间字段或编码异常"}
          ，为保护原件已停止写回。
        </p>
      )}
      {data ? (
        <SubtitleList key={data.source.name} doc={data} {...playback} />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center text-xs text-workspace-muted">
          <FileTextIcon
            aria-hidden="true"
            className="size-5 text-workspace-accent"
          />
          <p>
            {busy || (file && !error)
              ? "正在读取字幕…"
              : reference && !file
                ? "字幕文件已变更，请重新打开。"
                : "从文件列表拖入 SRT 字幕，或双击文件打开"}
          </p>
        </div>
      )}
      {dragging && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-workspace-canvas/90 text-sm text-workspace-accent ring-2 ring-workspace-accent ring-inset">
          松开以读取字幕
        </div>
      )}
    </section>
  )
}

function SubtitleList({
  doc,
  player,
  active,
  duration,
  seekAudio,
}: Playback & { doc: SubtitleDocument }) {
  const { cues, selected, draft, history } = doc
  const rows =
    draft && !draft.cue.text
      ? [...cues, draft.cue].sort((a, b) => a.start - b.start)
      : cues
  const picked = new Set(selected)
  const list = useRef<HTMLOListElement>(null)
  const [follow, setFollow] = useState(true)

  useEffect(() => {
    const container = list.current
    const row = container?.children[active]
    if (draft || !follow || !container || !(row instanceof HTMLElement)) return
    const offset = row.offsetTop - container.scrollTop
    if (offset < 0 || offset + row.offsetHeight > container.clientHeight) {
      container.scrollTop = row.offsetTop - container.clientHeight / 3
    }
  }, [active, follow, draft])

  useEffect(() => {
    const id = draft?.cue.id ?? selected.at(-1)
    if (!id) return
    const item = list.current?.querySelector<HTMLElement>(`[data-row="${id}"]`)
    if (draft) item?.querySelector("textarea")?.focus({ preventScroll: true })
    item?.scrollIntoView({ block: "nearest" })
  }, [selected, draft])

  return (
    <>
      {!doc.readonly && (
        <div className="flex flex-wrap items-center gap-1 border-b border-workspace-divider px-2 py-1 text-xs">
          <Button
            size="icon-sm"
            variant="ghost"
            title={`撤销 ${history.undo?.label ?? ""} (Ctrl+Z)`}
            aria-label="撤销"
            disabled={!history.undo || !!draft}
            onClick={() => doc.travel()}
          >
            <Undo2Icon />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title={`重做 ${history.redo?.label ?? ""} (Ctrl+Shift+Z)`}
            aria-label="重做"
            disabled={!history.redo || !!draft}
            onClick={() => doc.travel(true)}
          >
            <Redo2Icon />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title={duration ? "在播放头位置新增字幕 (T)" : "在末尾新增字幕 (T)"}
            aria-label="新增字幕"
            disabled={!!draft}
            onClick={() => doc.addAtPlayer(player.current)}
          >
            <PlusIcon />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title="删除选中字幕 (Delete)"
            aria-label="删除选中字幕"
            disabled={!selected.length || !!draft}
            onClick={() => doc.remove()}
          >
            <Trash2Icon />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title="下载当前 SRT"
            aria-label="下载当前 SRT"
            disabled={!cues.length || !!draft}
            onClick={() => doc.download()}
          >
            <DownloadIcon />
          </Button>
          {selected.length > 0 && <span>已选 {selected.length}</span>}
          <span role="status" className="ml-auto text-workspace-muted">
            {doc.failure
              ? "保存失败"
              : draft
                ? "编辑中"
                : doc.saving
                  ? "保存中…"
                  : doc.dirty
                    ? "未保存"
                    : "已保存"}
          </span>
        </div>
      )}
      {doc.failure && (
        <div role="alert" className="px-3 py-1 text-xs text-yellow-300">
          {doc.failure}{" "}
          <Button variant="ghost" size="xs" onClick={() => void doc.save()}>
            重试
          </Button>
          <Button
            variant="ghost"
            size="xs"
            disabled={doc.saving}
            onClick={() => doc.discard()}
          >
            放弃本地修改
          </Button>
        </div>
      )}
      {(doc.issue || !cues.length || doc.cutting) && (
        <p className="px-3 py-1 text-xs text-yellow-300">
          {doc.issue ||
            (!cues.length
              ? "空稿不会覆盖文件，请撤销或新增字幕。"
              : "点击 S1 字幕块连续切割。")}
        </p>
      )}
      <div className="relative min-h-0 flex-1">
        <ol
          ref={list}
          data-subtitles=""
          tabIndex={0}
          aria-label="字幕列表"
          className="absolute inset-0 divide-y divide-workspace-divider overflow-y-auto overscroll-contain pb-10"
          onWheel={() => setFollow(false)}
          onTouchMove={() => setFollow(false)}
        >
          {rows.map((cue, index) => (
            <li
              key={cue.id}
              data-row={cue.id}
              onClick={(e) => {
                if (
                  (e.target as Element).closest(
                    "button,input,textarea,label,form"
                  ) ||
                  draft?.cue === cue ||
                  !doc.apply()
                )
                  return
                list.current?.focus({ preventScroll: true })
                if (e.shiftKey && selected.length) {
                  const anchor = cues.findIndex((c) => c.id === selected[0])
                  const range = cues
                    .slice(Math.min(index, anchor), Math.max(index, anchor) + 1)
                    .map((c) => c.id)
                  doc.select(index < anchor ? range.reverse() : range)
                } else if (e.metaKey || e.ctrlKey)
                  doc.select(
                    picked.has(cue.id)
                      ? selected.filter((id) => id !== cue.id)
                      : [...selected, cue.id]
                  )
                else doc.select([cue.id])
              }}
              aria-current={cues[active] === cue ? "true" : undefined}
              className={cn(
                "border-l-2 px-3 py-3",
                picked.has(cue.id) && "ring-1 ring-yellow-300 ring-inset",
                cues[active] === cue
                  ? "border-l-workspace-accent bg-workspace-accent/15"
                  : "border-l-transparent"
              )}
            >
              <div className="flex flex-wrap items-center gap-x-3 text-xs tabular-nums">
                <span className="text-workspace-muted">#{index + 1}</span>
                <button
                  type="button"
                  disabled={cue.start >= duration}
                  className="rounded-sm font-mono text-workspace-accent enabled:cursor-pointer enabled:hover:underline disabled:text-workspace-muted"
                  title={duration > cue.start ? "跳转到该字幕" : "无对应音频"}
                  onClick={() => {
                    if (!doc.apply()) return
                    seekAudio.current?.(cue.start)
                    setFollow(true)
                  }}
                >
                  {timecode(cue.start)} → {timecode(cue.end)}
                </button>
                {!doc.readonly && draft?.cue !== cue && (
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    className="ml-auto"
                    title="编辑字幕"
                    aria-label={`编辑字幕 ${index + 1}`}
                    onClick={() => {
                      player.current?.pause()
                      doc.edit(cue)
                    }}
                  >
                    <PencilIcon />
                  </Button>
                )}
              </div>
              {draft?.cue === cue ? (
                <CueForm doc={doc} />
              ) : (
                <p
                  onDoubleClick={() => {
                    player.current?.pause()
                    doc.edit(cue)
                  }}
                  className="mt-1.5 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap"
                >
                  {cue.text}
                </p>
              )}
            </li>
          ))}
        </ol>
        {!follow && duration > 0 && (
          <Button
            className="absolute right-3 bottom-2"
            variant="secondary"
            size="xs"
            onClick={() => setFollow(true)}
          >
            跟随播放
          </Button>
        )}
      </div>
    </>
  )
}

function CueForm({ doc }: { doc: SubtitleDocument }) {
  const d = doc.draft!
  const field =
    "block w-full border border-workspace-divider bg-workspace-canvas px-2 py-1 text-workspace-text focus:outline-workspace-accent"
  const length = timestamp(d.end) - timestamp(d.start)
  return (
    <form
      className="mt-2 grid gap-2 text-xs"
      onSubmit={(e) => {
        e.preventDefault()
        doc.apply()
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === "Escape") {
          e.preventDefault()
          doc.cancel()
        }
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          doc.apply()
        }
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        {(["start", "end"] as const).map((key) => (
          <label key={key}>
            {key === "start" ? "开始" : "结束"}
            <input
              className={cn(field, "font-mono")}
              value={d[key]}
              onChange={(e) => {
                doc.input(key, e.target.value)
              }}
              onKeyDown={(e) => {
                if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
                e.preventDefault()
                const time = timestamp(d[key])
                if (Number.isFinite(time)) {
                  doc.input(
                    key,
                    clock(
                      Math.max(
                        0,
                        time +
                          (e.shiftKey ? 0.1 : 0.01) *
                            (e.key === "ArrowUp" ? 1 : -1)
                      )
                    )
                  )
                }
              }}
            />
          </label>
        ))}
      </div>
      <span className="text-workspace-muted">
        {Number.isFinite(length)
          ? `时长 ${length.toFixed(3)} 秒`
          : "格式：00:00:00.000"}
      </span>
      <textarea
        aria-label="字幕正文"
        rows={3}
        className={cn(field, "text-sm")}
        value={d.text}
        onChange={(e) => {
          doc.input("text", e.target.value)
        }}
      />
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => doc.cancel()}
        >
          取消
        </Button>
        <Button type="submit" size="xs" title="Ctrl + Enter">
          应用
        </Button>
      </div>
    </form>
  )
}
