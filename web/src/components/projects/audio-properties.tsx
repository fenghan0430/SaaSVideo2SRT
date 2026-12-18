import { Dialog } from "@base-ui/react/dialog"
import { useEffect, useRef, useState, type RefObject } from "react"
import { Trash2Icon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  deleteProjectFile,
  sameFile,
  saveVideoLink,
  videoFor,
} from "@/lib/opfs-files"
import {
  errorMessage,
  type LocalProject,
  type VideoLink,
} from "@/lib/opfs-projects"
import { pickFiles, type LocalFile } from "@/lib/video-handles"
import type { WaveformStatus } from "@/lib/opfs-waveforms"
import { timecode } from "./timeline-scale"
import { probeVideo, type VideoLinks } from "./use-video-links"

type Props = {
  project: LocalProject
  file: File
  waveform?: WaveformStatus
  retry: () => void
  links: VideoLinks
  close: () => void
  player: RefObject<HTMLAudioElement | null>
}
function offsetLabel(value: number) {
  return `${value > 0 ? "+" : ""}${value} ms`
}

export function AudioProperties({
  project,
  file,
  waveform,
  retry,
  links,
  close,
  player,
}: Props) {
  const [previous] = useState(() => videoFor(project, file))
  const [link, setLink] = useState<VideoLink | undefined>(previous)
  const [local, setLocal] = useState<LocalFile>()
  const [offset, setOffset] = useState(String(previous?.offsetMs ?? 0))
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const ext = file.name.slice(file.name.lastIndexOf("."))
  const [name, setName] = useState(file.name.slice(0, -ext.length))
  const invalidName = !name.trim() || /[\\/]/.test(name)
  const [duration, setDuration] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const reconnect = useRef(false)
  const access = link && links.access[link.bindingId]
  const video = local?.file ?? access?.file
  const info = waveform?.state === "ready" ? waveform.info : null
  const seconds = duration || info?.durationSeconds || 0
  const offsetMs = Number(offset)
  const valid = !!offset.trim() && Number.isSafeInteger(offsetMs)
  const details = access?.metadata ?? link
  const outside =
    link &&
    seconds > 0 &&
    (offsetMs <= -seconds * 1000 ||
      (!!details?.durationMs && offsetMs >= details.durationMs))
  useEffect(() => {
    player.current?.pause()
    const audio = new Audio()
    audio.preload = "metadata"
    audio.onloadedmetadata = () => setDuration(audio.duration)
    const url = URL.createObjectURL(file)
    audio.setAttribute("src", url)
    return () => {
      audio.onloadedmetadata = null
      audio.removeAttribute("src")
      audio.load()
      URL.revokeObjectURL(url)
    }
  }, [file, player])

  async function choose(candidate?: LocalFile) {
    if (!candidate) return
    setBusy(true)
    setNotice("")
    try {
      const next = await probeVideo(candidate.file)
      const matching =
        previous &&
        sameFile(previous, next) &&
        (!previous.durationMs || previous.durationMs === next.durationMs)
      if (
        reconnect.current &&
        previous &&
        !matching &&
        !window.confirm(
          `所选文件与原片信息不一致。\n原片：${previous.name}（${previous.size} 字节）\n新片：${next.name}（${next.size} 字节）\n按更换视频处理并归零偏移？`
        )
      )
        return
      if (reconnect.current && matching) {
        next.origin = previous.origin
        setOffset(String(previous.offsetMs))
      } else setOffset("0")
      setLink(next)
      setLocal(candidate)
      if (!candidate.handle)
        setNotice("本次可预览，浏览器未提供文件句柄，重开需重新定位。")
    } catch (e) {
      setNotice(errorMessage(e, "读取视频失败，已保留原绑定。"))
    } finally {
      setBusy(false)
    }
  }
  async function pick(relink: boolean) {
    reconnect.current = relink
    const [candidate] = await pickFiles(false, () => input.current?.click())
    await choose(candidate)
  }
  async function submit() {
    if (busy) return
    setBusy(true)
    setNotice("")
    try {
      if (deleting) {
        const warning = await deleteProjectFile(project.id, file)
        if (warning) window.alert(warning)
      } else {
        const next = link && { ...link, ...access?.metadata, offsetMs }
        const warning = await saveVideoLink(
          project.id,
          file,
          previous,
          next,
          local?.handle,
          false,
          name.trim() + ext
        )
        if (next && local) links.remember(next, local)
        if (warning) window.alert(warning)
      }
      close()
    } catch (e) {
      setNotice(errorMessage(e, "操作失败，请重试。"))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-black/60" />
        <Dialog.Viewport className="project-workspace fixed inset-0 grid place-items-center overflow-y-auto p-4">
          <Dialog.Popup className="w-full max-w-lg rounded-lg border border-workspace-divider bg-workspace-panel text-sm text-workspace-text shadow-xl">
            <div className="flex items-center justify-between border-b border-workspace-divider bg-workspace-bar px-4 py-2">
              <Dialog.Title className="font-semibold">
                {deleting ? "删除项目音频？" : "音频属性"}
              </Dialog.Title>
              <Dialog.Close
                disabled={busy}
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="关闭属性"
                  />
                }
              >
                <XIcon />
              </Dialog.Close>
            </div>
            <div className="grid gap-3 p-4 text-xs">
              <Dialog.Description
                className={deleting ? "wrap-anywhere" : "sr-only"}
              >
                {file.name}
              </Dialog.Description>
              {deleting ? (
                <p>
                  将删除项目中的音频、波形及视频绑定，并从 A1
                  移除。字幕和电脑上的视频原片会保留。此操作无法撤销。
                </p>
              ) : (
                <>
                  <label className="flex items-center gap-2">
                    音频名称
                    <input
                      aria-label="音频名称"
                      disabled={busy}
                      aria-invalid={invalidName}
                      className="min-w-0 flex-1 rounded border border-workspace-divider bg-workspace-canvas px-2 py-1 text-sm text-workspace-accent"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                    <span>{ext}</span>
                  </label>
                  {invalidName && (
                    <p role="alert" className="text-yellow-200">
                      请输入名称，不能包含斜杠或反斜杠。
                    </p>
                  )}
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-workspace-muted">
                    <span>{file.name.split(".").pop()?.toUpperCase()}</span>
                    <span>{(file.size / 1048576).toFixed(2)} MiB</span>
                    <span>{seconds ? timecode(seconds) : "时长读取中"}</span>
                    {info && (
                      <span>
                        {info.sampleRate} Hz · {info.channelCount} 声道
                      </span>
                    )}
                    {seconds > 0 && (
                      <span>
                        约 {Math.round((file.size * 8) / seconds / 1000)} kbps
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    音频波形{" "}
                    <span className="text-workspace-accent">
                      {!waveform
                        ? "等待生成"
                        : waveform.state === "ready"
                          ? "已生成"
                          : waveform.state === "failed"
                            ? waveform.reason
                            : `正在生成 ${waveform.percent ?? 0}%`}
                    </span>
                    {waveform?.state === "failed" && (
                      <Button variant="ghost" size="xs" onClick={retry}>
                        重试
                      </Button>
                    )}
                  </div>
                  <div className="flex items-center justify-between border-t border-workspace-divider pt-3">
                    <b>本机视频</b>
                    <span>
                      {local
                        ? "待保存"
                        : link
                          ? (access?.state ?? "检查中")
                          : "未绑定"}
                    </span>
                  </div>
                  {link && (
                    <div className="wrap-anywhere">
                      <p>{link.name}</p>
                      <p className="mt-1 text-workspace-muted">
                        {(link.size / 1048576).toFixed(2)} MiB{" "}
                        {details?.width &&
                          ` · ${details.width} × ${details.height}`}{" "}
                        {details?.durationMs &&
                          ` · ${timecode(details.durationMs / 1000)}`}
                      </p>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {link && !video && access?.handle && (
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => void links.authorize(link)}
                      >
                        重新授权
                      </Button>
                    )}
                    {link && !video && (
                      <Button
                        disabled={busy}
                        variant="secondary"
                        size="xs"
                        onClick={() => void pick(true)}
                      >
                        重新定位原片
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="xs"
                      disabled={busy}
                      onClick={() => void pick(false)}
                    >
                      {link ? "更换视频" : "绑定本机视频"}
                    </Button>
                    {link && (
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={busy}
                        onClick={() => {
                          setLocal(undefined)
                          setLink(undefined)
                          setNotice("保存后解除绑定，电脑原片不受影响。")
                        }}
                      >
                        解除绑定
                      </Button>
                    )}
                    <input
                      type="file"
                      hidden
                      ref={input}
                      aria-label="属性选择视频"
                      accept="video/*,.mov,.mkv,.ts"
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        e.target.value = ""
                        if (file) void choose({ file })
                      }}
                    />
                  </div>
                  {link && (
                    <>
                      <div className="flex flex-wrap items-center gap-1">
                        <label>
                          画面偏移{" "}
                          <input
                            className="w-24 rounded border border-workspace-divider bg-workspace-canvas px-2 py-1 font-mono"
                            type="number"
                            step="1"
                            value={offset}
                            onChange={(e) => setOffset(e.target.value)}
                          />{" "}
                          ms
                        </label>
                        {[-100, -40, 40, 100].map((n) => (
                          <Button
                            key={n}
                            title={offsetLabel(n)}
                            variant="ghost"
                            size="xs"
                            onClick={() =>
                              setOffset(String((valid ? offsetMs : 0) + n))
                            }
                          >
                            {n > 0 ? "+" : ""}
                            {n}
                          </Button>
                        ))}
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => setOffset("0")}
                        >
                          归零
                        </Button>
                      </div>
                      <p className="text-workspace-muted">
                        正值读取视频中更靠后的画面，音频和字幕时间不变。
                      </p>
                      {(!valid || outside) && (
                        <p className="text-yellow-200">
                          {!valid
                            ? "请输入整数毫秒。"
                            : "音视频没有重叠时间，请调整偏移。"}
                        </p>
                      )}
                    </>
                  )}
                  <p className="text-workspace-muted">
                    仅在本机读取画面，不上传原片。浏览器不会提供完整磁盘路径。
                  </p>
                </>
              )}
              {notice && (
                <p role="status" className="text-yellow-200">
                  {notice}
                </p>
              )}
              <div className="flex items-center gap-2 border-t border-workspace-divider pt-3">
                {!deleting && (
                  <Button
                    size="xs"
                    variant="ghost"
                    className="text-red-300"
                    disabled={busy}
                    onClick={() => {
                      setDeleting(true)
                    }}
                  >
                    <Trash2Icon />
                    删除项目音频
                  </Button>
                )}
                <Button
                  className="ml-auto"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => (deleting ? setDeleting(false) : close())}
                >
                  取消
                </Button>
                <Button
                  size="sm"
                  variant={deleting ? "destructive" : "secondary"}
                  disabled={
                    busy ||
                    (!deleting &&
                      (invalidName || (!!link && (!valid || !!outside))))
                  }
                  onClick={() => void submit()}
                >
                  {deleting ? "确认删除" : "保存属性"}
                </Button>
              </div>
            </div>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
