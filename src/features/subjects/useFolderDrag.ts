import { useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react"
import { useEffect, useRef, useState, type PointerEvent } from "react"

export function useFolderDrag(onDrop: (source: string, target: string) => void) {
  const [active, setActive] = useState<{ key: string; width: number; height: number } | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const cleanup = useRef<(() => void) | null>(null)
  const suppressedUntil = useRef(0)
  const reduced = useReducedMotion()
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const tilt = useMotionValue(0)
  const springX = useSpring(x, { stiffness: 550, damping: 38 })
  const springY = useSpring(y, { stiffness: 550, damping: 38 })
  const rotation = useSpring(tilt, { stiffness: 350, damping: 28 })
  const rotate = useTransform(rotation, (value) => Math.max(-7, Math.min(7, value)))

  useEffect(() => () => cleanup.current?.(), [])

  function start(event: PointerEvent<HTMLElement>, key: string) {
    if (!event.isPrimary || event.button !== 0 || (event.target as Element).closest("button,input,[role=menuitem]")) return
    cleanup.current?.()
    const element = event.currentTarget
    const grid = element.closest("[data-folder-grid]")
    const rect = element.getBoundingClientRect()
    const originX = event.clientX
    const originY = event.clientY
    let currentX = originX
    let dragging = false
    let target: string | null = null
    const timer = setTimeout(() => {
      dragging = true
      x.jump(originX - rect.width / 2)
      y.jump(originY - rect.height / 2)
      springX.jump(x.get())
      springY.jump(y.get())
      tilt.jump(0)
      setActive({ key, width: rect.width, height: rect.height })
    }, 320)

    const stop = () => {
      clearTimeout(timer)
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", end)
      window.removeEventListener("pointercancel", cancel)
      window.removeEventListener("blur", cancel)
      window.removeEventListener("keydown", escape)
      window.removeEventListener("touchmove", touch)
      cleanup.current = null
    }
    const finish = (accept: boolean) => {
      stop()
      if (!dragging) return
      suppressedUntil.current = performance.now() + 400
      setActive(null)
      setOver(null)
      if (accept && target) onDrop(key, target)
    }
    const cancel = () => finish(false)
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel()
    }
    const touch = (event: TouchEvent) => {
      if (dragging) event.preventDefault()
    }
    const move = (event: globalThis.PointerEvent) => {
      if (event.pointerId !== eventPointerId) return
      if (!dragging) {
        if (Math.hypot(event.clientX - originX, event.clientY - originY) > 8) {
          suppressedUntil.current = performance.now() + 400
          stop()
        }
        return
      }
      event.preventDefault()
      x.set(event.clientX - rect.width / 2)
      y.set(event.clientY - rect.height / 2)
      tilt.set((event.clientX - currentX) * 0.2)
      currentX = event.clientX
      const candidate = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-folder-key]")
      target = candidate && grid?.contains(candidate) && candidate.dataset.folderKey !== key ? (candidate.dataset.folderKey ?? null) : null
      setOver(target)
    }
    const eventPointerId = event.pointerId
    const end = (event: globalThis.PointerEvent) => {
      if (event.pointerId === eventPointerId) finish(true)
    }
    window.addEventListener("pointermove", move, { passive: false })
    window.addEventListener("pointerup", end)
    window.addEventListener("pointercancel", cancel)
    window.addEventListener("blur", cancel)
    window.addEventListener("keydown", escape)
    window.addEventListener("touchmove", touch, { passive: false })
    cleanup.current = stop
  }

  return {
    active,
    over,
    start,
    suppressClick: () => active !== null || performance.now() < suppressedUntil.current,
    style: { x: reduced ? x : springX, y: reduced ? y : springY, rotate: reduced ? 0 : rotate },
    reduced,
  }
}
