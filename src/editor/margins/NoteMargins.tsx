import type { Editor } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { Ellipsis, GripVertical } from "lucide-react"
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { translate, useLanguage } from "@/app/i18n"
import { useUi } from "@/app/store"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu"
import { MARGIN_GAP, marginCoordinates, marginPosition, marginRail, marginWidths, stackMarginBlocks } from "./marginGeometry"
import {
  isMarginAnchor,
  isMarginVisual,
  marginAnchorId,
  marginPlacement,
  placeInMargin,
  toggleMarginArrow,
  type MarginPoint,
  type MarginSide,
} from "./marginModel"

type Block = { node: PMNode; pos: number; el: HTMLElement }
type Box = { x: number; y: number; w: number; h: number }
type Anchor = { pos: number; y: number; id: string | null }
type Handle = { pos: number; box: Box; menuRight: number; dock: ReturnType<typeof marginPlacement> }
type Layout = { fields: Record<MarginSide, number>; textWidth: number; anchors: Anchor[]; handles: Handle[]; arrows: string[] }
type Cursor = { clientX: number; clientY: number }
type DragStart = { id: number; doc: PMNode; handle: Handle; x: number; y: number; grabX: number; grabY: number }
type Drag = { pos: number; side: MarginSide; box: Box; target: Anchor | undefined; point: MarginPoint } | { pos: number; side: null }
const EMPTY: Layout = { fields: { left: 0, right: 0 }, textWidth: 0, anchors: [], handles: [], arrows: [] }

function boxOf(el: HTMLElement, origin: DOMRect): Box {
  const r = el.getBoundingClientRect()
  return { x: Math.round(r.left - origin.left), y: Math.round(r.top - origin.top), w: Math.round(r.width), h: Math.round(r.height) }
}

function closestAnchor(anchors: Anchor[], y: number, locked?: string | null) {
  return (
    (locked ? anchors.find(({ id }) => id === locked) : undefined) ??
    anchors.reduce<Anchor | undefined>(
      (best, anchor) => (!best || Math.abs(anchor.y - y) < Math.abs(best.y - y) ? anchor : best),
      undefined,
    )
  )
}

