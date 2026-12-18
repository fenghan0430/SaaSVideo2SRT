import {
  AudioLinesIcon,
  ListPlusIcon,
  FileTextIcon,
  FolderUpIcon,
  PlusIcon,
  PencilIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  acceptedFiles,
  fileReference,
  deleteProjectFile,
  importProjectFile,
  isProjectAudio,
  isSubtitle,
  isVideo,
} from "@/lib/opfs-files"
import { errorMessage } from "@/lib/opfs-projects"
import { subtitleDragType } from "@/lib/subtitles"
import { cn } from "@/lib/utils"
import { audioDragType } from "./timeline-scale"
import { pickFiles, droppedFiles, type LocalFile } from "@/lib/video-handles"
import type { VideoLink } from "@/lib/opfs-projects"

function sizeLabel(bytes: number) {
  const unit = Math.min(3, Math.floor(Math.log2(Math.max(bytes, 1)) / 10))
  return `${Number((bytes / 1024 ** unit).toFixed(1))} ${["B", "KB", "MB", "GB"][unit]}`
}

function FileName({ name }: { name: string }) {
  const dot = name.lastIndexOf(".")
  return (
    <span title={name} className="flex min-w-0 flex-1">
      <span className="truncate">{name.slice(0, dot)}</span>
      <span className="shrink-0">{name.slice(dot)}</span>
    </span>
  )
}

type Props = {
  properties: (file: File) => void
  videoStatus: (file: File) => string | undefined
  remember: (link: VideoLink, local: LocalFile) => void
  id: string
  files: File[]
  refresh: () => void
  current?: File
  subtitle?: File
  protectSubtitle?: boolean
  onOpenSubtitle: (file: File) => void
  onPlace: (file: File) => void
}
type Transfer = { file: File; bytes: number; index: number; total: number }

