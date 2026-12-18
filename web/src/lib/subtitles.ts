import { ProjectError } from "./opfs-projects"

export const subtitleDragType = "application/x-videoasr-subtitle"
export type Cue = { id: number; start: number; end: number; text: string }

export function timestamp(value: string) {
  const parts = /^(\d+):([0-5]\d):([0-5]\d)(?:[,.](\d{1,3}))?$/.exec(value)
  if (!parts) return NaN
  const seconds =
    Number(parts[1]) * 3600 +
    Number(parts[2]) * 60 +
    Number(parts[3]) +
    Number(parts[4]?.padEnd(3, "0") ?? 0) / 1000
  const ms = Math.round(seconds * 1000)
  return Number.isSafeInteger(ms) ? ms / 1000 : NaN
}

function decode(bytes: Uint8Array) {
  if (bytes[0] === 255 && bytes[1] === 254)
    return new TextDecoder("utf-16le").decode(bytes)
  if (bytes[0] === 254 && bytes[1] === 255)
    return new TextDecoder("utf-16be").decode(bytes)
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder("gb18030").decode(bytes)
  }
}

export async function readSubtitles(file: File) {
  const text = decode(new Uint8Array(await file.arrayBuffer()))
    .replace(/\r\n?/g, "\n")
    .trim()
  const cues: Cue[] = []
  let skipped = 0
  let unsafe = text.includes("\uFFFD") || text.includes("\0")
  for (const block of text.split(/\n(?:[ \t]*\n)+/)) {
    const lines = block.trim().split("\n")
    const index = /^\d+$/.test(lines[0].trim()) ? 1 : 0
    const timing = /^(\S+)\s*-->\s*(\S+)/.exec(lines[index]?.trim() ?? "")
    const start = timing ? timestamp(timing[1]) : NaN
    const end = timing ? timestamp(timing[2]) : NaN
    const content = lines
      .slice(index + 1)
      .join("\n")
      .trim()
    if (!content || !Number.isFinite(end) || !(start < end)) {
      skipped++
      continue
    }
    if (timing?.[0] !== lines[index].trim()) unsafe = true
    cues.push({ id: cues.length + 1, start, end, text: content })
  }
  if (!cues.length)
    throw new ProjectError(
      `「${file.name}」中没有有效的 SRT 字幕，请检查时间码和文件内容。`
    )
  cues.sort((a, b) => a.start - b.start)
  return { cues, skipped, readonly: unsafe || skipped > 0 }
}

export function clock(seconds: number) {
  const ms = Math.round(seconds * 1000)
  return (
    [
      Math.floor(ms / 3600000),
      Math.floor(ms / 60000) % 60,
      Math.floor(ms / 1000) % 60,
    ]
      .map((n) => String(n).padStart(2, "0"))
      .join(":") +
    "." +
    String(ms % 1000).padStart(3, "0")
  )
}

export function serialize(cues: Cue[]) {
  const stamp = (seconds: number) => clock(seconds).replace(".", ",")
  return cues
    .map(
      (cue, i) =>
        `${i + 1}\r\n${stamp(cue.start)} --> ${stamp(cue.end)}\r\n${cue.text.replace(/\r?\n/g, "\r\n")}\r\n`
    )
    .join("\r\n")
}
