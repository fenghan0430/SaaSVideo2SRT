import { Dialog } from "@base-ui/react/dialog"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FolderIcon,
  PencilIcon,
  PlusIcon,
} from "lucide-react"
import { type SubmitEvent, useRef, useState } from "react"
import { Link } from "react-router"

import { ProjectEditor } from "@/components/projects/project-editor"
import { useProjectData } from "./use-project-data"
import { Button } from "@/components/ui/button"
import {
  type LocalProject,
  deleteLocalProject,
  type ProjectDraft,
  readLocalProjects,
  saveLocalProject,
} from "@/lib/opfs-projects"

const PAGE_SIZE = 8
const VISIBLE_PAGE_COUNT = 5
const projectDateFormat = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
  timeStyle: "short",
  hour12: false,
})

export function ProjectPage() {
  const { data, error, refresh } = useProjectData(readLocalProjects)
  const projects = data?.projects
  const [page, setPage] = useState(1)
  const editorActions = useRef<Dialog.Root.Actions>(null)

  const total = projects?.length ?? 0
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const startIndex = (currentPage - 1) * PAGE_SIZE
  const visibleProjects = (projects ?? [])
    .toSorted((left, right) => right.updatedAt - left.updatedAt)
    .slice(startIndex, startIndex + PAGE_SIZE)

  async function handleDelete(id: string, confirmation: string) {
    await deleteLocalProject(id, confirmation)
    editorActions.current?.close()
  }

  async function handleSave(project: ProjectDraft) {
    await saveLocalProject(project)
    setPage(1)
    editorActions.current?.close()
  }

  return (
    <Dialog.Root<LocalProject>
      actionsRef={editorActions}
      disablePointerDismissal
    >
      {({ payload }) => (
        <main className="flex min-w-0 flex-col gap-6 px-4 py-6 sm:px-6 md:py-8 lg:px-10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                项目
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                项目仅保存在当前浏览器中，请保留原文件。
              </p>
            </div>
            <Dialog.Trigger disabled={!data} render={<Button size="lg" />}>
              <PlusIcon aria-hidden="true" data-icon="inline-start" />
              新建项目
            </Dialog.Trigger>
          </div>

          {data && data.invalid.length > 0 && (
            <p role="alert" className="text-sm wrap-anywhere text-destructive">
              以下目录的项目信息无法读取：{data.invalid.join("、")}
            </p>
          )}
          <section
            aria-label="项目列表"
            className="rounded-xl border bg-card text-card-foreground shadow-xs"
          >
            <table className="w-full table-fixed text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium sm:px-5">
                    项目
                  </th>
                  <th
                    scope="col"
                    className="hidden w-44 px-4 py-3 font-medium sm:table-cell"
                  >
                    最后更新时间
                  </th>
                  <th
                    scope="col"
                    className="w-16 px-4 py-3 text-right font-medium sm:w-20 sm:px-5"
                  >
                    操作
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleProjects.map((project) => (
                  <ProjectRow key={project.id} project={project} />
                ))}
              </tbody>
            </table>

            {visibleProjects.length === 0 && (
              <div className="flex flex-col items-center gap-2 border-t px-4 py-16 text-center text-sm">
                <span className="mb-1 grid size-12 place-items-center rounded-xl bg-accent text-accent-foreground">
                  <FolderIcon aria-hidden="true" className="size-6" />
                </span>
                <p className="font-semibold">
                  {error ?? (data ? "还没有项目" : "正在读取项目…")}
                </p>
                <p className="text-muted-foreground">
                  {error ? (
                    <Button variant="outline" onClick={refresh}>
                      重试
                    </Button>
                  ) : (
                    data && "点击「新建项目」创建第一个项目。"
                  )}
                </p>
              </div>
            )}

            <ProjectPagination
              total={total}
              page={currentPage}
              pageCount={pageCount}
              onPageChange={setPage}
            />
          </section>

          <Dialog.Portal>
            <ProjectEditor
              key={payload?.id ?? "new"}
              project={payload}
              onSave={handleSave}
              onDelete={handleDelete}
            />
          </Dialog.Portal>
        </main>
      )}
    </Dialog.Root>
  )
}