export function ProjectFiles({
  properties,
  videoStatus,
  remember,
  id,
  files,
  refresh,
  current,
  onPlace,
  subtitle,
  protectSubtitle,
  onOpenSubtitle,
}: Props) {
  const input = useRef<HTMLInputElement>(null)
  const active = useRef<AbortController | null>(null)
  const [transfer, setTransfer] = useState<Transfer | null>(null)
  const [messages, setMessages] = useState<string[]>([])
  const [dragging, setDragging] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const busy = deleting || !!transfer

  useEffect(
    () => () => {
      active.current?.abort()
    },
    []
  )

  async function remove(file: File) {
    const warning = current === file ? "该音频也将从时间线移除。" : ""
    if (
      !window.confirm(
        `确定删除项目中的「${file.name}」吗？${warning}删除后无法恢复。`
      )
    )
      return
    setDeleting(true)
    try {
      const warning = await deleteProjectFile(id, file)
      setMessages(warning ? [warning] : [])
    } catch (error) {
      setMessages([errorMessage(error, "删除文件失败，请重试。")])
      refresh()
    } finally {
      setDeleting(false)
    }
  }

  async function start(batch: LocalFile[]) {
    if (!batch.length || active.current || deleting) return
    const controller = new AbortController()
    active.current = controller
    setMessages([])
    let completed = 0
    const report = (message: string) =>
      setMessages((previous) => [...previous, message])
    try {
      for (const [index, local] of batch.entries()) {
        const { file, handle } = local
        if (controller.signal.aborted) break
        const update = (bytes: number) =>
          setTransfer({ file, bytes, index, total: batch.length })
        update(0)
        try {
          const warning = await importProjectFile(
            id,
            file,
            controller.signal,
            update,
            { handle, onBound: (link) => remember(link, local) }
          )
          completed++
          if (warning) report(`${file.name}：${warning}`)
        } catch (error) {
          if (controller.signal.aborted) break
          const reason = errorMessage(error, "导入失败，请重新选择文件后重试。")
          report(`${file.name}：${reason}`)
          if (
            error instanceof DOMException &&
            error.name === "QuotaExceededError"
          ) {
            report("已停止本批导入。")
            break
          }
        }
      }
      if (controller.signal.aborted) report("已取消未完成的导入。")
      if (completed) report(`已导入 ${completed} 个文件。`)
    } finally {
      active.current = null
      setTransfer(null)
    }
  }

  return (
    <section
      aria-label="文件"
      className={cn(
        "flex min-h-44 min-w-0 flex-col bg-workspace-panel lg:col-start-1 lg:row-start-2",
        dragging && "ring-2 ring-workspace-accent ring-inset"
      )}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return
        event.preventDefault()
        event.dataTransfer.dropEffect = busy ? "none" : "copy"
        setDragging(!busy)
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
        void droppedFiles(event.dataTransfer).then(start)
      }}
    >
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-workspace-divider bg-workspace-bar pr-1 pl-3">
        <h2 className="mr-auto text-xs font-medium tracking-wide">文件</h2>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="刷新文件列表"
          title="刷新"
          onClick={refresh}
        >
          <RefreshCwIcon aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          title="视频自动提取 MP3 并关联本机原片，不上传视频。"
          onClick={() =>
            void pickFiles(true, () => input.current?.click()).then(start)
          }
        >
          <PlusIcon aria-hidden="true" data-icon="inline-start" />
          导入文件
        </Button>
        <input
          ref={input}
          hidden
          type="file"
          multiple
          accept={acceptedFiles}
          onChange={(event) => {
            const batch = Array.from(event.target.files ?? [])
            event.target.value = ""
            void start(batch.map((file) => ({ file })))
          }}
        />
      </div>
      <div className="relative min-h-0 flex-1 text-xs">
        <div className="absolute inset-0 flex flex-col overflow-y-auto overscroll-contain">
          {messages.length > 0 && (
            <div
              role="status"
              className="flex shrink-0 items-start gap-1 border-b border-workspace-divider bg-workspace-canvas p-2"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1 wrap-anywhere">
                {messages.map((message, i) => (
                  <p key={i}>{message}</p>
                ))}
              </div>
              <Button variant="ghost" size="xs" onClick={() => setMessages([])}>
                关闭
              </Button>
            </div>
          )}
          {files.length ? (
            <ul className="divide-y divide-workspace-divider">
              {files.map((file) => {
                const audio = isProjectAudio(file)
                const status = audio ? videoStatus(file) : undefined
                const srt = isSubtitle(file)
                const selected = current === file || subtitle === file
                const Icon = audio ? AudioLinesIcon : FileTextIcon
                return (
                  <li
                    key={file.name}
                    className={cn(
                      "flex items-center gap-1 py-1 pr-1 pl-3",
                      selected && "bg-workspace-accent/15"
                    )}
                  >
                    <span
                      draggable={audio || srt}
                      onDoubleClick={() => {
                        if (srt && !busy) onOpenSubtitle(file)
                      }}
                      className={cn(
                        "flex min-w-0 flex-1 items-center gap-2 py-1",
                        (audio || srt) &&
                          "cursor-grab select-none active:cursor-grabbing"
                      )}
                      onDragStart={(event) => {
                        if (!audio && !srt) return
                        event.dataTransfer.effectAllowed = "copy"
                        event.dataTransfer.setData(
                          audio ? audioDragType : subtitleDragType,
                          JSON.stringify({ id, file: fileReference(file) })
                        )
                      }}
                    >
                      <Icon
                        aria-hidden="true"
                        className="size-4 shrink-0 text-workspace-accent"
                      />
                      <FileName name={file.name} />
                    </span>
                    <span className="shrink-0 text-workspace-muted tabular-nums">
                      {status && (
                        <span
                          className={cn(
                            "mr-2",
                            status === "已连接"
                              ? "text-workspace-accent"
                              : "text-yellow-200"
                          )}
                        >
                          {status}
                        </span>
                      )}
                      {sizeLabel(file.size)}
                    </span>
                    {(audio || srt) && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title={
                          audio
                            ? selected
                              ? "已在时间线"
                              : "放入时间线"
                            : selected
                              ? "已打开字幕"
                              : "打开字幕"
                        }
                        aria-label={`${audio ? "放入时间线" : "打开字幕"}：${file.name}`}
                        disabled={busy || selected}
                        onClick={() =>
                          audio ? onPlace(file) : onOpenSubtitle(file)
                        }
                      >
                        <ListPlusIcon aria-hidden="true" />
                      </Button>
                    )}
                    {audio ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`音频属性：${file.name}`}
                        title="音频属性"
                        disabled={busy}
                        onClick={() => properties(file)}
                      >
                        <PencilIcon />
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="删除文件"
                        aria-label={`删除文件：${file.name}`}
                        disabled={
                          busy || (protectSubtitle && file === subtitle)
                        }
                        onClick={() => remove(file)}
                      >
                        <Trash2Icon aria-hidden="true" />
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          ) : (
            !transfer && (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-3 text-center text-workspace-muted">
                <FolderUpIcon
                  aria-hidden="true"
                  className="size-5 text-workspace-accent"
                />
                <p>拖入视频、音频或 SRT 文件</p>
                <p>视频仅保存提取的 MP3</p>
              </div>
            )
          )}
        </div>
      </div>
      {transfer && (
        <div className="flex flex-col gap-1 border-t border-workspace-divider px-3 py-2 text-xs">
          <div className="flex items-center gap-2">
            <span>
              {transfer.index + 1}/{transfer.total}
            </span>
            <FileName name={transfer.file.name} />
            <Button
              variant="ghost"
              size="xs"
              onClick={() => active.current?.abort()}
            >
              取消导入
            </Button>
          </div>
          <progress
            aria-label="导入进度"
            className="h-1 w-full accent-workspace-accent"
            max={transfer.file.size || 1}
            value={transfer.bytes}
          />
          <span className="text-workspace-muted tabular-nums">
            {transfer.bytes === transfer.file.size
              ? "保存中…"
              : isVideo(transfer.file)
                ? `正在提取 MP3 · ${Math.floor((100 * transfer.bytes) / transfer.file.size)}%`
                : `${sizeLabel(transfer.bytes)} / ${sizeLabel(transfer.file.size)} · ${Math.floor((100 * transfer.bytes) / transfer.file.size)}%`}
          </span>
        </div>
      )}
    </section>
  )
}
