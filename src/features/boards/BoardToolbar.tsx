import {
  ArrowLeftRight,
  ArrowRight,
  BringToFront,
  Circle,
  Copy,
  Frame,
  Hand,
  Hexagon,
  ImagePlus,
  Link2,
  Minus,
  MousePointer2,
  Redo2,
  Scan,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from "lucide-react"
import type { ReactNode } from "react"
import { translate, useLanguage } from "@/app/i18n"
import { Kbd } from "@/components/ui/Kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/Tooltip"
import { cn } from "@/lib/utils"
import { BOARD_COLOR_LABELS, BOARD_COLORS, type BoardEdge, type BoardFrameShape } from "./model"

export type BoardTool = "select" | "hand" | "sticky" | "text" | "frame"

const TOOLS: { id: BoardTool; label: string; key: string; icon: LucideIcon }[] = [
  { id: "select", label: "Выбор", key: "V", icon: MousePointer2 },
  { id: "hand", label: "Перемещение", key: "H / Пробел", icon: Hand },
  { id: "sticky", label: "Стикер", key: "S", icon: StickyNote },
  { id: "text", label: "Карточка с текстом", key: "T", icon: Type },
  { id: "frame", label: "Рамка", key: "F", icon: Frame },
]

function Glass({ children }: { children: ReactNode }) {
  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="liquid liquid-lava pointer-events-auto flex flex-wrap items-center justify-center gap-0.5 rounded-2xl p-1 shadow-float [&>*]:shrink-0 md:flex-nowrap md:rounded-full"
    >
      {children}
    </div>
  )
}

