import { Dialog } from "@base-ui/react/dialog"
import {
  ArrowRightToLineIcon,
  AudioLinesIcon,
  VideoIcon,
  MinusIcon,
  MousePointer2Icon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  ScissorsIcon,
  SkipBackIcon,
  XIcon,
} from "lucide-react"
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from "react"
import { Button } from "@/components/ui/button"
import {
  isProjectAudio,
  sameFile,
  saveSelection,
  videoFor,
} from "@/lib/opfs-files"
import { MediaPreview } from "./media-preview"
import { AudioProperties } from "./audio-properties"
import { useVideoLinks } from "./use-video-links"
import { errorMessage, type LocalProject } from "@/lib/opfs-projects"
import { cn } from "@/lib/utils"
import { ProjectFiles } from "./project-files"
import { SubtitlePanel } from "./subtitle-panel"
import { useSubtitles } from "./use-subtitles"
import { subtitleDragType } from "@/lib/subtitles"
import { SubtitleTrack } from "./subtitle-track"
import type { SubtitleDocument } from "./subtitle-document"
import { audioDragType, ruler, timecode } from "./timeline-scale"
import { checkAudio, useAudioPlayback } from "./use-audio-playback"
import { useWaveforms } from "./use-waveforms"
import { WaveformCanvas } from "./waveform-canvas"

type PanelsProps = { project: LocalProject; files: File[]; refresh: () => void }

