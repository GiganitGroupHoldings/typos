import { ChevronRight, Globe, Link2 } from "lucide-react"
import { useState } from "react"
import { subjectIcons } from "@/features/subjects/visuals"
import { pinFavicon, pinUrl } from "@/lib/pins"
import { Tex } from "@/lib/Tex"
import { cn } from "@/lib/utils"
import type { Pin } from "@/types"
import { PinMarkdown } from "./PinRichText"

export function PinLinkIcon({ icon, url, large = false }: Pick<Pin, "icon" | "url"> & { large?: boolean }) {
  const favicon = icon === "favicon" || !icon ? pinFavicon(url) : undefined
  const [failed, setFailed] = useState<string>()
  const Icon = icon && icon !== "favicon" ? (subjectIcons[icon] ?? Globe) : Globe
  return (
    <span
      data-pin-link-icon=""
      className={cn(
        "relative flex shrink-0 items-center justify-center rounded-full border bg-accent text-highlight",
        large ? "size-14" : "size-10",
      )}
    >
      {favicon && failed !== favicon ? (
        <img
          src={favicon}
          alt=""
          referrerPolicy="no-referrer"
          loading="lazy"
          draggable={false}
          onError={() => setFailed(favicon)}
          className={cn("object-contain", large ? "size-7" : "size-5")}
        />
      ) : (
        <Icon aria-hidden className={large ? "size-7" : "size-5"} />
      )}
      <span className="absolute -right-0.5 -bottom-0.5 flex size-4 items-center justify-center rounded-full border bg-background text-muted-foreground">
        <Link2 aria-hidden className="size-2.5" />
      </span>
    </span>
  )
}

export function PinBody({
  pin,
  size = "md",
  hideTitle = false,
  compact = false,
}: {
  pin: Pin
  size?: "sm" | "md" | "lg"
  hideTitle?: boolean
  compact?: boolean
}) {
  if (pin.kind === "link")
    return (
      <a
        data-ui-hover={pinUrl(pin.url) ? "pin-link" : undefined}
        href={pinUrl(pin.url)}
        target="_blank"
        rel="noopener noreferrer"
        title={pin.url}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="flex min-w-0 items-center gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <PinLinkIcon icon={pin.icon} url={pin.url} large={size === "lg"} />
        <span
          className={cn("min-w-0 break-words font-semibold", size === "lg" ? "text-[18px]" : size === "sm" ? "text-[13px]" : "text-[14px]")}
        >
          {pin.title}
        </span>
      </a>
    )
  if (compact) return <div className="line-clamp-2 text-[14px] leading-snug font-semibold">{pin.title}</div>
  return (
    <>
      {!hideTitle && <div className={cn("font-semibold", size === "sm" ? "text-[13px]" : "text-[14px]")}>{pin.title}</div>}
      {pin.tex && (
        <div className={cn("thin-scrollbar overflow-x-auto py-2", size === "sm" ? "text-[14px]" : "text-[16px]")}>
          <Tex tex={pin.tex} block />
        </div>
      )}
      {pin.text && <PinMarkdown text={pin.text} className="mt-1 text-[13px] text-muted-foreground" />}
      {!!pin.hints?.length && (
        <details className="mt-2 text-[13px]" onClick={(event) => event.stopPropagation()}>
          <summary className="flex cursor-pointer list-none items-center gap-1 font-medium text-muted-foreground hover:text-foreground">
            <ChevronRight className="size-3.5" />
            {`Подсказки (${pin.hints.length})`}
          </summary>
          <div className="mt-1.5 space-y-2 border-l-2 pl-2.5">
            {pin.hints.map((hint, index) => (
              <div key={index}>
                <div className="text-[12px] font-semibold">{hint.title}</div>
                <PinMarkdown text={hint.text} className="text-[12px] text-muted-foreground" />
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  )
}
