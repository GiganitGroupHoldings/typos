import { Extension, Node, type JSONContent } from "@tiptap/core"
import { closeHistory } from "@tiptap/pm/history"
import type { Node as PMNode } from "@tiptap/pm/model"
import { Plugin, Selection, type EditorState, type Transaction } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { genId, NOTE_MARGIN_OPEN } from "@/vault/format"

export type MarginSide = "left" | "right"
/** Горизонталь — доля доступного хода в тысячных, вертикаль — от верхней границы конспекта. */
export type MarginPoint = { x: number; y: number }
type Block = { type: string; attrs?: Record<string, unknown> }
type Placement = { id: string; side: MarginSide; anchor: string | null; arrow: boolean; point: MarginPoint | null }

const isId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9]{8}$/.test(id)
const isSide = (side: unknown): side is MarginSide => side === "left" || side === "right"
const forJson = (node: JSONContent) => ({ type: node.type ?? "", attrs: node.attrs })
const forNode = (node: PMNode) => ({ type: node.type.name, attrs: node.attrs })

const isAnchor = (block: Block) => block.type === "paragraph" || block.type === "heading"
const isVisual = ({ type, attrs }: Block) =>
  type === "table" || (type === "codeBlock" && ["html", "mermaid", "ascii"].some((language) => language === attrs?.language))

export const isMarginVisual = (node: PMNode) => isVisual(forNode(node))
export const isMarginAnchor = (node: PMNode) => isAnchor(forNode(node))

function anchorId(block: Block) {
  const id = block.attrs?.marginId
  return isAnchor(block) && isId(id) ? id : null
}

function marginPoint(value: unknown): MarginPoint | null {
  if (!value || typeof value !== "object" || !("x" in value) || !("y" in value)) return null
  const { x, y } = value
  if (typeof x !== "number" || typeof y !== "number" || !Number.isInteger(x) || !Number.isInteger(y)) return null
  return x >= 0 && x <= 1000 && y >= 0 && y <= 9_999_999 ? { x, y } : null
}

function placement(block: Block): Placement | null {
  const { marginId, marginSide, marginAnchor, marginArrow, marginCoordinates } = block.attrs ?? {}
  return isVisual(block) && isId(marginId) && isSide(marginSide)
    ? {
        id: marginId,
        side: marginSide,
        anchor: isId(marginAnchor) ? marginAnchor : null,
        arrow: marginArrow === true,
        point: marginPoint(marginCoordinates),
      }
    : null
}

export const marginAnchorId = (node: PMNode) => anchorId(forNode(node))
export const marginPlacement = (node: PMNode) => placement(forNode(node))

export function marginGroupEnd(doc: PMNode, index: number, anchor: string | null, excluded?: PMNode): number {
  if (!anchor) return index
  for (
    let node = doc.maybeChild(index);
    node && node !== excluded && marginPlacement(node)?.anchor === anchor;
    node = doc.maybeChild(index)
  )
    index++
  return index
}

const marker = "<!-- typos:margin "
const endMarker = (id: string) => `<!-- /typos:margin ${id} -->`

export const MarginDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "block+",
  renderMarkdown(node, h) {
    const blocks = node.content ?? []
    if (!blocks.some((block) => anchorId(forJson(block)) || placement(forJson(block)))) return h.renderChildren(blocks, "\n\n")
    return blocks
      .map((block, index) => {
        const info = forJson(block)
        const dock = placement(info)
        const id = dock?.id ?? anchorId(info)
        const markdown = h.renderChild?.(block, index) ?? h.renderChildren([block])
        if (!id) return markdown
        const spec = dock
          ? `${id} ${dock.side} ${dock.anchor ?? "-"}${dock.arrow && dock.anchor ? " arrow" : ""}${dock.point ? ` at=${dock.point.x},${dock.point.y}` : ""}`
          : `${id} anchor`
        return `${marker}${spec} -->\n${markdown || "&nbsp;"}\n${endMarker(id)}`
      })
      .join("\n\n")
  },
})

