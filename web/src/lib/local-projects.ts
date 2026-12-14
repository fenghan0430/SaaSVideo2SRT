export type LocalProject = {
  id: string
  name: string
  description: string
  updatedAt: number
}

export const PROJECT_STORAGE_PREFIX = "videoasr:project:"

function parseProject(value: string, id: string): LocalProject | null {
  try {
    const project = JSON.parse(value) as Partial<LocalProject> | null

    if (
      project?.id === id &&
      typeof project.name === "string" &&
      typeof project.description === "string" &&
      typeof project.updatedAt === "number" &&
      Number.isFinite(new Date(project.updatedAt).getTime())
    ) {
      return {
        id,
        name: project.name,
        description: project.description,
        updatedAt: project.updatedAt,
      }
    }
  } catch {
    // A malformed project record should not hide the other projects.
  }

  return null
}

export function readLocalProject(id: string): LocalProject | null {
  try {
    const value = window.localStorage.getItem(`${PROJECT_STORAGE_PREFIX}${id}`)
    return value === null ? null : parseProject(value, id)
  } catch {
    return null
  }
}

export function readLocalProjects(): LocalProject[] | null {
  try {
    const storage = window.localStorage
    const projects: LocalProject[] = []

    for (const key of Object.keys(storage)) {
      if (!key.startsWith(PROJECT_STORAGE_PREFIX)) continue

      const value = storage.getItem(key)
      if (value === null) continue

      const project = parseProject(
        value,
        key.slice(PROJECT_STORAGE_PREFIX.length)
      )
      if (project) projects.push(project)
    }

    return projects
  } catch {
    return null
  }
}

export function saveLocalProject(project: LocalProject) {
  window.localStorage.setItem(
    `${PROJECT_STORAGE_PREFIX}${project.id}`,
    JSON.stringify(project)
  )
}
