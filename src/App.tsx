import { FolderIcon } from "lucide-react"
import {
  createBrowserRouter,
  Link,
  Navigate,
  Outlet,
  useLocation,
} from "react-router"
import { RouterProvider } from "react-router/dom"

import { ProjectPage } from "@/components/projects/project-page"
import { ProjectWorkspace } from "@/components/projects/project-workspace"
import { VideoAsrLogo } from "@/components/video-asr-logo"

const basename = import.meta.env.BASE_URL.replace(/\/+$/, "") || undefined

const router = createBrowserRouter(
  [
    { path: "/", element: <RootRedirect /> },
    {
      path: "/projects",
      element: <ProjectsLayout />,
      children: [{ index: true, element: <ProjectPage /> }],
    },
    { path: "/projects/:projectId/workspace", element: <ProjectWorkspace /> },
    { path: "*", element: <NotFoundPage /> },
  ],
  { basename }
)

export function App() {
  return <RouterProvider router={router} />
}

/**
 * 根路径没有内容：带旧版 ?project=ID 参数时跳到对应工作台，
 * 否则跳到项目列表并保留查询参数和锚点。
 */
function RootRedirect() {
  const { search, hash } = useLocation()
  const legacyProjectId = new URLSearchParams(search).get("project")
  const destination = legacyProjectId
    ? `/projects/${encodeURIComponent(legacyProjectId)}/workspace`
    : `/projects${search}`

  return <Navigate to={`${destination}${hash}`} replace />
}

function ProjectsLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b bg-card text-card-foreground">
        <nav
          aria-label="顶部导航"
          className="flex min-h-16 items-center gap-4 px-4 py-2 sm:px-6"
        >
          <Link
            to="/projects"
            className="inline-flex shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <VideoAsrLogo variant="solid" />
          </Link>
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
            <Link
              to="/projects"
              aria-current="page"
              className="flex min-h-11 items-center gap-3 rounded-lg bg-sidebar-accent px-3 text-sm font-medium text-sidebar-accent-foreground hover:bg-sidebar-accent/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <FolderIcon aria-hidden="true" className="size-4" />
              项目
            </Link>
          </nav>
        </aside>

        <Outlet />
      </div>
    </div>
  )
}

function NotFoundPage() {
  return (
    <main className="grid min-h-dvh place-content-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">页面不存在</h1>
      <Link to="/projects" className="text-sm underline underline-offset-4">
        返回项目列表
      </Link>
    </main>
  )
}

export default App