export function TimelinePanels({ project, files, refresh }: PanelsProps) {
  const reference = project.timeline?.audio
  const current = files.find(
    (file) => isProjectAudio(file) && sameFile(reference, file)
  )
  const subtitles = useSubtitles(project, files)
  const [properties, setProperties] = useState<File>()
  const [audio, setAudio] = useState<HTMLAudioElement | null>(null)
  const [boundary, setBoundary] = useState<number>()
  const links = useVideoLinks(project)
  const video = videoFor(project, current)
  const bindingId = video?.bindingId
  const access = video && links.access[video.bindingId]
  useEffect(() => {
    if (!audio) return
    const clear = () => setBoundary(undefined)
    audio.addEventListener("play", clear)
    audio.addEventListener("seeking", clear)
    return () => {
      audio.removeEventListener("play", clear)
      audio.removeEventListener("seeking", clear)
      clear()
    }
  }, [audio, bindingId, subtitles.data])
  const { waveform, retry, onReadError, detail, retryView } = useWaveforms(
    project.id,
    files,
    current,
    properties
  )
  const [position, setPosition] = useState({ active: -1, duration: 0 })
  const cues = subtitles.data?.cues
  const [height, setHeight] = useState(80)
  const syncSubtitles = useCallback(
    (time: number, duration: number) => {
      let low = 0
      let high = duration && cues ? cues.length : 0
      while (cues && low < high) {
        const mid = Math.floor((low + high) / 2)
        if (cues[mid].start <= time) low = mid + 1
        else high = mid
      }
      const active = cues && low > 0 && time < cues[low - 1].end ? low - 1 : -1
      setPosition((previous) =>
        previous.active === active && previous.duration === duration
          ? previous
          : { active, duration }
      )
    },
    [cues]
  )
  const seekAudio = useRef<((time: number) => void) | null>(null)
  const player = useRef<HTMLAudioElement>(null)
  const pending = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [dragging, setDragging] = useState(false)
  const [replacement, setReplacement] = useState<{
    from: File
    to: File
  } | null>(null)
  const identity = current ? JSON.stringify(reference) : "empty"

  useEffect(() => {
    const clear = () => setDragging(false)
    window.addEventListener("dragend", clear)
    return () => {
      pending.current?.abort()
      window.removeEventListener("dragend", clear)
    }
  }, [])

  function place(next: File | null) {
    if (pending.current) return
    setMessage("")
    if (next && sameFile(current, next)) return
    if (current && next) {
      setReplacement({ from: current, to: next })
      return
    }
    void applyAudio(next)
  }

  async function applyAudio(next: File | null) {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    player.current?.pause()
    try {
      if (next) await checkAudio(next, controller.signal)
      controller.signal.throwIfAborted()
      await saveSelection(project.id, "audio", reference, next)
    } catch (error) {
      if (!controller.signal.aborted)
        setMessage(errorMessage(error, "时间线保存失败，请刷新后重试。"))
    } finally {
      pending.current = null
      setBusy(false)
    }
  }

  function drop(transfer: DataTransfer) {
    setDragging(false)
    try {
      const payload = JSON.parse(transfer.getData(audioDragType))
      const file = files.find(
        (item) => isProjectAudio(item) && sameFile(item, payload.file)
      )
      if (payload.id === project.id && file) {
        place(file)
        return
      }
    } catch {
      // External drops don't carry a project audio reference.
    }
    setMessage("请从当前项目的文件列表拖入音频。")
  }

  return (
    <>
      <MediaPreview
        key={identity}
        project={project}
        files={files}
        current={current}
        audio={audio}
        links={links}
        properties={setProperties}
        boundary={boundary}
        returnToHead={() => setBoundary(undefined)}
        caption={
          boundary === undefined
            ? cues?.[position.active]?.text
            : cues?.find((c) => c.start <= boundary && boundary < c.end)?.text
        }
      />
      {properties && (
        <AudioProperties
          project={project}
          file={properties}
          links={links}
          waveform={detail}
          retry={retryView}
          close={() => setProperties(undefined)}
          player={player}
        />
      )}
      <ProjectFiles
        properties={setProperties}
        remember={links.remember}
        videoStatus={(file) => {
          const link = videoFor(project, file)
          return link
            ? (links.access[link.bindingId]?.state ?? "检查中")
            : undefined
        }}
        id={project.id}
        files={files}
        refresh={refresh}
        current={current}
        onPlace={place}
        subtitle={subtitles.file}
        protectSubtitle={!!(subtitles.data?.dirty || subtitles.data?.draft)}
        onOpenSubtitle={subtitles.open}
      />
      <section
        aria-label="时间线"
        className="relative isolate grid min-h-52 min-w-0 grid-cols-[3rem_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] bg-workspace-panel lg:col-start-2 lg:row-start-2"
        onDragOver={(event) => {
          event.preventDefault()
          const accept =
            !busy && event.dataTransfer.types.includes(audioDragType)
          event.dataTransfer.dropEffect =
            accept ||
            event.dataTransfer.types.includes(subtitleDragType) ||
            event.dataTransfer.types.includes("Files")
              ? "copy"
              : "none"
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
          if (event.dataTransfer.types.includes(subtitleDragType))
            subtitles.dropSubtitle(event.dataTransfer)
          else drop(event.dataTransfer)
        }}
      >
        <AudioTimeline
          video={
            video && {
              ...video,
              ...access?.metadata,
              status: access?.state ?? "检查中",
            }
          }
          key={identity}
          onPlayer={setAudio}
          onTrim={(time) => {
            if (bindingId && links.access[bindingId]?.file) setBoundary(time)
          }}
          doc={subtitles.data}
          active={position.active}
          height={height}
          setHeight={setHeight}
          waveform={waveform}
          onReadError={onReadError}
          file={current}
          player={player}
          seekAudio={seekAudio}
          syncSubtitles={syncSubtitles}
          busy={busy || !!replacement}
          dragging={dragging}
          remove={reference ? () => place(null) : undefined}
        >
          <div
            role="status"
            className="px-3 py-2 text-xs wrap-anywhere text-workspace-muted"
          >
            {waveform?.state === "failed" && (
              <div className="flex items-center gap-2">
                <span>{waveform.reason}</span>
                <Button size="xs" variant="ghost" onClick={retry}>
                  重试
                </Button>
              </div>
            )}
            {busy
              ? "正在更新时间线…"
              : message ||
                (reference && !current
                  ? "源文件已丢失或变更，请重新放入音频。"
                  : "")}
          </div>
        </AudioTimeline>
      </section>
      <SubtitlePanel
        player={player}
        subtitles={subtitles}
        {...position}
        seekAudio={seekAudio}
      />
      <Dialog.Root
        open={!!replacement}
        onOpenChange={(open) => {
          if (!open) setReplacement(null)
        }}
      >
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 bg-black/50" />
          <Dialog.Viewport className="project-workspace fixed inset-0 grid place-items-center overflow-y-auto p-4">
            <Dialog.Popup className="flex w-full max-w-md min-w-0 flex-col gap-4 rounded-xl border border-workspace-divider bg-workspace-panel p-5 text-workspace-text shadow-xl">
              <Dialog.Title className="text-base font-semibold">
                替换时间线音频？
              </Dialog.Title>
              <Dialog.Description className="text-sm text-workspace-muted">
                替换后，播放头将回到开头。两个源文件都会保留。
              </Dialog.Description>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-3 rounded-lg bg-workspace-canvas p-3 text-sm wrap-anywhere">
                <dt className="text-workspace-muted">当前音频</dt>
                <dd>{replacement?.from.name}</dd>
                <dt className="text-workspace-accent">新音频</dt>
                <dd>{replacement?.to.name}</dd>
              </dl>
              <div className="flex justify-end gap-2">
                <Dialog.Close render={<Button variant="ghost" />}>
                  取消
                </Dialog.Close>
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (!replacement) return
                    setReplacement(null)
                    const next = files.find((file) =>
                      sameFile(file, replacement.to)
                    )
                    if (!next || !sameFile(current, replacement.from)) {
                      setMessage("音频已变更，请重新选择。")
                      return
                    }
                    void applyAudio(next)
                  }}
                >
                  确认替换
                </Button>
              </div>
            </Dialog.Popup>
          </Dialog.Viewport>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}

