// Only native file handles, keyed by project and binding IDs. All metadata lives in project.json.
export type LocalHandle = FileSystemFileHandle & {
  queryPermission(options: { mode: "read" }): Promise<PermissionState>
  requestPermission(options: { mode: "read" }): Promise<PermissionState>
}
export type LocalFile = { file: File; handle?: LocalHandle }
const store = "handles"
function transaction<T>(
  mode: IDBTransactionMode,
  action: (table: IDBObjectStore) => IDBRequest<T>
) {
  return new Promise<T>((resolve, reject) => {
    const request = indexedDB.open("videoasr-local-video", 1)
    request.onupgradeneeded = () => request.result.createObjectStore(store)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      try {
        const tx = db.transaction(store, mode)
        tx.onabort = () => reject(tx.error)
        const op = action(tx.objectStore(store))
        tx.oncomplete = () => resolve(op.result)
      } catch (e) {
        reject(e)
      } finally {
        db.close()
      }
    }
  })
}
export const getHandle = (
  project: string,
  id: string
): Promise<LocalHandle | undefined> =>
  transaction("readonly", (table) => table.get([project, id]))
export const storeHandle = (project: string, id: string, handle: LocalHandle) =>
  transaction("readwrite", (table) => table.put(handle, [project, id]))
export const forgetHandle = (project: string, id?: string) =>
  transaction("readwrite", (table) =>
    table.delete(
      id ? [project, id] : IDBKeyRange.bound([project], [project, []])
    )
  ).catch(() => {})

type Picker = (options: {
  multiple: boolean
  types: { description: string; accept: Record<string, string[]> }[]
}) => Promise<LocalHandle[]>
export async function pickFiles(multiple: boolean, fallback: () => void) {
  const pick = (window as Window & { showOpenFilePicker?: Picker })
    .showOpenFilePicker
  if (!pick) {
    fallback()
    return []
  }
  try {
    const accept: Record<string, string[]> = {
      "video/*": [
        ".mp4",
        ".mov",
        ".mkv",
        ".webm",
        ".m4v",
        ".avi",
        ".ts",
        ".m2ts",
        ".mpg",
        ".mpeg",
        ".flv",
      ],
    }
    if (multiple) {
      accept["audio/*"] = [
        ".mp3",
        ".wav",
        ".m4a",
        ".aac",
        ".flac",
        ".ogg",
        ".opus",
      ]
      accept["text/plain"] = [".srt"]
    }
    const handles = await pick.call(window, {
      multiple,
      types: [{ description: multiple ? "视频、音频和字幕" : "视频", accept }],
    })
    return await Promise.all(
      handles.map(async (handle) => ({ file: await handle.getFile(), handle }))
    )
  } catch (e) {
    if (!(e instanceof DOMException && e.name === "AbortError")) fallback()
    return []
  }
}

// Capture both APIs synchronously: the drag data store closes as soon as drop returns.
export function droppedFiles(data: DataTransfer): Promise<LocalFile[]> {
  const items = Array.from(data.items).filter((i) => i.kind === "file")
  return Promise.all(
    Array.from(data.files, async (file, i) => {
      const item = items[i] as DataTransferItem & {
        getAsFileSystemHandle?: () => Promise<LocalHandle | null>
      }
      try {
        const handle = await item?.getAsFileSystemHandle?.()
        if (handle?.kind === "file" && handle.name === file.name)
          return { file, handle }
      } catch {
        /* Older browsers still provide a session File. */
      }
      return { file }
    })
  )
}
