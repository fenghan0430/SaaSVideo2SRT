export const audioDragType = "application/x-videoasr-audio"

export function timecode(seconds: number, precise = true) {
  const ms = Math.round(seconds * 1000)
  const hours = Math.floor(ms / 3600000)
  const minutes = Math.floor(ms / 60000) % 60
  const parts = [minutes, Math.floor(ms / 1000) % 60]
  if (hours || precise) parts.unshift(hours)
  const clock = parts.map((value) => String(value).padStart(2, "0")).join(":")
  return precise ? `${clock}.${String(ms % 1000).padStart(3, "0")}` : clock
}

export function ruler(
  scale: number,
  left: number,
  width: number,
  duration: number
) {
  const steps = [
    0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30,
    60, 120, 300, 600, 900, 1800, 3600, 7200, 14400,
  ]
  const step =
    steps.find((value) => value * scale >= (value < 1 ? 110 : 80)) ??
    Math.ceil(100 / scale)
  const ticks = []
  const start = Math.floor(left / (step * scale))
  const end = Math.min(duration, (left + width) / scale)
  for (let i = start; i * step <= end; i++) {
    ticks.push({ x: i * step * scale, label: timecode(i * step, step < 1) })
  }
  return { ticks, interval: (step * scale) / 5 }
}