export function NoteMargins({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  useLanguage()
  const focusMode = useUi((s) => s.focusMode)
  const setFocusMode = useUi((s) => s.setFocusMode)
  const id = useId()
  const plane = useRef<HTMLDivElement>(null)
  const spacer = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLStyleElement>(null)
  const start = useRef<DragStart | null>(null)
  const dragFrame = useRef(0)
  const [layout, setLayout] = useState(EMPTY)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const wide = layout.fields.left > 0 || layout.fields.right > 0

  useEffect(() => {
    const area = plane.current?.closest<HTMLElement>(".note-prose")
    if (!area) return
    const onMove = (event: globalThis.PointerEvent) => {
      const id =
        event.target instanceof Element ? (event.target.closest<HTMLElement>("[data-note-margin]")?.dataset.noteMargin ?? null) : null
      setHovered((current) => (current === id ? current : id))
    }
    const onLeave = () => setHovered(null)
    area.addEventListener("pointermove", onMove)
    area.addEventListener("pointerleave", onLeave)
    return () => {
      area.removeEventListener("pointermove", onMove)
      area.removeEventListener("pointerleave", onLeave)
    }
  }, [])

  useEffect(() => {
    const layer = plane.current
    const style = sheet.current
    const extension = spacer.current
    const workspace = layer?.closest<HTMLElement>(".note-margin-workspace")
    if (!layer || !workspace || !style || !extension) return
    workspace.dataset.marginLayout = id
    const selector = `[data-margin-layout="${id}"][data-margin-wide] .tiptap >`
    const prose = editor.view.dom
    let frame = 0
    let signature = ""
    let observed = new Set<HTMLElement>()

    const measure = () => {
      const origin = layer.getBoundingClientRect()
      const fields = marginWidths(workspace.getBoundingClientRect(), origin)
      const wide = fields.left > 0 || fields.right > 0
      const textWidth = Math.round(origin.width)
      workspace.toggleAttribute("data-margin-wide", wide)
      const blocks: Block[] = []
      editor.state.doc.forEach((node, pos) => {
        const el = editor.view.nodeDOM(pos)
        if (el instanceof HTMLElement) blocks.push({ node, pos, el })
      })
      const nextObserved = new Set(blocks.map(({ el }) => el))
      for (const el of observed) if (!nextObserved.has(el)) resize?.unobserve(el)
      for (const el of nextObserved) if (!observed.has(el)) resize?.observe(el)
      observed = nextObserved

      const visible = blocks.filter(({ el }) => !el.classList.contains("is-folded"))
      const paragraphs = visible.filter(({ node }) => isMarginAnchor(node) && (node.content.size || marginAnchorId(node)))
      const anchors = paragraphs.map(({ pos, el, node }) => {
        const box = boxOf(el, origin)
        return { pos, y: box.y + Math.min(box.h / 2, 20), id: marginAnchorId(node) }
      })
      const byId = new Map<string, Anchor>()
      for (const anchor of anchors) if (anchor.id && !byId.has(anchor.id)) byId.set(anchor.id, anchor)

      const visuals = visible.filter(({ node }) => isMarginVisual(node))
      const docked = visuals.flatMap(({ node, pos, el }) => {
        const dock = marginPlacement(node)
        if (!dock || !fields[dock.side]) return []
        const linked = dock.anchor ? byId.get(dock.anchor) : undefined
        const fallback = anchors.findLast(({ pos: at }) => at < pos) ?? anchors[0]
        const baseY = (linked ?? fallback)?.y ?? 0
        const rail = marginRail(dock.side, fields[dock.side], textWidth)
        // Перенос из текста сдвигает абзацы, поэтому свободная позиция не зависит от стрелки.
        const point = marginPosition(dock.point ?? { x: 500, y: baseY }, rail)
        return [{ pos, dock, side: dock.side, linked, x: point.x, top: point.y, width: rail.width, height: boxOf(el, origin).h }]
      })
      // Свободную позицию не меняем, даже если на это место уже попала другая визуализация.
      const arranged = [...stackMarginBlocks(docked.filter(({ dock }) => !dock.point)), ...docked.filter(({ dock }) => dock.point)]
      const rules: string[] = []
      const arrows: string[] = []
      const positions = new Map<number, Box>()
      for (const { pos, dock, linked, x, top: y, width, height } of arranged) {
        const left = dock.side === "left"
        positions.set(pos, { x, y, w: width, h: height })
        rules.push(`${selector} [data-note-margin="${dock.id}"]{position:absolute;width:${width}px;margin:0;top:${y}px;left:${x}px}`)
        if (linked && dock.arrow) {
          const x0 = left ? -8 : textWidth + 8
          const x1 = left ? x + width + 5 : x - 5
          const mid = (x0 + x1) / 2
          const end = y + Math.min(height / 2, 22)
          arrows.push(`M${x0} ${linked.y} C${mid} ${linked.y} ${mid} ${end} ${x1} ${end}`)
        }
      }
      const css = rules.join("\n")
      if (style.textContent !== css) style.textContent = css
      const bottom = Math.max(0, ...arranged.map(({ top, height }) => top + height))
      const extra = Math.max(0, Math.ceil(bottom - (prose.getBoundingClientRect().bottom - origin.top)))
      extension.style.height = `${extra}px`

      const toolbar = workspace.parentElement?.querySelector("[data-note-formatting]")?.getBoundingClientRect()
      const handles = visuals.map(({ node, pos, el }) => {
        const box = positions.get(pos) ?? boxOf(el, origin)
        const right = box.x + box.w - 6
        let menuRight = right
        // В узком редакторе плавающая панель форматирования может перекрывать правый край виджета.
        if (toolbar?.width && origin.left + right > toolbar.left - 12 && origin.left + right - (wide ? 54 : 28) < toolbar.right)
          menuRight = Math.max(box.x + (wide ? 54 : 28), Math.floor(toolbar.left - origin.left - 12))
        return { pos, dock: marginPlacement(node), box, menuRight }
      })
      const next = { fields, textWidth, anchors, handles, arrows }
      const serialized = JSON.stringify(next)
      if (serialized !== signature) {
        signature = serialized
        setLayout(next)
      }
    }

    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule)
    resize?.observe(workspace)
    resize?.observe(prose)
    if (!resize) window.addEventListener("resize", schedule)
    editor.on("transaction", schedule)
    schedule()
    return () => {
      editor.off("transaction", schedule)
      resize?.disconnect()
      if (!resize) window.removeEventListener("resize", schedule)
      cancelAnimationFrame(frame)
      cancelAnimationFrame(dragFrame.current)
      delete workspace.dataset.marginLayout
      delete workspace.dataset.marginWide
      style.textContent = ""
      extension.style.height = ""
    }
  }, [editor, id])

  const place = (pos: number, side: MarginSide | null, target?: number, point?: MarginPoint) => {
    if (!editor.isEditable || disabled) return
    const tr = placeInMargin(editor.state, pos, side, target, point)
    if (tr) editor.view.dispatch(tr)
  }

  const begin = (e: PointerEvent<HTMLButtonElement>, handle: Handle) => {
    const origin = plane.current?.getBoundingClientRect()
    if (!origin || !wide || disabled || e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    start.current = {
      id: e.pointerId,
      doc: editor.state.doc,
      handle,
      x: e.clientX,
      y: e.clientY,
      grabX: (e.clientX - origin.left - handle.box.x) / Math.max(1, handle.box.w),
      grabY: e.clientY - origin.top - handle.box.y,
    }
  }

  const pointer = (e: Cursor, from: DragStart): Drag | null => {
    const origin = plane.current?.getBoundingClientRect()
    if (!origin || !wide) return null
    const x = e.clientX - origin.left
    const y = e.clientY - origin.top
    const side = x < -MARGIN_GAP / 2 ? "left" : x > layout.textWidth + MARGIN_GAP / 2 ? "right" : null
    const { pos, dock, box } = from.handle
    if (!side) return { pos, side }
    const field = layout.fields[side]
    if (!field) return null
    const rail = marginRail(side, field, layout.textWidth)
    const top = y - from.grabY
    const target = closestAnchor(layout.anchors, top, dock?.arrow ? dock.anchor : null)
    // При входе с другой стороны вся ширина поля соответствует доступному ходу карточки.
    const left = dock?.side === side ? x - from.grabX * rail.width : rail.left + ((x - rail.left) * rail.travel) / field
    const point = marginCoordinates(left, top, rail)
    return { pos, side, target, point, box: { ...marginPosition(point, rail), w: rail.width, h: box.h } }
  }

  const track = (cursor: Cursor, from: DragStart) => {
    if (start.current !== from || from.doc !== editor.state.doc) return
    setDrag(pointer(cursor, from))
    const scroller = plane.current?.closest<HTMLElement>("[data-scroll-root]")
    if (!scroller) return
    const { top, bottom } = scroller.getBoundingClientRect()
    const edge = 56
    const speed = cursor.clientY < top + edge ? -16 : cursor.clientY > bottom - edge ? 16 : 0
    if (!speed) return
    const before = scroller.scrollTop
    scroller.scrollTop += speed
    if (scroller.scrollTop !== before) dragFrame.current = requestAnimationFrame(() => track(cursor, from))
  }

  const move = (e: PointerEvent) => {
    const from = start.current
    if (from?.id !== e.pointerId) return
    cancelAnimationFrame(dragFrame.current)
    if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6 && !drag) return
    track({ clientX: e.clientX, clientY: e.clientY }, from)
  }

  const finish = (e: PointerEvent, drop = false) => {
    const from = start.current
    if (from?.id !== e.pointerId) return
    start.current = null
    cancelAnimationFrame(dragFrame.current)
    setDrag(null)
    if (!drop || from.doc !== editor.state.doc || Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6) return
    const dropAt = pointer(e, from)
    if (dropAt?.side) place(dropAt.pos, dropAt.side, dropAt.target?.pos, dropAt.point)
    else if (dropAt) place(dropAt.pos, null)
  }

  const nudge = (e: KeyboardEvent<HTMLButtonElement>, { dock, pos, box }: Handle) => {
    if (!dock || !layout.fields[dock.side]) return
    const step = e.shiftKey ? 40 : 12
    const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0
    const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0
    if (!dx && !dy) return
    e.preventDefault()
    const target = closestAnchor(layout.anchors, box.y, dock.anchor)
    const rail = marginRail(dock.side, layout.fields[dock.side], layout.textWidth)
    place(pos, dock.side, target?.pos, marginCoordinates(box.x + dx, box.y + dy, rail))
  }

  return (
    <>
      <style ref={sheet} />
      <div className="note-margin-plane" ref={plane}>
        {layout.arrows.length > 0 && (
          <svg className="note-margin-arrows" aria-hidden="true">
            <defs>
              <marker
                id={`note-margin-arrow-${id}`}
                markerWidth="7"
                markerHeight="7"
                refX="6"
                refY="3"
                orient="auto"
                markerUnits="userSpaceOnUse"
              >
                <path d="M1 1L6 3L1 5" />
              </marker>
            </defs>
            {layout.arrows.map((d, index) => (
              <path key={index} d={d} markerEnd={`url(#note-margin-arrow-${id})`} />
            ))}
          </svg>
        )}
        {drag && !disabled && wide && (
          <>
            {(["left", "right"] as const)
              .filter((side) => layout.fields[side])
              .map((side) => (
                <div
                  key={side}
                  aria-hidden="true"
                  className="note-margin-drop"
                  data-active={drag.side === side}
                  style={{ left: marginRail(side, layout.fields[side], layout.textWidth).left, width: layout.fields[side] }}
                />
              ))}
            {drag.side && (
              <div
                aria-hidden="true"
                className="note-margin-drag-preview"
                style={{ left: drag.box.x, top: drag.box.y, width: drag.box.w, height: Math.max(32, Math.min(drag.box.h, 360)) }}
              />
            )}
            {drag.side && drag.target && (
              <div
                aria-hidden="true"
                className="note-margin-target"
                style={{ left: drag.side === "left" ? -8 : layout.textWidth + 3, top: drag.target.y }}
              />
            )}
          </>
        )}
        {!disabled &&
          layout.handles.map((handle) => {
            const { pos, box, menuRight, dock } = handle
            return (
              <div
                className="note-margin-handle"
                key={dock?.id ?? pos}
                style={{ left: menuRight, top: box.y + 4 }}
                data-held={drag?.pos === pos}
                data-shown={(dock && hovered === dock.id) || undefined}
              >
                {wide && (
                  <button
                    type="button"
                    className="note-margin-grip"
                    title={translate("Переместить визуализацию")}
                    aria-label={translate("Переместить визуализацию")}
                    tabIndex={dock && layout.fields[dock.side] ? 0 : -1}
                    onKeyDown={(e) => nudge(e, handle)}
                    onPointerDown={(e) => begin(e, handle)}
                    onPointerMove={move}
                    onPointerUp={(e) => finish(e, true)}
                    onPointerCancel={finish}
                    onLostPointerCapture={finish}
                  >
                    <GripVertical size={15} />
                  </button>
                )}
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={translate("Расположение визуализации")}
                      title={translate("Расположение визуализации")}
                    >
                      <Ellipsis size={15} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-44">
                    {layout.fields.left > 0 && (
                      <DropdownMenuItem disabled={dock?.side === "left"} onSelect={() => place(pos, "left")}>
                        {translate("Слева")}
                      </DropdownMenuItem>
                    )}
                    {layout.fields.right > 0 && (
                      <DropdownMenuItem disabled={dock?.side === "right"} onSelect={() => place(pos, "right")}>
                        {translate("Справа")}
                      </DropdownMenuItem>
                    )}
                    {!wide &&
                      (focusMode ? (
                        <DropdownMenuItem disabled>{translate("Расширь окно, чтобы появились поля")}</DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem onSelect={() => setFocusMode(true)}>{translate("Освободить место для полей")}</DropdownMenuItem>
                      ))}
                    {(wide || dock) && (
                      <DropdownMenuItem disabled={!dock} onSelect={() => place(pos, null)}>
                        {translate("В тексте")}
                      </DropdownMenuItem>
                    )}
                    {dock?.anchor && layout.fields[dock.side] > 0 && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={() => {
                            const tr = toggleMarginArrow(editor.state, pos)
                            if (tr) editor.view.dispatch(tr)
                          }}
                        >
                          {translate(dock.arrow ? "Убрать стрелку" : "Связать стрелкой")}
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )
          })}
      </div>
      <div ref={spacer} aria-hidden="true" />
    </>
  )
}
