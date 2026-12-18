import { useCallback, useEffect, useRef, useState, type RefObject } from "react"
import { ProjectError } from "@/lib/opfs-projects"

function release(audio: HTMLAudioElement) {
  const url = audio.src
  audio.pause()
  audio.removeAttribute("src")
  audio.load()
  URL.revokeObjectURL(url)
}

function validDuration(audio: HTMLAudioElement) {
  return Number.isFinite(audio.duration) && audio.duration > 0
}

// Check a replacement before changing the saved reference or releasing the old player.
export async function checkAudio(file: File, signal: AbortSignal) {
  const audio = new Audio()
  const failure = new ProjectError(
    `无法播放「${file.name}」，请检查音频格式和时长。`
  )
  const listeners = new AbortController()
  const timer = window.setTimeout(() => listeners.abort(), 15000)
  try {
    await new Promise<void>((resolve, reject) => {
      signal.throwIfAborted()
      const options = { signal: listeners.signal }
      listeners.signal.addEventListener("abort", () => reject(failure))
      signal.addEventListener("abort", () => reject(signal.reason), options)
      audio.addEventListener("error", () => reject(failure), options)
      audio.addEventListener(
        "loadeddata",
        () => {
          if (validDuration(audio)) resolve()
          else reject(failure)
        },
        options
      )
      audio.preload = "auto"
      audio.src = URL.createObjectURL(file)
    })
  } finally {
    clearTimeout(timer)
    listeners.abort()
    release(audio)
  }
}

export function useAudioPlayback(
  source: File | undefined,
  playerRef: RefObject<HTMLAudioElement | null>,
  onPlayer: (audio: HTMLAudioElement | null) => void
) {
  // The timeline is keyed by file identity. OPFS refreshes produce new File objects.
  const [file] = useState(source)
  const [duration, setDuration] = useState(0)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState("")
  const scrubbing = useRef(false)

  useEffect(() => {
    if (!file) return
    const audio = new Audio()
    playerRef.current = audio
    onPlayer(audio)
    let frame = 0
    const sync = () => {
      if (!scrubbing.current) setTime(audio.currentTime)
    }
    const tick = () => {
      sync()
      frame = requestAnimationFrame(tick)
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      setPlaying(false)
      sync()
    }
    const updateDuration = () => {
      if (validDuration(audio)) {
        setDuration(audio.duration)
        setError("")
      } else if (audio.readyState >= 1) {
        setError(`无法读取「${file.name}」的时长。`)
      }
    }
    const listeners = new AbortController()
    const options = { signal: listeners.signal }
    audio.addEventListener("loadedmetadata", updateDuration, options)
    audio.addEventListener("durationchange", updateDuration, options)
    audio.addEventListener(
      "playing",
      () => {
        cancelAnimationFrame(frame)
        setPlaying(true)
        setError("")
        tick()
      },
      options
    )
    for (const event of ["pause", "ended", "waiting"])
      audio.addEventListener(event, stop, options)
    audio.addEventListener("seeked", sync, options)
    audio.addEventListener(
      "error",
      () => {
        stop()
        setError(`无法播放「${file.name}」，请重新放入音频。`)
      },
      options
    )
    audio.preload = "metadata"
    audio.src = URL.createObjectURL(file)
    return () => {
      listeners.abort()
      cancelAnimationFrame(frame)
      playerRef.current = null
      onPlayer(null)
      release(audio)
    }
  }, [file, playerRef, onPlayer])

  const seek = useCallback(
    (seconds: number) => {
      const audio = playerRef.current
      if (!audio || !duration) return
      const next = Math.max(0, Math.min(duration, seconds))
      audio.currentTime = next
      setTime(next)
    },
    [duration, playerRef]
  )

  const play = useCallback(() => {
    const audio = playerRef.current
    if (!audio || !duration) return
    if (audio.ended || audio.currentTime >= duration) seek(0)
    audio.play().catch((reason) => {
      if (audio === playerRef.current && reason.name !== "AbortError")
        setError("无法开始播放，请重试。")
    })
  }, [duration, playerRef, seek])

  const toggle = useCallback(() => {
    if (scrubbing.current) return
    if (playerRef.current?.paused) play()
    else playerRef.current?.pause()
  }, [playerRef, play])

  const rewind = useCallback(() => {
    playerRef.current?.pause()
    seek(0)
  }, [playerRef, seek])

  return {
    duration,
    time,
    playing,
    error,
    seek,
    play,
    toggle,
    rewind,
    scrubbing,
    preview: setTime,
  }
}
