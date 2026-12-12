import { AudioLinesIcon } from "lucide-react"

import { cn } from "@/lib/utils"

type VideoAsrLogoProps = {
  variant?: "plain" | "solid"
  compactOnMobile?: boolean
}

export function VideoAsrLogo({
  variant = "plain",
  compactOnMobile = false,
}: VideoAsrLogoProps) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-2 text-sm font-semibold whitespace-nowrap",
        variant === "solid" && "bg-brand-background px-3 py-2 text-brand-foreground"
      )}
    >
      <AudioLinesIcon aria-hidden="true" className="size-5 shrink-0 text-brand-mark" />
      <span className={cn(compactOnMobile && "sr-only sm:not-sr-only")}>
        VideoASR
      </span>
    </span>
  )
}