function IconButton({
  label,
  hint,
  active,
  onClick,
  children,
}: {
  label: string
  hint?: string
  active?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={active}
          onClick={onClick}
          className={cn(
            "flex size-8 items-center justify-center rounded-full outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring max-md:size-10 [&_svg]:size-4",
            active && "liquid-active hover:bg-transparent",
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent className="flex items-center gap-2">
        {label}
        {hint && <Kbd>{hint}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}

const Divider = () => <span aria-hidden className="mx-1 h-5 w-px bg-border" />

const FRAME_SHAPES = [
  { id: "rectangle", label: "Прямоугольник", icon: Square },
  { id: "circle", label: "Круг", icon: Circle },
  { id: "hexagon", label: "Шестиугольник", icon: Hexagon },
] as const

export function BoardToolbar({
  tool,
  onTool,
  onImage,
  onLink,
  zoom,
  onZoom,
  onFit,
  onUndo,
  onRedo,
}: {
  tool: BoardTool
  onTool: (t: BoardTool) => void
  onImage: () => void
  onLink: () => void
  zoom: number
  onZoom: (factor: number | "reset") => void
  onFit: () => void
  onUndo: () => void
  onRedo: () => void
}) {
  useLanguage()
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[calc(0.75rem+var(--safe-bottom))] z-10 flex justify-center px-2 md:bottom-4 md:px-4">
      <div className="pointer-events-auto max-w-full">
        <Glass>
          {TOOLS.map((t) => (
            <IconButton key={t.id} label={translate(t.label)} hint={translate(t.key)} active={tool === t.id} onClick={() => onTool(t.id)}>
              <t.icon />
            </IconButton>
          ))}
          <IconButton label={translate("Картинка")} onClick={onImage}>
            <ImagePlus />
          </IconButton>
          <IconButton label={translate("Добавить ссылку")} onClick={onLink}>
            <Link2 />
          </IconButton>
          <Divider />
          <IconButton label={translate("Отменить")} hint="Ctrl Z" onClick={onUndo}>
            <Undo2 />
          </IconButton>
          <IconButton label={translate("Повторить действие")} hint="Ctrl Shift Z" onClick={onRedo}>
            <Redo2 />
          </IconButton>
          <Divider />
          <IconButton label={translate("Уменьшить масштаб")} hint={translate("Ctrl и колесо")} onClick={() => onZoom(1 / 1.25)}>
            <ZoomOut />
          </IconButton>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => onZoom("reset")}
                className="h-8 w-12 rounded-full text-[12px] font-medium tabular-nums outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring max-md:h-10"
              >
                {Math.round(zoom * 100)}%
              </button>
            </TooltipTrigger>
            <TooltipContent className="flex items-center gap-2">
              {translate("Масштаб 100%")} <Kbd>Shift 0</Kbd>
            </TooltipContent>
          </Tooltip>
          <IconButton label={translate("Увеличить масштаб")} hint={translate("Ctrl и колесо")} onClick={() => onZoom(1.25)}>
            <ZoomIn />
          </IconButton>
          <IconButton label={translate("Показать всё")} hint="Shift 1" onClick={onFit}>
            <Scan />
          </IconButton>
        </Glass>
      </div>
    </div>
  )
}

const swatch = (c: string) => `var(--board-line-${c})`

export function SelectionBar({
  color,
  edge,
  onColor,
  onArrows,
  onFront,
  onDuplicate,
  frameShape,
  onFrameShape,
  onEditLink,
  onDelete,
}: {
  color?: string

  edge?: BoardEdge
  onColor: (c: string | undefined) => void
  onArrows?: () => void
  onFront?: () => void
  onDuplicate?: () => void
  frameShape?: BoardFrameShape
  onFrameShape: (shape: BoardFrameShape) => void
  onEditLink?: () => void
  onDelete: () => void
}) {
  useLanguage()
  const ends = edge ? `${edge.fromEnd === "arrow" ? "both" : edge.toEnd === "none" ? "none" : "end"}` : null
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[calc(0.75rem+var(--safe-top))] z-10 flex justify-center px-2 md:top-3 md:px-4">
      <div className="pointer-events-auto max-w-full">
        <Glass>
          <button
            type="button"
            aria-label={translate("Без цвета")}
            aria-pressed={!color}
            onClick={() => onColor(undefined)}
            className="flex size-8 items-center justify-center rounded-full outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring max-md:size-10"
          >
            <span
              className={cn(
                "size-4 rounded-full border-2 border-muted-foreground/50 bg-card",
                !color && "ring-2 ring-highlight ring-offset-1",
              )}
            />
          </button>
          {BOARD_COLORS.map((c) => (
            <Tooltip key={c}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={translate(BOARD_COLOR_LABELS[c])}
                  aria-pressed={color === c}
                  onClick={() => onColor(c)}
                  className="flex size-8 items-center justify-center rounded-full outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring max-md:size-10"
                >
                  <span
                    style={{ background: swatch(c) }}
                    className={cn("size-4 rounded-full", color === c && "ring-2 ring-highlight ring-offset-1 ring-offset-background")}
                  />
                </button>
              </TooltipTrigger>
              <TooltipContent>{translate(BOARD_COLOR_LABELS[c])}</TooltipContent>
            </Tooltip>
          ))}
          <Divider />
          {frameShape &&
            FRAME_SHAPES.map((s) => (
              <IconButton key={s.id} label={translate(s.label)} active={frameShape === s.id} onClick={() => onFrameShape(s.id)}>
                <s.icon />
              </IconButton>
            ))}
          {onEditLink && (
            <IconButton label={translate("Редактировать ссылку")} hint="Enter" onClick={onEditLink}>
              <Link2 />
            </IconButton>
          )}
          {onArrows && (
            <IconButton label={translate("Концы стрелки")} onClick={onArrows}>
              {ends === "both" ? <ArrowLeftRight /> : ends === "none" ? <Minus /> : <ArrowRight />}
            </IconButton>
          )}
          {onFront && (
            <IconButton label={translate("На передний план")} onClick={onFront}>
              <BringToFront />
            </IconButton>
          )}
          {onDuplicate && (
            <IconButton label={translate("Дублировать")} hint="Ctrl D" onClick={onDuplicate}>
              <Copy />
            </IconButton>
          )}
          <IconButton label={translate("Удалить")} hint="Delete" onClick={onDelete}>
            <Trash2 />
          </IconButton>
        </Glass>
      </div>
    </div>
  )
}
