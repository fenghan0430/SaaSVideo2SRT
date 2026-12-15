import { useEffect, useState } from "react"
import { errorMessage, watchProjects } from "@/lib/opfs-projects"

export function useProjectData<T>(load: () => Promise<T>) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ data?: T; error?: string }>({})

  useEffect(() => {
    let generation = 0
    async function refresh() {
      const current = ++generation
      try {
        const data = await load()
        if (current === generation) setResult({ data })
      } catch (error) {
        if (current === generation)
          setResult({
            error: errorMessage(error, "无法读取项目，请检查浏览器存储权限。"),
          })
      }
    }
    const unsubscribe = watchProjects(refresh)
    void refresh()
    return () => {
      generation++
      unsubscribe()
    }
  }, [load, revision])

  return { ...result, refresh: () => setRevision((value) => value + 1) }
}
