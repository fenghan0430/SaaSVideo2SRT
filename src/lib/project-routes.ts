export const PROJECTS_PATH = `${import.meta.env.BASE_URL}projects`

const WORKSPACE_SEGMENT = "workspace"

export function projectWorkspacePath(projectId: string) {
  return `${PROJECTS_PATH}/${encodeURIComponent(projectId)}/${WORKSPACE_SEGMENT}`
}

export function getWorkspaceProjectId(pathname: string) {
  const prefix = `${PROJECTS_PATH}/`
  if (!pathname.startsWith(prefix)) return null

  const [projectId, page, extra] = pathname.slice(prefix.length).split("/")
  if (!projectId || page !== WORKSPACE_SEGMENT || extra !== undefined) return null

  try {
    return decodeURIComponent(projectId)
  } catch {
    return null
  }
}
