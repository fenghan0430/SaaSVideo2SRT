import { useCallback, useRef, useState } from "react"
import { VideoIcon, SubtitlesIcon, EyeOffIcon, EyeIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  sameFile,
  isProjectAudio,
  saveVideoLink,
  videoFor,
} from "@/lib/opfs-files"
import {
  type LocalProject,
  errorMessage,
  ProjectError,
} from "@/lib/opfs-projects"
import { droppedFiles, pickFiles, type LocalFile } from "@/lib/video-handles"
import { audioDragType, timecode } from "./timeline-scale"
import { probeVideo, type VideoLinks } from "./use-video-links"
import { LocalVideo } from "./local-video"

type Props = {
  project: LocalProject
  files: File[]
  current?: File
  audio: HTMLAudioElement | null
  links: VideoLinks
  properties: (file: File) => void
  caption?: string
  boundary?: number
  returnToHead: () => void
}
export function MediaPreview({
  project,
  files,
  current,
  audio,
  links,
  properties,
  caption,
  boundary,
  returnToHead,
}: Props) {
  const link = videoFor(project, current)
  const access = link && links.access[link.bindingId]
  const [drag, setDrag] = useState("")
  const [hidden, setHidden] = useState(false)
  const [subtitles, setSubtitles] = useState(true)
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const { failed } = links
  const bindingId = link?.bindingId
  const onFailure = useCallback(() => {
    if (bindingId) failed(bindingId)
  }, [bindingId, failed])
  async function bind(local?: LocalFile) {
    if (!local || busy || !current) return
    setBusy(true)
    setNotice("")
    try {
      const next = await probeVideo(local.file)
      if (link && sameFile(link, local.file)) next.offsetMs = link.offsetMs
      const warning = await saveVideoLink(
        project.id,
        current,
        link,
        next,
        local.handle,
        true
      )
      links.remember(next, local)
      setHidden(false)
      setNotice(
        warning || (!local.handle ? "本次已连接，重开项目需重新定位。" : "")
      )
    } catch (error) {
      setNotice(errorMessage(error, "绑定失败，请重新选择视频。"))
    } finally {
      setBusy(false)
    }
  }
  function drop(transfer: DataTransfer) {
    setDrag("")
    if (busy) return
    if (transfer.types.includes(audioDragType)) {
      try {
        const payload = JSON.parse(transfer.getData(audioDragType))
        const audioFile = files.find(
          (f) => isProjectAudio(f) && sameFile(f, payload.file)
        )
        if (!audioFile || payload.id !== project.id)
          throw new ProjectError("请选择当前项目音频。")
        properties(audioFile)
      } catch {
        setNotice("请拖入当前项目音频。")
      }
      return
    }
    if (!current) {
      setNotice("请先将音频放入 A1。")
      return
    }
    if (transfer.files.length !== 1) {
      setNotice("请拖入一个本机视频。")
      return
    }
    void droppedFiles(transfer).then(([local]) => bind(local))
  }
  const unresolved = (project.audioProperties ?? []).filter(
    ({ video, audio }) => {
      const a = links.access[video.bindingId]
      return a && !a.file && files.some((f) => sameFile(f, audio))
    }
  )
  const [later, setLater] = useState("")
  const summary = unresolved.map((p) => p.video.bindingId).join(",")
  const first =
    unresolved.find((p) => p.video.bindingId === bindingId) ?? unresolved[0]
  const missing = first && files.find((f) => sameFile(f, first.audio))
  return (
    <section
      aria-label="媒体预览"
      className="relative flex min-h-64 min-w-0 flex-col bg-workspace-panel text-xs lg:col-start-2 lg:row-start-1 lg:min-h-0"
      onDragOver={(e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = "copy"
        setDrag(
          e.dataTransfer.types.includes(audioDragType)
            ? "打开音频属性，绑定本机视频"
            : current
              ? `${link ? "更换" : "绑定"}「${current.name}」的本机画面`
              : "请先将音频放入 A1"
        )
      }}
      onDragLeave={(e) => {
        if (!(
          e.relatedTarget instanceof Node &&
          e.currentTarget.contains(e.relatedTarget)
        ))
          setDrag("")
      }}
      onDrop={(e) => {
        e.preventDefault()
        drop(e.dataTransfer)
      }}
    >
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-workspace-divider bg-workspace-bar px-3">
        <h2 className="mr-auto font-medium tracking-wide">媒体预览</h2>
        {boundary !== undefined && link && (
          <Button variant="ghost" size="xs" onClick={returnToHead}>
            边界 {timecode(boundary)} · 返回播放头
          </Button>
        )}
        <Button
          title="叠加字幕"
          aria-label="叠加字幕"
          aria-pressed={subtitles}
          variant="ghost"
          size="icon-sm"
          className="aria-pressed:text-workspace-accent"
          onClick={() => setSubtitles(!subtitles)}
        >
          <SubtitlesIcon />
        </Button>
        {access?.file && (
          <Button
            title={hidden ? "显示画面" : "隐藏画面"}
            aria-label={hidden ? "显示画面" : "隐藏画面"}
            size="icon-sm"
            variant="ghost"
            onClick={() => setHidden(!hidden)}
          >
            {hidden ? <EyeIcon /> : <EyeOffIcon />}
          </Button>
        )}
      </div>
      {first && missing && later !== summary && (
        <div className="flex items-center gap-2 px-3 py-1 text-yellow-200">
          <span className="min-w-0 flex-1 truncate">
            {unresolved.length} 份视频待处理 · {first.video.name}
          </span>
          {links.access[first.video.bindingId]?.state === "待授权" ? (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => void links.authorize(first.video)}
            >
              重新授权
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => properties(missing)}
            >
              处理
            </Button>
          )}
          <Button variant="ghost" size="xs" onClick={() => setLater(summary)}>
            稍后
          </Button>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-hidden bg-workspace-canvas text-center text-workspace-muted">
        {audio && access?.file && link && !hidden ? (
          <>
            <LocalVideo
              loaded={(node) => links.loaded(link.bindingId, node)}
              audio={audio}
              file={access.file}
              offsetMs={link.offsetMs}
              boundary={boundary}
              failed={onFailure}
            />
            {subtitles && caption && (
              <div className="pointer-events-none absolute inset-x-4 bottom-[8%] text-base font-medium whitespace-pre-line text-white">
                <span className="bg-black/65 px-2 py-0.5">{caption}</span>
              </div>
            )}
          </>
        ) : (
          <>
            <VideoIcon className="size-6 text-workspace-accent" />
            <p>
              {!current
                ? "先将音频放入 A1"
                : link
                  ? hidden
                    ? "已隐藏画面"
                    : (access?.state ?? "正在检查原片…")
                  : "拖入本机视频，仅使用画面，不上传原片"}
            </p>
            {current && !hidden && (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void pickFiles(false, () => input.current?.click()).then(
                    ([file]) => bind(file)
                  )
                }
              >
                {link ? "选择本机视频" : "绑定本机视频"}
              </Button>
            )}
          </>
        )}
        <input
          ref={input}
          hidden
          type="file"
          aria-label="选择本机视频"
          accept="video/*,.mkv,.mov,.m4v,.ts"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ""
            if (file) void bind({ file })
          }}
        />
      </div>
      {(notice || busy) && (
        <div
          className="flex items-center justify-between px-3 py-1 text-yellow-200"
          role="status"
        >
          {busy ? "正在检查视频…" : notice}
          {!busy && (
            <Button size="xs" variant="ghost" onClick={() => setNotice("")}>
              关闭
            </Button>
          )}
        </div>
      )}
      <div className="flex min-h-12 items-center gap-2 border-t border-workspace-divider px-3 py-1">
        <div className="min-w-0 flex-1">
          <p className="truncate">声音 · {current?.name ?? "未选择音频"}</p>
          <p className="flex gap-1 text-workspace-accent">
            <span className="truncate">画面 · {link?.name ?? "未绑定"}</span>
            {!!link?.offsetMs && (
              <span className="shrink-0">· 偏移 {link.offsetMs}ms</span>
            )}
          </p>
        </div>
        {current && (
          <Button variant="ghost" size="xs" onClick={() => properties(current)}>
            更换视频
          </Button>
        )}
      </div>
      {drag && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-workspace-canvas/90 text-workspace-accent ring-2 ring-inset">
          {drag}
        </div>
      )}
    </section>
  )
}