function ProjectRow({ project }: { project: LocalProject }) {
  const date = new Date(project.updatedAt)
  const dateLabel = projectDateFormat.format(date)

  return (
    <tr className="border-t">
      <th scope="row" className="px-4 py-3 text-left font-normal sm:px-5">
        <Link
          to={`/projects/${encodeURIComponent(project.id)}/workspace`}
          aria-label={`打开项目工作台：${project.name}`}
          className="group flex items-start gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground">
            <FolderIcon aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="font-medium wrap-anywhere underline-offset-4 group-hover:underline">
              {project.name}
            </p>
            <p className="mt-1 line-clamp-2 text-xs wrap-anywhere whitespace-pre-line text-muted-foreground">
              {project.description || "无备注"}
            </p>
            <time
              dateTime={date.toISOString()}
              className="mt-1 block text-xs text-muted-foreground sm:hidden"
            >
              <span className="sr-only">最后更新时间：</span>
              {dateLabel}
            </time>
          </div>
        </Link>
      </th>
      <td className="hidden px-4 py-3 whitespace-nowrap text-muted-foreground tabular-nums sm:table-cell">
        <time dateTime={date.toISOString()}>{dateLabel}</time>
      </td>
      <td className="px-4 py-3 text-right sm:px-5">
        <Dialog.Trigger
          payload={project}
          render={<Button variant="ghost" size="icon" />}
          aria-label={`编辑项目：${project.name}`}
          title="编辑项目"
        >
          <PencilIcon aria-hidden="true" />
        </Dialog.Trigger>
      </td>
    </tr>
  )
}

type ProjectPaginationProps = {
  total: number
  page: number
  pageCount: number
  onPageChange: (page: number) => void
}

function ProjectPagination({
  total,
  page,
  pageCount,
  onPageChange,
}: ProjectPaginationProps) {
  const firstPage = Math.max(
    1,
    Math.min(page - 2, pageCount - VISIBLE_PAGE_COUNT + 1)
  )
  const pageNumbers = Array.from(
    { length: Math.min(VISIBLE_PAGE_COUNT, pageCount) },
    (_, index) => firstPage + index
  )

  function jumpToPage(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const nextPage = Number(new FormData(form).get("page"))

    if (Number.isInteger(nextPage) && nextPage >= 1 && nextPage <= pageCount) {
      onPageChange(nextPage)
      form.reset()
    }
  }

  return (
    <footer className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm sm:px-5">
      <p
        aria-live="polite"
        className="text-xs text-muted-foreground tabular-nums"
      >
        共 {total} 个项目 · 第 {page} / {pageCount} 页
      </p>

      <nav
        aria-label="项目分页"
        className="flex flex-wrap items-center gap-x-4 gap-y-2"
      >
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="上一页"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            <ChevronLeftIcon aria-hidden="true" />
          </Button>

          {pageNumbers.map((pageNumber) => (
            <Button
              key={pageNumber}
              type="button"
              variant={pageNumber === page ? "default" : "ghost"}
              size="icon"
              aria-label={`第 ${pageNumber} 页`}
              aria-current={pageNumber === page ? "page" : undefined}
              onClick={() => onPageChange(pageNumber)}
            >
              {pageNumber}
            </Button>
          ))}

          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="下一页"
            disabled={page >= pageCount}
            onClick={() => onPageChange(page + 1)}
          >
            <ChevronRightIcon aria-hidden="true" />
          </Button>
        </div>

        <form className="flex items-center gap-2" onSubmit={jumpToPage}>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            跳至
            <input
              type="number"
              name="page"
              min={1}
              max={pageCount}
              inputMode="numeric"
              placeholder={String(page)}
              required
              disabled={pageCount <= 1}
              className="h-8 w-14 rounded-lg border border-input bg-background px-2 text-center text-sm text-foreground tabular-nums focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:opacity-50"
            />
            页
          </label>
          <Button type="submit" variant="outline" disabled={pageCount <= 1}>
            跳转
          </Button>
        </form>
      </nav>
    </footer>
  )
}
