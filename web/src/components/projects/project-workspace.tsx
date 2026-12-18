import { ArrowLeftIcon, LanguagesIcon, MicIcon } from "lucide-react"
import { type ReactNode, useCallback } from "react"
import { Link, useParams } from "react-router"

import { VideoAsrLogo } from "@/components/video-asr-logo"
import { readWorkspace } from "@/lib/opfs-files"
import { TimelinePanels } from "./audio-timeline"
import { useProjectData } from "./use-project-data"
import { cn } from "@/lib/utils"

export function ProjectWorkspace() {
  const { projectId = "" } = useParams()
  return <Workspace key={projectId} id={projectId} />
}

function Workspace({ id }: { id: string }) {
  const load = useCallback(() => readWorkspace(id), [id])
  const { data, error, refresh } = useProjectData(load)
  const project = data?.project

  return (
    <div className="project-workspace flex min-h-dvh flex-col bg-workspace-canvas text-workspace-text">
      <header className="flex min-h-12 items-center gap-3 border-b border-workspace-divider bg-workspace-bar px-3 sm:px-4">
        <VideoAsrLogo compactOnMobile />
        <Link
          to="/projects"
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 px-2 text-xs text-workspace-muted hover:bg-workspace-panel hover:text-workspace-text focus-visible:outline-2 focus-visible:outline-workspace-accent"
        >
          <ArrowLeftIcon aria-hidden="true" className="size-4" />
          返回项目
        </Link>
        <h1
          className="min-w-0 flex-1 truncate border-l border-workspace-divider pl-3 text-sm font-medium"
          title={project?.name}
        >
          {project?.name ?? "项目工作台"}
        </h1>
      </header>

      {data ? (
        <main className="grid flex-1 gap-px bg-workspace-divider lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)] lg:grid-rows-[minmax(15rem,9fr)_minmax(13rem,11fr)]">
          <WorkspacePanel
            title="功能"
            className="min-h-36 lg:col-start-1 lg:row-start-1"
          >
            <ul className="divide-y divide-workspace-divider text-sm">
              <li className="flex items-center gap-3 px-3 py-3">
                <MicIcon
                  aria-hidden="true"
                  className="size-4 text-workspace-accent"
                />
                ASR 语音识别
              </li>
              <li className="flex items-center gap-3 px-3 py-3">
                <LanguagesIcon
                  aria-hidden="true"
                  className="size-4 text-workspace-accent"
                />
                大模型翻译
              </li>
            </ul>
          </WorkspacePanel>

          <TimelinePanels
            project={data.project}
            files={data.files}
            refresh={refresh}
          />
        </main>
      ) : (
        <main className="grid flex-1 place-items-center p-6 text-center">
          <div className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">
              {error ?? "正在打开项目…"}
            </h2>
            {error && (
              <button
                type="button"
                onClick={refresh}
                className="text-sm underline"
              >
                重新读取
              </button>
            )}
          </div>
        </main>
      )}
    </div>
  )
}

function WorkspacePanel({
  title,
  className,
  children,
}: {
  title: string
  className: string
  children: ReactNode
}) {
  return (
    <section
      aria-label={title}
      className={cn("flex min-w-0 flex-col bg-workspace-panel", className)}
    >
      <h2 className="flex h-9 shrink-0 items-center border-b border-workspace-divider bg-workspace-bar px-3 text-xs font-medium tracking-wide">
        {title}
      </h2>
      {children}
    </section>
  )
}
