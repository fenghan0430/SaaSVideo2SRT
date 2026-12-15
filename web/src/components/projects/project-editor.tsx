import { Dialog } from "@base-ui/react/dialog"
import { Field } from "@base-ui/react/field"
import { type SubmitEvent, useState } from "react"

import { Button } from "@/components/ui/button"
import {
  errorMessage,
  type LocalProject,
  type ProjectDraft,
} from "@/lib/opfs-projects"

type ProjectEditorProps = {
  project?: LocalProject
  onSave: (project: ProjectDraft) => Promise<void>
  onDelete: (id: string, confirmation: string) => Promise<void>
}

const fieldClassName =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"

export function ProjectEditor({
  project,
  onSave,
  onDelete,
}: ProjectEditorProps) {
  const [saveError, setSaveError] = useState("")
  const [confirmation, setConfirmation] = useState<string | null>(null)
  const deleting = confirmation !== null
  const [pending, setPending] = useState(false)

  async function handleDelete(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !project || !confirmation || confirmation !== project.name)
      return
    setPending(true)
    setSaveError("")
    try {
      await onDelete(project.id, confirmation)
    } catch (error) {
      setSaveError(
        errorMessage(error, "删除失败，部分文件可能已删除，请刷新后检查。")
      )
    } finally {
      setPending(false)
    }
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (deleting || pending) return
    const formData = new FormData(event.currentTarget)
    const name = String(formData.get("name") ?? "").trim()
    const description = String(formData.get("description") ?? "").trim()

    setPending(true)
    setSaveError("")
    try {
      await onSave({ id: project?.id, name, description })
    } catch (error) {
      setSaveError(
        errorMessage(error, "无法保存项目，请检查浏览器的存储权限或可用空间。")
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <Dialog.Backdrop className="fixed inset-0 bg-black/40" />
      <Dialog.Viewport className="fixed inset-0 overflow-y-auto overscroll-contain">
        <div className="flex min-h-full items-center justify-center p-4">
          <Dialog.Popup className="flex w-full max-w-md flex-col gap-5 rounded-xl border bg-card p-5 text-card-foreground shadow-lg sm:p-6">
            <div className="flex flex-col gap-1">
              <Dialog.Title className="text-lg font-semibold">
                {deleting ? "删除项目" : project ? "编辑项目" : "新建项目"}
              </Dialog.Title>
              <Dialog.Description className="text-sm text-muted-foreground">
                {deleting
                  ? "项目及其中的所有文件将被永久删除。请输入已保存的项目全名以确认删除。"
                  : "填写项目名称和备注，项目信息保存在当前浏览器中。"}
              </Dialog.Description>
            </div>

            {deleting && project && (
              <form
                inert={pending}
                className="flex flex-col gap-4"
                onSubmit={handleDelete}
              >
                <Field.Root className="flex flex-col gap-1.5">
                  <Field.Label className="text-sm font-medium wrap-anywhere whitespace-pre-wrap">
                    项目全名：{project.name}
                  </Field.Label>
                  <Field.Control
                    autoFocus
                    autoComplete="off"
                    required
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                    className={fieldClassName}
                  />
                </Field.Root>
                {saveError && (
                  <p role="alert" className="text-sm text-destructive">
                    {saveError}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setSaveError("")
                      setConfirmation(null)
                    }}
                  >
                    取消删除
                  </Button>
                  <Button
                    type="submit"
                    variant="destructive"
                    disabled={!confirmation || confirmation !== project.name}
                  >
                    {pending ? "正在删除…" : "确认删除"}
                  </Button>
                </div>
              </form>
            )}
            <form
              inert={pending}
              hidden={deleting}
              className="flex flex-col gap-4"
              onSubmit={handleSubmit}
            >
              <Field.Root name="name" className="flex flex-col gap-1.5">
                <Field.Label className="text-sm font-medium">
                  项目名称
                </Field.Label>
                <Field.Control
                  required
                  pattern={String.raw`.*\S.*`}
                  title="请输入项目名称，不能全是空格"
                  defaultValue={project?.name}
                  className={fieldClassName}
                />
              </Field.Root>

              <Field.Root name="description" className="flex flex-col gap-1.5">
                <Field.Label className="text-sm font-medium">
                  项目备注
                  <span className="font-normal text-muted-foreground">
                    （选填）
                  </span>
                </Field.Label>
                <Field.Control
                  render={<textarea rows={4} />}
                  defaultValue={project?.description}
                  className={fieldClassName}
                />
              </Field.Root>

              {saveError && (
                <p role="alert" className="text-sm text-destructive">
                  {saveError}
                </p>
              )}

              <div className="flex flex-wrap justify-end gap-2">
                {project && (
                  <Button
                    type="button"
                    variant="destructive"
                    className="mr-auto"
                    onClick={() => {
                      setSaveError("")
                      setConfirmation("")
                    }}
                  >
                    删除项目
                  </Button>
                )}
                <Dialog.Close
                  render={<Button type="button" variant="outline" />}
                >
                  取消
                </Dialog.Close>
                <Button type="submit" disabled={pending}>
                  {pending ? "正在保存…" : project ? "保存修改" : "创建项目"}
                </Button>
              </div>
            </form>
          </Dialog.Popup>
        </div>
      </Dialog.Viewport>
    </>
  )
}