type TimelineProps = Pick<
  ReturnType<typeof useWaveforms>,
  "waveform" | "onReadError"
> & {
  seekAudio: RefObject<((time: number) => void) | null>
  syncSubtitles: (time: number, duration: number) => void
  children: React.ReactNode
  onPlayer: (audio: HTMLAudioElement | null) => void
  onTrim: (time: number) => void
  video?: {
    name: string
    offsetMs: number
    durationMs?: number
    status: string
  }
  doc?: SubtitleDocument
  active: number
  height: number
  setHeight: (height: number) => void
  file?: File
  player: RefObject<HTMLAudioElement | null>
  busy: boolean
  dragging: boolean
  remove?: () => void
}

type Scrub = { id: number; initial: number; resume: boolean }

function AudioTimeline({
  video,
  onPlayer,
  onTrim,
  children,
  doc,
  active,
  height,
  setHeight,
  waveform,
  onReadError,
  seekAudio,
  syncSubtitles,
  file,
  player,
  busy,
  dragging,
  remove,
}: TimelineProps) {
  const {
    duration,
    time,
    playing,
    error,
    seek,
    play,
    toggle,
    rewind,
    scrubbing: scrubbingRef,
    preview,
  } = useAudioPlayback(file, player, onPlayer)
  const viewport = useRef<HTMLDivElement>(null)
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null)
  const scrub = useRef<Scrub | null>(null)
  const [follow, setFollow] = useState(true)
  const pendingScroll = useRef<number | null>(null)
  const [width, setWidth] = useState(0)
  const [left, setLeft] = useState(0)
  const [zoom, setZoom] = useState<number | null>(null)
  const resize = useRef(0)
  const cues = doc?.cues
  const subtitleEnd = useMemo(
    () => cues?.reduce((end, cue) => Math.max(end, cue.end), 0) ?? 0,
    [cues]
  )
  const length = Math.max(duration, subtitleEnd)
  const fit = length && width ? width / length : 1
  const maxScale = length
    ? Math.max(fit, Math.min(2000, 8_000_000 / length))
    : fit
  const scale = Math.max(fit, Math.min(maxScale, zoom ?? fit))
  const trackWidth = Math.max(width, length * scale)
  const videoStart = Math.max(0, -(video?.offsetMs ?? 0) / 1000)
  const videoEnd = video?.durationMs
    ? Math.min(duration, (video.durationMs - video.offsetMs) / 1000)
    : 0
  const videoTitle =
    video &&
    [
      video.name,
      video.durationMs && `原片 ${timecode(video.durationMs / 1000)}`,
      videoEnd > videoStart &&
        `覆盖 ${timecode(videoStart)} → ${timecode(videoEnd)}`,
      video.status,
    ]
      .filter(Boolean)
      .join(" · ")
  const x = Math.min(trackWidth, time * scale)
  const disabled = !duration || busy
  useEffect(() => {
    syncSubtitles(time, duration)
  }, [time, duration, syncSubtitles])

  useImperativeHandle(
    seekAudio,
    () => (seconds: number) => {
      const node = viewport.current!
      const target = seconds * scale
      if (
        target < node.scrollLeft ||
        target >= node.scrollLeft + node.clientWidth
      ) {
        node.scrollLeft = Math.max(0, target - node.clientWidth / 3)
      }
      setFollow(true)
      seek(seconds)
      node
        .querySelector<HTMLElement>('[role="slider"]')
        ?.focus({ preventScroll: true })
    },
    [scale, seek]
  )
  const { ticks, interval } = useMemo(
    () => ruler(scale, left, width, length),
    [scale, left, width, length]
  )

  useLayoutEffect(() => {
    const node = viewport.current!
    const observer = new ResizeObserver(() => setWidth(node.clientWidth))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const zoomWheel = useEffectEvent((event: WheelEvent) => {
    if (!length || busy || !event.deltaY || scrub.current) return
    event.preventDefault()
    const rect = viewport.current!.getBoundingClientRect()
    const point = event.clientX - rect.left
    changeScale(
      event.deltaY < 0 ? 1.25 : 0.8,
      point >= 0 && point <= width ? point : undefined
    )
  })
  useEffect(() => {
    const node = viewport.current!
    const panel = node.closest("section")!
    function wheel(event: WheelEvent) {
      if (event.altKey && !event.ctrlKey && !event.metaKey) zoomWheel(event)
    }
    function scrollTimeline(event: WheelEvent) {
      if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        node.scrollWidth <= node.clientWidth
      )
        return

      setFollow(false)
      // Keep native horizontal trackpad gestures and map vertical wheel steps.
      if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      event.preventDefault()
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? node.clientWidth
            : 1
      node.scrollLeft += event.deltaY * unit
    }

    node.addEventListener("wheel", scrollTimeline, { passive: false })
    panel.addEventListener("wheel", wheel, { passive: false })
    return () => {
      node.removeEventListener("wheel", scrollTimeline)
      panel.removeEventListener("wheel", wheel)
    }
  }, [])

  function changeScale(factor: number | null, anchor?: number) {
    const node = viewport.current!
    const next = factor
      ? Math.min(maxScale, Math.max(fit, scale * factor))
      : fit
    if (factor && next === scale) return
    const offset = !factor
      ? 0
      : anchor === undefined
        ? time * next - width / 2
        : ((node.scrollLeft + anchor) * next) / scale - anchor
    if (next === scale) {
      node.scrollLeft = Math.max(0, offset)
      pendingScroll.current = null
      setZoom(null)
      return
    }
    pendingScroll.current = Math.max(0, offset)
    setZoom(next <= fit ? null : next)
    if (
      anchor !== undefined &&
      playing &&
      (time * next < offset || time * next > offset + width)
    )
      setFollow(false)
  }

  useLayoutEffect(() => {
    const node = viewport.current!
    if (pendingScroll.current !== null) {
      node.scrollLeft = pendingScroll.current
      pendingScroll.current = null
    } else if (
      playing &&
      follow &&
      (x < node.scrollLeft || x > node.scrollLeft + width - 1)
    ) {
      node.scrollLeft = Math.max(0, x - width * 0.1)
    }
  }, [scale, playing, x, width, follow])

  const fitShortcut = useEffectEvent(() => changeScale(null))
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (
        event.isComposing ||
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        scrub.current
      )
        return
      if (document.querySelector('[aria-modal="true"],dialog[open]')) return
      if (
        event.target instanceof Element &&
        event.target.closest("input,textarea,select,[contenteditable]")
      )
        return
      if (
        !event.shiftKey &&
        (event.code === "Backslash" || event.key === "\\") &&
        length &&
        !busy
      ) {
        event.preventDefault()
        fitShortcut()
        return
      }
      if (
        !event.shiftKey &&
        event.code === "KeyT" &&
        doc &&
        !doc.readonly &&
        !doc.draft &&
        !busy
      ) {
        event.preventDefault()
        if (!event.repeat) doc.addAtPlayer(player.current)
        return
      }
      if (
        !event.shiftKey &&
        event.code === "KeyC" &&
        doc &&
        !doc.readonly &&
        !doc.draft &&
        doc.cues.length &&
        !doc.cutting
      ) {
        event.preventDefault()
        doc.toggleCut()
        return
      }
      if (!event.shiftKey && event.code === "KeyV" && doc?.cutting) {
        event.preventDefault()
        doc.toggleCut()
        return
      }
      if (disabled) return
      if (
        event.target instanceof Element &&
        event.target.closest(
          'input, textarea, select, button, a, [contenteditable], [role="button"]'
        )
      )
        return
      if (event.code === "Space") {
        event.preventDefault()
        if (!event.repeat) {
          setFollow(true)
          toggle()
        }
      } else if (event.key === "Home") {
        event.preventDefault()
        rewind()
        viewport.current!.scrollLeft = 0
      }
    }
    window.addEventListener("keydown", keydown)
    return () => window.removeEventListener("keydown", keydown)
  }, [disabled, toggle, rewind, doc, length, busy, player])

  function position(clientX: number) {
    const node = viewport.current!
    const offset = clientX - node.getBoundingClientRect().left + node.scrollLeft
    return Math.min(duration, Math.max(0, offset / scale))
  }

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (disabled || event.button !== 0 || scrub.current) return
    const audio = player.current!
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    scrub.current = {
      id: event.pointerId,
      initial: audio.currentTime,
      resume: !audio.paused,
    }
    scrubbingRef.current = true
    audio.pause()
    preview(position(event.clientX))
  }

  function finish(event: PointerEvent<HTMLDivElement>, cancel: boolean) {
    const session = scrub.current
    if (!session || session.id !== event.pointerId) return
    scrub.current = null
    scrubbingRef.current = false
    setFollow(true)
    const next = cancel ? session.initial : position(event.clientX)
    seek(next)
    if (session.resume && next < duration) play()
  }

  return (
    <>
      <div
        role="group"
        aria-label="时间线工具栏"
        className="flex flex-col items-center gap-1 overflow-y-auto border-r border-workspace-divider bg-workspace-canvas py-2"
      >
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="跟随播放头翻页"
          aria-pressed={follow}
          title={`跟随播放头翻页（${follow ? "已开启" : "已关闭"}）`}
          disabled={disabled}
          className="aria-pressed:bg-workspace-accent aria-pressed:text-workspace-canvas aria-pressed:hover:bg-workspace-accent/90 aria-pressed:hover:text-workspace-canvas"
          onClick={() => setFollow((enabled) => !enabled)}
        >
          <ArrowRightToLineIcon />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          title="选择和拖动字幕 (V)"
          aria-label="拖动字幕"
          aria-pressed={!doc?.cutting}
          disabled={!doc || doc.readonly}
          className="aria-pressed:bg-workspace-accent aria-pressed:text-workspace-canvas"
          onClick={() => {
            if (doc?.cutting) doc.toggleCut()
          }}
        >
          <MousePointer2Icon />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          title="连续切割字幕 (C)"
          aria-label="切割字幕"
          aria-pressed={doc?.cutting ?? false}
          className="aria-pressed:bg-workspace-accent aria-pressed:text-workspace-canvas"
          disabled={!doc || doc.readonly || !!doc.draft || !doc.cues.length}
          onClick={() => {
            if (!doc?.cutting) doc?.toggleCut()
          }}
        >
          <ScissorsIcon />
        </Button>
      </div>
      <div className="min-w-0 overflow-y-auto">
        <div
          ref={setToolbar}
          className="relative flex min-h-9 flex-wrap items-center gap-x-1 gap-y-1 border-b border-workspace-divider bg-workspace-bar py-1 pr-2 pl-3 text-xs"
        >
          <h2 className="mr-2 font-medium tracking-wide">时间线</h2>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              title="回到开头 (Home)"
              aria-label="回到开头"
              disabled={disabled}
              onClick={() => {
                rewind()
                viewport.current!.scrollLeft = 0
              }}
            >
              <SkipBackIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={playing ? "暂停" : "播放"}
              title="播放 / 暂停 (空格)"
              disabled={disabled}
              onClick={() => {
                setFollow(true)
                toggle()
              }}
            >
              {playing ? <PauseIcon /> : <PlayIcon />}
            </Button>
            <span className="font-mono tabular-nums">
              <span className="text-workspace-accent">{timecode(time)}</span>{" "}
              <span className="text-workspace-muted">
                / {timecode(duration)}
              </span>
            </span>
          </div>
          <div className="ml-auto flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="缩小时间线"
              title="缩小 (Alt + 滚轮向下)"
              disabled={!length || busy || scale <= fit}
              onClick={() => changeScale(0.5)}
            >
              <MinusIcon />
            </Button>
            <Button
              variant="ghost"
              size="xs"
              disabled={!length || busy || zoom === null}
              title="适配 (\)"
              onClick={() => changeScale(null)}
            >
              适配
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="放大时间线"
              title="放大 (Alt + 滚轮向上)"
              disabled={!length || busy || scale >= maxScale}
              onClick={() => changeScale(2)}
            >
              <PlusIcon />
            </Button>
            {remove && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="移出时间线"
                title="移出时间线，保留源文件"
                disabled={busy}
                onClick={remove}
              >
                <XIcon />
              </Button>
            )}
          </div>
        </div>
        <div className="relative flex min-w-0 shrink-0 text-xs select-none">
          <div className="w-12 shrink-0 border-r border-workspace-divider">
            <div className="h-8 border-b border-workspace-divider bg-workspace-canvas" />
            {cues && (
              <div
                title="字幕轨道"
                className="grid h-10 place-items-center border-b border-workspace-divider bg-workspace-bar font-mono text-yellow-300"
              >
                S1
              </div>
            )}
            {video && (
              <div
                title="视频轨道"
                className="grid h-10 place-items-center border-b border-workspace-divider bg-workspace-bar font-mono text-sky-300"
              >
                V1
              </div>
            )}
            <div
              style={{ height }}
              className="grid place-items-center border-b border-workspace-divider bg-workspace-bar font-mono text-workspace-accent"
            >
              A1
            </div>
          </div>
          <div
            ref={viewport}
            className="relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-contain"
            onScroll={(event) => setLeft(event.currentTarget.scrollLeft)}
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) setFollow(false)
            }}
          >
            <div
              className={cn(
                "relative overflow-clip outline-none focus-visible:ring-2 focus-visible:ring-workspace-accent focus-visible:ring-inset",
                !disabled && "cursor-crosshair touch-pan-x"
              )}
              style={{ width: trackWidth || "100%" }}
              role="slider"
              tabIndex={disabled ? -1 : 0}
              aria-label="音频播放位置"
              aria-disabled={disabled}
              aria-valuemin={0}
              aria-valuemax={duration}
              aria-valuenow={time}
              aria-valuetext={timecode(time)}
              onKeyDown={(event) => {
                if (disabled || scrub.current) return
                if (!["ArrowLeft", "ArrowRight", "End"].includes(event.key))
                  return
                event.preventDefault()
                const target =
                  event.key === "End"
                    ? duration
                    : Math.min(
                        duration,
                        Math.max(0, time + (event.key === "ArrowLeft" ? -1 : 1))
                      )
                seek(target)
                if (target * scale < left || target * scale >= left + width)
                  viewport.current!.scrollLeft = Math.max(
                    0,
                    target * scale - width / 2
                  )
              }}
              onPointerDown={begin}
              onPointerMove={(event) => {
                if (scrub.current?.id === event.pointerId)
                  preview(position(event.clientX))
              }}
              onPointerUp={(event) => finish(event, false)}
              onPointerCancel={(event) => finish(event, true)}
              onLostPointerCapture={(event) => finish(event, true)}
            >
              <div
                aria-hidden="true"
                className="relative h-8 overflow-hidden border-b border-workspace-divider bg-workspace-canvas font-mono text-[11px] text-workspace-muted"
              >
                <div
                  className="absolute inset-x-0 bottom-0 h-1.5"
                  style={{
                    backgroundImage:
                      "linear-gradient(to right, var(--workspace-muted) 1px, transparent 1px)",
                    backgroundSize: `${length ? interval : 16}px 100%`,
                  }}
                />
                {ticks.map((tick) => (
                  <span
                    key={tick.x}
                    className="absolute bottom-0 h-6 border-l border-workspace-muted pl-1"
                    style={{ left: tick.x }}
                  >
                    {tick.label}
                  </span>
                ))}
              </div>
              {cues && (
                <div className="h-10 border-b border-workspace-divider bg-yellow-400/5" />
              )}
              {video && (
                <div
                  className="relative h-10 border-b border-workspace-divider bg-sky-400/5"
                  title={videoTitle}
                >
                  {videoEnd > videoStart ? (
                    <div
                      className={cn(
                        "absolute inset-y-1 rounded-sm bg-sky-300 text-workspace-canvas",
                        video.status !== "已连接" && "opacity-60"
                      )}
                      style={{
                        left: videoStart * scale,
                        width: (videoEnd - videoStart) * scale,
                      }}
                    >
                      <div
                        className="sticky left-0 flex h-full items-center gap-2 overflow-hidden"
                        style={{ maxWidth: width }}
                      >
                        <VideoIcon
                          className="ml-2 size-4 shrink-0"
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {video.status !== "已连接" && `${video.status} · `}
                          {video.name}
                        </span>
                        <span className="mr-2 font-mono">
                          {timecode(videoEnd - videoStart, false)}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <span className="sticky left-0 px-2 leading-10 text-workspace-muted">
                      {video.status !== "已连接"
                        ? video.status
                        : !duration || !video.durationMs
                          ? "正在读取时长…"
                          : "无重叠画面"}
                    </span>
                  )}
                </div>
              )}
              <div
                style={{ height }}
                className={cn(
                  "flex border-b border-workspace-divider py-1.5",
                  dragging &&
                    "bg-workspace-accent/20 ring-2 ring-workspace-accent ring-inset"
                )}
              >
                {dragging || !file || !duration ? (
                  <div
                    className="sticky left-0 grid place-items-center px-2 text-center text-workspace-muted"
                    style={{ width: width || "100%" }}
                  >
                    {dragging
                      ? "松开放入 A1 · 从 00:00 开始"
                      : error ||
                        (file ? "正在读取音频…" : "从文件列表拖入音频")}
                  </div>
                ) : (
                  <div
                    style={{ width: duration * scale }}
                    className="flex min-w-0 flex-col rounded-sm border border-workspace-accent bg-workspace-accent/25"
                    title={file.name}
                  >
                    <div
                      className={cn(
                        "sticky left-0 flex items-center gap-2 overflow-hidden bg-workspace-accent px-2 py-1 font-medium text-workspace-canvas",
                        height < 60 && "flex-1"
                      )}
                      style={{ maxWidth: width }}
                    >
                      <AudioLinesIcon
                        className="size-4 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="flex-1 truncate">{file.name}</span>
                      <span className="font-mono">
                        {timecode(duration, false)}
                      </span>
                    </div>
                    {height >= 60 && (
                      <WaveformCanvas
                        waveform={waveform}
                        scale={scale}
                        left={Math.min(
                          left,
                          Math.max(0, duration * scale - width)
                        )}
                        width={width}
                        onReadError={onReadError}
                      />
                    )}
                  </div>
                )}
              </div>
              {!!duration && (
                <div
                  className="pointer-events-none absolute inset-y-0 left-0 z-10 w-0.5 bg-brand-mark"
                  style={{
                    transform: `translateX(${Math.min(x, Math.max(0, trackWidth - 2))}px)`,
                  }}
                >
                  <div className="pointer-events-auto absolute -left-3 h-8 w-6 cursor-ew-resize touch-none">
                    <div className="mx-auto size-3 bg-brand-mark [clip-path:polygon(0_0,100%_0,100%_55%,50%_100%,0_55%)]" />
                  </div>
                </div>
              )}
            </div>
            {doc && (
              <SubtitleTrack
                onTrim={onTrim}
                toolbar={toolbar}
                doc={doc}
                active={active}
                scale={scale}
                left={left}
                width={width}
                trackWidth={trackWidth}
                player={player}
              />
            )}
          </div>
          <div
            role="separator"
            tabIndex={0}
            aria-label="A1 音频轨道高度"
            aria-valuemin={40}
            aria-valuenow={height}
            aria-valuetext={`${height} 像素`}
            title="拖动调整音频轨道高度，双击恢复默认高度"
            className="absolute inset-x-0 z-10 flex h-2.5 cursor-ns-resize touch-none items-center justify-center hover:bg-workspace-accent/30 focus-visible:bg-workspace-accent/30"
            style={{
              top: `calc(${2 + (cues ? 2.5 : 0) + (video ? 2.5 : 0)}rem + ${height - 10}px)`,
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              resize.current = height - e.clientY
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId))
                setHeight(Math.max(40, Math.round(resize.current + e.clientY)))
            }}
            onDoubleClick={() => setHeight(80)}
            onKeyDown={(e) => {
              if (
                e.key === "ArrowUp" ||
                e.key === "ArrowDown" ||
                e.key === "Home"
              ) {
                e.preventDefault()
                setHeight(
                  e.key === "Home"
                    ? 40
                    : Math.max(40, height + (e.key === "ArrowUp" ? -8 : 8))
                )
              }
            }}
          >
            <span className="h-0.5 w-10 rounded bg-workspace-muted" />
          </div>
        </div>
        {error && !!duration && (
          <p role="alert" className="px-3 py-2 text-xs">
            {error}
          </p>
        )}
        {children}
      </div>
    </>
  )
}
