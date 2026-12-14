import { Dialog } from "@base-ui/react/dialog"
import { Field } from "@base-ui/react/field"
import { type SubmitEvent, useState } from "react"

import { Button } from "@/components/ui/button"
import { type LocalProject } from "@/lib/local-projects"

type ProjectEditorProps = {
  project?: LocalProject
  onSave: (project: LocalProject) => void
}

const fieldClassName =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"

export function ProjectEditor({ project, onSave }: ProjectEditorProps) {
  const [saveError, setSaveError] = useState("")

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const name = String(formData.get("name") ?? "").trim()
    const description = String(formData.get("description") ?? "").trim()

    try {
      onSave({
        id: project?.id ?? crypto.getRandomValues(new Uint32Array(4)).join("-"),
        name,
        description,
        updatedAt: Date.now(),
      })
    } catch {
      setSaveError("无法保存项目，请检查浏览器的存储权限或可用空间。")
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
                {project ? "编辑项目" : "新建项目"}
              </Dialog.Title>
              <Dialog.Description className="text-sm text-muted-foreground">
                填写项目名称和备注，项目信息保存在当前浏览器中。
              </Dialog.Description>
            </div>

            <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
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

              <div className="flex justify-end gap-2">
                <Dialog.Close render={<Button type="button" variant="outline" />}>
                  取消
                </Dialog.Close>
                <Button type="submit">
                  {project ? "保存修改" : "创建项目"}
                </Button>
              </div>
            </form>
          </Dialog.Popup>
        </div>
      </Dialog.Viewport>
    </>
  )
}
