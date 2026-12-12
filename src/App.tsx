import { FolderIcon } from "lucide-react"

import { ProjectPage } from "@/components/projects/project-page"
import { ProjectWorkspace } from "@/components/projects/project-workspace"
import { VideoAsrLogo } from "@/components/video-asr-logo"
import { getWorkspaceProjectId, PROJECTS_PATH } from "@/lib/project-routes"

export function App() {
  const pathname = window.location.pathname.replace(/\/$/, "")
  const projectId = getWorkspaceProjectId(pathname)

  if (projectId !== null) {
    return <ProjectWorkspace projectId={projectId} />
  }

  if (pathname !== PROJECTS_PATH) {
    return (
      <main className="grid min-h-dvh place-content-center gap-3 p-6 text-center">
        <h1 className="text-xl font-semibold">页面不存在</h1>
        <a href={PROJECTS_PATH} className="text-sm underline underline-offset-4">
          返回项目列表
        </a>
      </main>
    )
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b bg-card text-card-foreground">
        <nav
          aria-label="顶部导航"
          className="flex min-h-16 items-center gap-4 px-4 py-2 sm:px-6"
        >
          <a
            href={PROJECTS_PATH}
            className="inline-flex shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <VideoAsrLogo variant="solid" />
          </a>
          <span className="border-l pl-4 text-sm text-muted-foreground">
            工作台
          </span>
        </nav>
      </header>

      <div className="grid flex-1 grid-rows-[auto_1fr] md:grid-cols-[14rem_minmax(0,1fr)] md:grid-rows-1">
        <aside className="border-b border-sidebar-border bg-sidebar px-3 py-2 text-sidebar-foreground md:border-r md:border-b-0 md:px-4 md:py-6">
          <nav
            aria-labelledby="workspace-nav-title"
            className="flex flex-col gap-2"
          >
            <p
              id="workspace-nav-title"
              className="sr-only md:not-sr-only md:px-3 md:text-xs md:font-medium md:text-muted-foreground"
            >
              工作空间
            </p>
            <a
              href={PROJECTS_PATH}
              aria-current="page"
              className="flex min-h-11 items-center gap-3 rounded-lg bg-sidebar-accent px-3 text-sm font-medium text-sidebar-accent-foreground hover:bg-sidebar-accent/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <FolderIcon aria-hidden="true" className="size-4" />
              项目
            </a>
          </nav>
        </aside>

        <ProjectPage />
      </div>
    </div>
  )
}

export default App
