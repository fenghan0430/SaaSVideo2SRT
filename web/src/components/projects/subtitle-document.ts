import {
  bounds,
  History,
  ms,
  replace,
  shifted,
  validate,
} from "@/lib/subtitle-edit"
import {
  clock,
  serialize,
  timestamp,
  type Cue,
  type readSubtitles,
} from "@/lib/subtitles"
import { saveSubtitleFile } from "@/lib/opfs-files"
import { errorMessage, notifyProjects } from "@/lib/opfs-projects"

type Draft = {
  cue: Cue
  start: string
  end: string
  text: string
}

// One instance per open SRT. Saving never replaces the document or its undo stack.
export class SubtitleDocument {
  readonly projectId: string
  source: File
  cues: Cue[]
  readonly skipped: number
  readonly readonly: boolean
  history = new History()
  selected: number[] = []
  draft?: Draft
  cutting = false
  issue = ""
  failure = ""
  private saved: Cue[]
  saving = false
  dirty = false
  private nextId: number
  private version = 0
  private subscribers = new Set<() => void>()
  private timer?: number
  private firstDirty = 0
  constructor(
    id: string,
    file: File,
    parsed: Awaited<ReturnType<typeof readSubtitles>>
  ) {
    this.projectId = id
    this.source = file
    this.cues = parsed.cues
    this.saved = parsed.cues
    this.nextId = this.cues.length + 1
    this.skipped = parsed.skipped
    this.readonly = parsed.readonly
  }
  subscribe = (fn: () => void) => {
    this.subscribers.add(fn)
    return () => {
      this.subscribers.delete(fn)
    }
  }
  snapshot = () => this.version
  update() {
    this.version++
    this.subscribers.forEach((fn) => fn())
  }
  warn(text: string) {
    this.issue = text
    this.update()
    return false
  }
  select(ids: number[]) {
    this.selected = ids
    this.issue = ""
    this.update()
  }
  toggleCut() {
    this.cutting = !this.cutting
    this.issue = ""
    this.update()
  }
  input(field: "text" | "start" | "end", value: string) {
    if (!this.draft) return
    this.draft[field] = value
    this.issue = ""
    this.update()
  }
  get preview() {
    const d = this.draft
    if (!d) return
    const next = {
      ...d.cue,
      start: timestamp(d.start),
      end: timestamp(d.end),
      text: d.text.trim(),
    }
    if (!validate(this.cues, d.cue, next)) return next
  }
  split(cue: Cue, cut: number) {
    if (!this.cutting || this.readonly || this.draft) return
    if (ms(cut) - ms(cue.start) < 100 || ms(cue.end) - ms(cut) < 100)
      return this.warn("切割点两侧至少各留 100 毫秒。")
    const left = { ...cue, end: cut }
    const right = { ...cue, id: this.nextId, start: cut }
    if (this.commit("切割字幕", [cue], [left, right], [left.id, right.id]))
      this.nextId++
  }
  edit(cue: Cue) {
    if (this.readonly || !this.apply() || !this.cues.includes(cue)) return
    this.draft = {
      cue,
      start: clock(cue.start),
      end: clock(cue.end),
      text: cue.text,
    }
    this.select([cue.id])
  }
  cancel() {
    if (this.draft && !this.draft.cue.text) this.selected = []
    this.draft = undefined
    this.issue = ""
    this.update()
  }
  apply() {
    const d = this.draft
    if (!d) return true
    const c = d.cue
    const next = {
      ...c,
      start: timestamp(d.start.trim()),
      end: timestamp(d.end.trim()),
      text: d.text.trim(),
    }
    const problem = validate(this.cues, c, next)
    if (problem) return this.warn(problem)
    if (!c.text) return this.commit("新增字幕", [], [next], [next.id])
    if (next.start === c.start && next.end === c.end && next.text === c.text) {
      this.cancel()
      return true
    }
    return this.commit("编辑字幕", [c], [next], [c.id])
  }
  commit(label: string, before: Cue[], after: Cue[], result: number[]) {
    if (this.readonly) return false
    const current = new Set(this.cues)
    if (before.some((c) => !current.has(c)))
      return this.warn("字幕已变更，请重新选择。")
    if (
      !this.history.push(
        label,
        before,
        after,
        this.draft && !this.draft.cue.text ? [] : this.selected,
        result
      )
    )
      return this.warn("本次操作超过 16 MiB，请分批编辑。")
    this.draft = undefined
    this.change(before, after, result)
    return true
  }
  private change(before: Cue[], after: Cue[], selection: number[]) {
    this.cues = replace(this.cues, before, after)
    this.dirty = true
    this.select(selection)
    clearTimeout(this.timer)
    if (!this.cues.length) return
    this.firstDirty ||= Date.now()
    this.timer = window.setTimeout(
      () => void this.save(),
      Math.min(800, Math.max(0, this.firstDirty + 5000 - Date.now()))
    )
  }
  travel(redo = false) {
    if (this.draft) return
    const step = redo ? this.history.redo : this.history.undo
    if (!step) return
    this.history.cursor += redo ? 1 : -1
    if (redo) this.change(step.before, step.after, step.result)
    else this.change(step.after, step.before, step.selected)
  }
  remove() {
    if (this.draft || this.readonly || !this.selected.length) return
    const ids = new Set(this.selected)
    const before = this.cues.filter((c) => ids.has(c.id))
    if (
      before.length === this.cues.length &&
      !window.confirm("删除全部字幕？空稿不会覆盖文件，可撤销或新增字幕。")
    )
      return
    this.commit(`删除 ${before.length} 条`, before, [], [])
  }
  addAtPlayer(player: HTMLAudioElement | null) {
    player?.pause()
    const position = player?.duration
      ? player.currentTime
      : this.cues.reduce((end, c) => Math.max(end, c.end), 0)
    this.add(position)
  }
  add(position: number, until = position + 2) {
    if (this.draft || this.readonly) return
    const start = ms(position) / 1000
    if (this.cues.some((c) => c.start <= start && start < c.end))
      return this.warn("此处已有字幕，请选择 S1 空白位置。")
    const end = Math.min(
      ms(until) / 1000,
      this.cues.find((c) => c.start > start)?.start ?? Infinity
    )
    if (ms(end) - ms(start) < 100)
      return this.warn("可用时间不足 100 毫秒，请选择更长的空白区间。")
    this.cutting = false
    const cue = {
      id: this.nextId++,
      start,
      end,
      text: "",
    }
    this.draft = { cue, start: clock(start), end: clock(cue.end), text: "" }
    this.select([cue.id])
  }
  nudge(delta: number) {
    if (this.draft || !this.selected.length) return
    const ids = new Set(this.selected),
      { low, high } = bounds(this.cues, ids, "move")
    const shift = Math.min(high, Math.max(low, delta))
    if (!shift) {
      this.warn("已到相邻字幕或零点。")
      return
    }
    const before = this.cues.filter((c) => ids.has(c.id))
    this.commit(
      `移动 ${before.length} 条`,
      before,
      before.map((c) => shifted(c, "move", shift)),
      this.selected
    )
  }
  async save() {
    if (this.saving || !this.dirty || this.readonly || !this.cues.length) return
    this.saving = true
    this.failure = ""
    this.update()
    try {
      while (this.dirty && this.cues.length) {
        clearTimeout(this.timer)
        this.firstDirty = 0
        const cues = this.cues
        this.source = await saveSubtitleFile(this.projectId, this.source, cues)
        this.saved = cues
        this.dirty = this.cues !== cues
        notifyProjects()
      }
    } catch (e) {
      this.failure = errorMessage(e, "字幕保存失败，请重试或下载副本。")
    } finally {
      this.saving = false
      this.update()
    }
  }
  discard() {
    if (
      this.saving ||
      !window.confirm(
        "将丢弃本页未保存的字幕和撤销记录。建议先下载副本，确定继续？"
      )
    )
      return
    clearTimeout(this.timer)
    this.draft = undefined
    this.cues = this.saved
    this.dirty = false
    this.failure = ""
    this.history = new History()
    this.select([])
    notifyProjects()
  }
  download() {
    const link = document.createElement("a")
    link.href = URL.createObjectURL(
      new Blob([serialize(this.cues)], {
        type: "application/x-subrip;charset=utf-8",
      })
    )
    link.download = this.source.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10000)
  }
}
