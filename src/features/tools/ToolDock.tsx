import { motion, useMotionValue, useSpring, useTransform, type MotionValue } from "motion/react"
import { useRef } from "react"
import { Link } from "react-router"
import { useLiquidLens } from "@/components/ui/LiquidLens"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/Tooltip"
import { toolIcon } from "@/features/subjects/visuals"
import { cn } from "@/lib/utils"
import type { Tool } from "@/types"

const BASE = 48
type PointerPosition = { x: number; y: number }

function DockIcon({ tool, pointer }: { tool: Tool; pointer: MotionValue<PointerPosition> }) {
  const ref = useRef<HTMLAnchorElement>(null)
  const Icon = toolIcon(tool)

  const distance = useTransform(pointer, ({ x, y }) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r || !Number.isFinite(x)) return Infinity
    return Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2))
  })
  const scaleRaw = useTransform(distance, [-110, 0, 110], [1, 1.35, 1], { clamp: true })
  const scale = useSpring(scaleRaw, { stiffness: 400, damping: 28, mass: 0.5 })
  const y = useTransform(scale, (s) => -(s - 1) * BASE * 0.5)

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          ref={ref}
          to={`/s/${tool.subjectId}/t/${tool.id}`}
          aria-label={tool.name}
          className="relative block shrink-0 rounded-[14px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{ width: BASE, height: BASE }}
        >
          <motion.span
            style={{ scale, y }}
            whileTap={{ scale: 0.92 }}
            className="flex size-full origin-bottom items-center justify-center rounded-[14px] border bg-card text-highlight shadow-card"
          >
            <Icon className="size-[22px]" strokeWidth={1.75} />
          </motion.span>
        </Link>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={14}>
        {tool.name}
      </TooltipContent>
    </Tooltip>
  )
}

export function ToolDock({ tools }: { tools: Tool[] }) {
  const pointer = useMotionValue<PointerPosition>({ x: Infinity, y: Infinity })
  const lens = useLiquidLens({ fallback: "liquid" })
  return (
    <div
      onPointerMove={(e) => e.pointerType === "mouse" && pointer.set({ x: e.clientX, y: e.clientY })}
      onPointerLeave={() => pointer.set({ x: Infinity, y: Infinity })}
      className={cn(lens.className, "inline-flex max-w-full flex-wrap items-end gap-3 rounded-[1.4rem] px-3 pt-3 pb-3")}
    >
      {tools.map((t) => (
        <DockIcon key={t.id} tool={t} pointer={pointer} />
      ))}
    </div>
  )
}
