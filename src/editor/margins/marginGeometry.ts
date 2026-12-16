import type { MarginPoint, MarginSide } from "./marginModel"

export const MARGIN_GAP = 64

export function marginWidths(workspace: DOMRect, text: DOMRect): Record<MarginSide, number> {
  const field = (room: number, edge: number) => {
    const width = Math.floor(room - MARGIN_GAP - edge)
    return width >= 168 ? width : 0
  }
  // Справа закреплена панель форматирования: поле не должно заезжать под неё.
  return { left: field(text.left - workspace.left, 12), right: field(workspace.right - text.right, 66) }
}

export function marginRail(side: MarginSide, fieldWidth: number, textWidth: number) {
  const left = side === "left" ? -MARGIN_GAP - fieldWidth : textWidth + MARGIN_GAP
  const width = Math.min(fieldWidth, 360, Math.max(136, fieldWidth - Math.round(fieldWidth * 0.21)))
  return { left, width, travel: Math.max(0, fieldWidth - width) }
}

export function marginCoordinates(left: number, top: number, rail: ReturnType<typeof marginRail>): MarginPoint {
  const ratio = rail.travel ? (left - rail.left) / rail.travel : 0.5
  return { x: Math.round(Math.max(0, Math.min(1, ratio)) * 1000), y: Math.max(0, Math.round(top)) }
}

export function marginPosition(point: MarginPoint, rail: ReturnType<typeof marginRail>) {
  return { x: Math.round(rail.left + (point.x / 1000) * rail.travel), y: Math.max(0, Math.round(point.y)) }
}

export function stackMarginBlocks<T extends { side: MarginSide; top: number; height: number }>(blocks: T[]): T[] {
  const bottom = { left: 0, right: 0 }
  return [...blocks]
    .sort((a, b) => a.top - b.top)
    .map((block) => {
      const top = Math.max(block.top, bottom[block.side])
      bottom[block.side] = top + block.height + 16
      return { ...block, top }
    })
}
