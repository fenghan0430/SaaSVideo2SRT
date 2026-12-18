import { memo, useEffect, useRef, useState } from "react"
import { bucketWidths, swapIfNeeded } from "@/lib/waveform-peaks"
import type { WaveformStatus } from "@/lib/opfs-waveforms"

type Props = {
  waveform?: WaveformStatus
  scale: number
  left: number
  width: number
  onReadError: () => void
}
type WindowData = { file: File; start: number; end: number; peaks: Int16Array }

async function readWindow(file: File, start: number, end: number) {
  const margin = Math.ceil((end - start) / 2)
  start = Math.max(0, start - margin)
  end = Math.min(file.size / 4, end + margin)
  const data = await file.slice(start * 4, end * 4).arrayBuffer()
  if (data.byteLength !== (end - start) * 4) throw new Error("波形数据不完整")
  const peaks = new Int16Array(data)
  swapIfNeeded(peaks)
  return { file, start, end, peaks }
}

function draw(
  canvas: HTMLCanvasElement,
  data: WindowData,
  left: number,
  pixelsPerBucket: number
) {
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  const { clientWidth: width, clientHeight: height } = canvas
  const ratio = window.devicePixelRatio || 1
  canvas.width = Math.round(width * ratio)
  canvas.height = Math.round(height * ratio)
  ctx.scale(ratio, ratio)
  ctx.fillStyle = getComputedStyle(canvas).color
  const center = height / 2
  const amplitude = (center - 1) / 32768
  ctx.globalAlpha = 0.35
  ctx.fillRect(0, center, width, 1)
  ctx.globalAlpha = 1
  for (let x = 0; x < width; x++) {
    const start = Math.max(data.start, Math.floor((left + x) / pixelsPerBucket))
    const end = Math.min(data.end, Math.ceil((left + x + 1) / pixelsPerBucket))
    if (start >= end) continue
    let min = 32767
    let max = -32768
    for (let i = start; i < end; i++) {
      const offset = (i - data.start) * 2
      min = Math.min(min, data.peaks[offset])
      max = Math.max(max, data.peaks[offset + 1])
    }
    const top = Math.floor(center - max * amplitude)
    const bottom = Math.ceil(center - min * amplitude)
    ctx.fillRect(x, top, 1, Math.max(1, bottom - top))
  }
}

export const WaveformCanvas = memo(function WaveformCanvas({
  waveform,
  scale,
  left,
  width,
  onReadError,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const cache = useRef<WindowData | null>(null)
  const [height, setHeight] = useState(0)
  const levels = waveform?.state === "ready" ? waveform.levels : undefined
  useEffect(() => {
    const node = canvas.current
    if (!node) return
    const observer = new ResizeObserver(() => setHeight(node.clientHeight))
    observer.observe(node)
    return () => observer.disconnect()
  }, [levels])

  useEffect(() => {
    const node = canvas.current
    if (!node || !levels || !width || !height) return
    let stale = false
    const index = Math.max(
      0,
      bucketWidths.findLastIndex((ms) => ms * scale <= 1000)
    )
    const pixelsPerBucket = (bucketWidths[index] * scale) / 1000
    const file = levels[index]
    const start = Math.min(file.size / 4, Math.floor(left / pixelsPerBucket))
    const end = Math.min(
      file.size / 4,
      Math.ceil((left + width) / pixelsPerBucket)
    )
    const frame = requestAnimationFrame(async () => {
      try {
        let data = cache.current
        if (
          !data ||
          data.file !== file ||
          data.start > start ||
          data.end < end
        ) {
          data = await readWindow(file, start, end)
          if (stale) return
          cache.current = data
        }
        draw(node, data, left, pixelsPerBucket)
      } catch {
        if (!stale) onReadError()
      }
    })
    return () => {
      stale = true
      cancelAnimationFrame(frame)
    }
  }, [levels, scale, left, width, height, onReadError])

  return (
    <div
      className="pointer-events-none sticky left-0 grid min-h-0 flex-1 place-items-center overflow-hidden text-xs text-workspace-text"
      style={{ width, maxWidth: "100%" }}
      aria-hidden="true"
    >
      {levels ? (
        <canvas
          ref={canvas}
          className="absolute inset-0 size-full text-workspace-accent"
        />
      ) : !waveform ? (
        "等待生成波形…"
      ) : waveform.state === "generating" ? (
        `正在生成波形${waveform.percent === undefined ? "…" : ` ${waveform.percent}%`}`
      ) : (
        "波形暂不可用"
      )}
    </div>
  )
})
