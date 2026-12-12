import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import App from "./App.tsx"
import { ThemeProvider } from "@/components/theme-provider.tsx"
import { PROJECTS_PATH, projectWorkspacePath } from "@/lib/project-routes"

const { pathname, search, hash } = window.location

if (pathname === import.meta.env.BASE_URL) {
  const legacyProjectId = new URLSearchParams(search).get("project")
  const destination = legacyProjectId
    ? projectWorkspacePath(legacyProjectId)
    : `${PROJECTS_PATH}${search}`

  window.location.replace(`${destination}${hash}`)
} else {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ThemeProvider defaultTheme="light">
        <App />
      </ThemeProvider>
    </StrictMode>
  )
}
