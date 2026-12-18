import type { Cue } from "./subtitles"

export const ms = (seconds: number) => Math.round(seconds * 1000)
export type Action = "start" | "end" | "move"
export const minimum = (cue: Cue) => Math.min(100, ms(cue.end) - ms(cue.start))

// A run of selected cues can only travel as far as its closest unselected neighbour.
export function bounds(cues: Cue[], ids: Set<number>, action: Action) {
  let low = -Infinity,
    high = Infinity,
    previous = 0
  for (const c of cues) {
    if (!ids.has(c.id)) {
      previous = Math.max(previous, ms(c.end))
      continue
    }
    if (action !== "end")
      low = Math.max(low, Math.min(0, previous - ms(c.start)))
    if (action === "start")
      high = Math.min(high, ms(c.end) - ms(c.start) - minimum(c))
    if (action === "end")
      low = Math.max(low, ms(c.start) - ms(c.end) + minimum(c))
  }
  let next = Infinity
  for (let i = cues.length - 1; i >= 0; i--) {
    const c = cues[i]
    if (!ids.has(c.id)) next = ms(c.start)
    else if (action !== "start")
      high = Math.min(high, Math.max(0, next - ms(c.end)))
  }
  return { low, high }
}

export function shifted(c: Cue, action: Action, delta: number): Cue {
  return {
    ...c,
    start: action === "end" ? c.start : (ms(c.start) + delta) / 1000,
    end: action === "start" ? c.end : (ms(c.end) + delta) / 1000,
  }
}

export function validate(cues: Cue[], old: Cue, next: Cue) {
  if (!next.text.trim() || /\n[ \t]*\n|\0|\uFFFD/.test(next.text))
    return "请输入有效正文，行间不能留空行。"
  if (
    !Number.isFinite(next.start + next.end) ||
    next.start < 0 ||
    ms(next.end) - ms(next.start) < minimum(old)
  )
    return `请检查时间码，时长至少 ${minimum(old)} 毫秒。`
  if (!old.text) {
    return cues.some((c) => next.start < c.end && next.end > c.start)
      ? "新增字幕不能覆盖已有字幕。"
      : ""
  }
  const ids = new Set([old.id])
  if (
    ms(next.start) - ms(old.start) < bounds(cues, ids, "start").low ||
    ms(next.end) - ms(old.end) > bounds(cues, ids, "end").high
  )
    return "时间越过相邻字幕，请先为它留出空隙。"
  return ""
}

type Step = {
  label: string
  before: Cue[]
  after: Cue[]
  selected: number[]
  result: number[]
  bytes: number
}
export class History {
  steps: Step[] = []
  cursor = 0
  bytes = 0
  get undo() {
    return this.steps[this.cursor - 1]
  }
  get redo() {
    return this.steps[this.cursor]
  }
  push(
    label: string,
    before: Cue[],
    after: Cue[],
    selected: number[],
    result: number[]
  ) {
    const data = { label, before, after, selected, result }
    const bytes = new TextEncoder().encode(JSON.stringify(data)).length
    const limit = 16 * 1024 * 1024
    if (bytes > limit) return false
    for (const step of this.steps.splice(this.cursor)) this.bytes -= step.bytes
    this.steps.push({ ...data, bytes })
    this.bytes += bytes
    while (this.steps.length > 100 || this.bytes > limit)
      this.bytes -= this.steps.shift()!.bytes
    this.cursor = this.steps.length
    return true
  }
}

export function replace(cues: Cue[], before: Cue[], after: Cue[]) {
  const removed = new Set(before)
  return [...cues.filter((c) => !removed.has(c)), ...after].sort(
    (a, b) => a.start - b.start || a.id - b.id
  )
}
