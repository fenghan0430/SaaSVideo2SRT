import { useEffect, useRef, useState } from "react"

type Props = {
  audio: HTMLAudioElement
  file: File
  offsetMs: number
  boundary?: number
  failed?: () => void
  loaded: (node: HTMLVideoElement) => void
}

// Audio is the master clock. Never use the timeline's intermediate drag positions.
export function LocalVideo({
  audio,
  file,
  offsetMs,
  boundary,
  failed,
  loaded,
}: Props) {
  const ref = useRef<HTMLVideoElement>(null)
  const [message, setMessage] = useState("正在打开本机视频…")
  useEffect(() => {
    const node = ref.current!
    const url = URL.createObjectURL(file)
    node.defaultMuted = true
    node.muted = true
    node.volume = 0
    node.src = url
    return () => {
      node.pause()
      node.removeAttribute("src")
      node.load()
      URL.revokeObjectURL(url)
    }
  }, [file])

  useEffect(() => {
    const node = ref.current!
    let active = true,
      starting = false,
      lastSeek = -Infinity
    let running = !audio.paused && !audio.ended && audio.readyState >= 3
    function sync(force = false) {
      if (!Number.isFinite(node.duration) || audio.seeking) return
      const t = (boundary ?? audio.currentTime) + offsetMs / 1000
      if (t < 0 || t >= node.duration) {
        node.pause()
        setMessage("此处没有对应画面")
        return
      }
      const drift = t - node.currentTime
      if (
        force ||
        (!node.seeking &&
          Math.abs(drift) > 0.15 &&
          performance.now() - lastSeek > 450)
      ) {
        if (Math.abs(drift) > 0.001) {
          node.currentTime = t
          lastSeek = performance.now()
        }
      }
      setMessage("")
      if (!running || boundary !== undefined || audio.paused) {
        node.pause()
        return
      }
      const rate =
        audio.playbackRate *
        (Math.abs(drift) > 0.04 ? (drift > 0 ? 1.03 : 0.97) : 1)
      if (node.playbackRate !== rate) node.playbackRate = rate
      if (node.paused && !starting) {
        starting = true
        node
          .play()
          .catch((e) => {
            if (active && e.name !== "AbortError") {
              running = false
              setMessage("视频播放受限，请暂停后重新播放。")
            }
          })
          .finally(() => {
            starting = false
          })
      }
    }
    const controller = new AbortController(),
      opts = { signal: controller.signal }
    const align = () => sync(true)
    const stop = () => {
      running = false
      node.pause()
    }
    audio.addEventListener(
      "playing",
      () => {
        running = true
        sync()
      },
      opts
    )
    audio.addEventListener(
      "seeked",
      () => {
        running = !audio.paused && audio.readyState >= 3
        align()
      },
      opts
    )
    for (const type of ["pause", "waiting", "ended", "seeking", "error"])
      audio.addEventListener(type, stop, opts)
    node.addEventListener(
      "loadeddata",
      () => {
        if (!node.videoWidth) unavailable()
        else align()
      },
      opts
    )
    function unavailable() {
      stop()
      setMessage("视频不可用，请重新定位或更换原片。")
      failed?.()
    }
    node.addEventListener("error", unavailable, opts)
    document.addEventListener(
      "visibilitychange",
      () => {
        if (!document.hidden && running) align()
      },
      opts
    )
    const timer = window.setInterval(() => {
      if (running && !document.hidden) sync()
    }, 200)
    if (node.readyState >= 1)
      queueMicrotask(() => {
        if (active) align()
      })
    return () => {
      active = false
      controller.abort()
      clearInterval(timer)
    }
  }, [audio, offsetMs, boundary, file, failed])
  return (
    <>
      <video
        onLoadedMetadata={(e) => loaded(e.currentTarget)}
        className="absolute inset-0 size-full object-contain"
        ref={ref}
        muted
        playsInline
        disablePictureInPicture
        disableRemotePlayback
        aria-label="本机视频画面"
      />
      {message && (
        <div className="absolute inset-0 grid place-items-center bg-workspace-canvas text-xs text-workspace-muted">
          {message}
        </div>
      )}
    </>
  )
}