/** Комментарии хранят расположение рядом с блоком, не меняя обычный Markdown под ними. */
export const MarginMetadata = Extension.create<{ layout: boolean }>({
  name: "noteMargin",
  addOptions: () => ({ layout: false }),

  addGlobalAttributes() {
    const hidden = { default: null, rendered: false }
    return [
      { types: ["paragraph", "heading"], attributes: { marginId: hidden } },
      {
        types: ["table", "codeBlock"],
        attributes: {
          marginId: hidden,
          marginSide: hidden,
          marginAnchor: hidden,
          marginArrow: { ...hidden, default: false },
          marginCoordinates: hidden,
        },
      },
    ]
  },

  markdownTokenizer: {
    name: "noteMargin",
    level: "block",
    start: (src) => src.search(/^<!-- typos:margin /m),
    tokenize(src, _tokens, lexer) {
      if (!src.startsWith(marker)) return undefined
      const lineEnd = src.indexOf("\n")
      if (lineEnd < 0) return undefined
      const start = NOTE_MARGIN_OPEN.exec(src.slice(0, lineEnd))
      if (!start) return undefined
      const [, id, spec] = start
      const end = `\n${endMarker(id)}`
      const stop = src.indexOf(end, lineEnd + 1)
      if (stop < 0 || !/^(?:\n|$)/.test(src.slice(stop + end.length, stop + end.length + 1))) return undefined
      const inner = src.slice(lineEnd + 1, stop)
      if (inner.startsWith(marker)) return undefined
      return { type: "noteMargin", raw: src.slice(0, stop + end.length), tokens: lexer.blockTokens(inner), id, spec }
    },
  },

  parseMarkdown(token, h) {
    const blocks = h.parseChildren(token.tokens ?? [])
    const [block] = blocks
    const spec: unknown = token.spec
    const id: unknown = token.id
    if (blocks.length !== 1 || typeof spec !== "string" || !isId(id)) return blocks
    const [side, anchor, ...options] = spec.split(" ")
    if (side === "anchor" && isAnchor(forJson(block))) return { ...block, attrs: { ...block.attrs, marginId: id } }
    if (!isSide(side) || !isVisual(forJson(block))) return blocks
    const coordinates = options
      .find((option) => option.startsWith("at="))
      ?.slice(3)
      .split(",")
    return {
      ...block,
      attrs: {
        ...block.attrs,
        marginId: id,
        marginSide: side,
        marginAnchor: isId(anchor) ? anchor : null,
        marginArrow: options.includes("arrow"),
        marginCoordinates: coordinates ? marginPoint({ x: Number(coordinates[0]), y: Number(coordinates[1]) }) : null,
      },
    }
  },

  addProseMirrorPlugins() {
    if (!this.options.layout) return []
    return [
      new Plugin({
        props: {
          decorations({ doc }) {
            const decos: Decoration[] = []
            doc.forEach((node, at) => {
              const dock = marginPlacement(node)
              if (dock) decos.push(Decoration.node(at, at + node.nodeSize, { "data-note-margin": dock.id }))
            })
            return DecorationSet.create(doc, decos)
          },
        },
        appendTransaction(transactions, _old, state) {
          if (!transactions.some((tr) => tr.docChanged)) return null
          const anchors = new Map<string, { at: number; node: PMNode }>()
          const placements = new Set<string>()
          const tr = state.tr
          // При делении абзаца ProseMirror копирует атрибуты; ссылка должна остаться только у одной части.
          state.doc.forEach((node, at) => {
            const dock = marginPlacement(node)
            if (dock) {
              if (placements.has(dock.id)) tr.setNodeAttribute(at, "marginId", genId())
              else placements.add(dock.id)
            }
            const id = marginAnchorId(node)
            if (!id) return
            const existing = anchors.get(id)
            if (!existing) anchors.set(id, { at, node })
            else if (!existing.node.content.size && node.content.size) {
              tr.setNodeAttribute(existing.at, "marginId", null)
              anchors.set(id, { at, node })
            } else tr.setNodeAttribute(at, "marginId", null)
          })
          return tr.docChanged ? tr : null
        },
      }),
    ]
  },
})

export function marginDestination(doc: PMNode, source: number): number | undefined {
  let before: number | undefined
  let after: number | undefined
  doc.forEach((node, at) => {
    if (!isMarginAnchor(node) || !node.content.size) return
    if (at < source) before = at
    else after ??= at
  })
  return before ?? after
}

export function placeInMargin(
  state: EditorState,
  source: number,
  side: MarginSide | null,
  target?: number,
  point?: MarginPoint,
): Transaction | null {
  const node = state.doc.nodeAt(source)
  if (!node || state.doc.resolve(source).depth !== 0 || !isMarginVisual(node)) return null
  const old = marginPlacement(node)
  if (!side) {
    if (!old) return null
    return closeHistory(state.tr).setNodeMarkup(source, undefined, {
      ...node.attrs,
      marginId: null,
      marginSide: null,
      marginAnchor: null,
      marginArrow: false,
      marginCoordinates: null,
    })
  }
  let at = target
  if (at === undefined && old?.anchor) {
    state.doc.forEach((block, pos) => {
      if (at === undefined && marginAnchorId(block) === old.anchor) at = pos
    })
  }
  at ??= marginDestination(state.doc, source)
  const anchor = at === undefined || state.doc.resolve(at).depth !== 0 ? null : state.doc.nodeAt(at)
  const tr = closeHistory(state.tr)
  let anchorKey = old?.anchor ?? null
  if (anchor && isMarginAnchor(anchor) && at !== undefined) {
    anchorKey = marginAnchorId(anchor) ?? genId()
    if (anchorKey !== marginAnchorId(anchor)) tr.setNodeAttribute(at, "marginId", anchorKey)
  }
  const attrs = {
    ...node.attrs,
    marginId: old?.id ?? genId(),
    marginSide: side,
    marginAnchor: anchorKey,
    marginArrow: old?.arrow ?? false,
    marginCoordinates: marginPoint(point) ?? old?.point ?? null,
  }
  if (!anchor || !isMarginAnchor(anchor) || at === undefined || old?.anchor === anchorKey) {
    return tr.setNodeMarkup(source, undefined, attrs)
  }
  const resolved = state.doc.resolve(at)
  const end = resolved.posAtIndex(marginGroupEnd(state.doc, resolved.index() + 1, anchorKey, node))
  if (source === end) return tr.setNodeMarkup(source, undefined, attrs)
  tr.delete(source, source + node.nodeSize)
  const destination = tr.mapping.map(end)
  tr.insert(destination, node.type.create(attrs, node.content, node.marks))
  if (state.selection.from >= source && state.selection.to <= source + node.nodeSize)
    tr.setSelection(Selection.near(tr.doc.resolve(destination), -1))
  return tr
}

export function toggleMarginArrow(state: EditorState, at: number): Transaction | null {
  const node = state.doc.nodeAt(at)
  const dock = node && marginPlacement(node)
  return dock?.anchor ? closeHistory(state.tr).setNodeAttribute(at, "marginArrow", !dock.arrow) : null
}
