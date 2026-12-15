import type { Node } from "@tiptap/pm/model"

const PART_LIMIT = 2700

export interface BoardSourcePart {
  id: number
  text: string
  block: number
  quote: string
  kind?: "heading" | "listItem"
  level?: number
  label?: string
  table?: { columns: string[]; cells: string[] }
}

const normalizeQuote = (text: string) => text.replace(/\s+/g, " ").trim()

function sourceText(node: Node, from: number, to: number): string {
  return node.textBetween(from, to, "\n", (leaf) => {
    const latex: unknown = leaf.attrs.latex
    return typeof latex === "string" ? `$${latex}$` : ""
  })
}

export function noteBoardParts(doc: Node, from = 0, to = doc.content.size): BoardSourcePart[] {
  const parts: BoardSourcePart[] = []
  const wholeNote = from === 0 && to === doc.content.size
  const title = doc.firstChild?.type.name === "heading" && doc.firstChild.attrs.level === 1 ? doc.firstChild : null
  const positionText = (node: Node, offset: number) => {
    const start = Math.max(0, from - offset - 1)
    const end = Math.min(node.content.size, to - offset - 1)
    return end > start ? sourceText(node, start, end).trim() : ""
  }
  const add = (part: Omit<BoardSourcePart, "id">) => parts.push({ id: parts.length + 1, ...part })
  doc.forEach((node, offset, block) => {
    if (offset + node.nodeSize <= from || offset >= to) return
    if (wholeNote && block === 0 && title) return
    if (node.type.name === "table") {
      const columns: string[] = []
      const spans: { until: number; text: string }[] = []
      const rows: { cells: string[]; quote: string }[] = []
      node.forEach((row, rowOffset, rowIndex) => {
        let header = rowIndex === 0 && row.childCount > 0
        row.forEach((cell) => (header &&= cell.type.name === "tableHeader"))
        const carried = spans.map((span) => (span.until > rowIndex ? span.text : ""))
        const cells: string[] = []
        let column = 0
        let quote = ""
        row.forEach((cell, cellOffset) => {
          while (spans[column]?.until > rowIndex) column++
          const text = sourceText(cell, 0, cell.content.size).trim()
          const selected = positionText(cell, offset + rowOffset + cellOffset + 2)
          const colspan = Number(cell.attrs.colspan) || 1
          const rowspan = Number(cell.attrs.rowspan) || 1
          for (let index = 0; index < colspan; index++, column++) {
            if (header) columns[column] = index === 0 ? text : ""
            cells[column] = index === 0 ? selected : ""
            if (rowspan > 1) spans[column] = { until: rowIndex + rowspan, text: header || index > 0 ? "" : text }
          }
          if (!quote && selected) quote = normalizeQuote(selected).slice(0, 100)
        })
        if (header || !quote) return
        rows.push({
          cells: Array.from({ length: Math.max(cells.length, carried.length) }, (_, index) => cells[index] ?? carried[index] ?? ""),
          quote,
        })
      })
      for (const { cells, quote } of rows) add({ block, text: cells.filter(Boolean).join("\n"), quote, table: { columns, cells } })
      if (!rows.length && positionText(node, offset)) {
        const text = positionText(node, offset)
        add({ block, text, quote: normalizeQuote(text).slice(0, 100) })
      }
      return
    }
    if (node.type.name === "bulletList" || node.type.name === "orderedList" || node.type.name === "taskList") {
      node.forEach((item, itemOffset) => {
        const text = positionText(item, offset + itemOffset + 1)
        if (text) add({ block, text, quote: normalizeQuote(text).slice(0, 100), kind: "listItem" })
      })
      return
    }
    const latex: unknown = node.attrs.latex
    let text = typeof latex === "string" ? `$$${latex}$$` : positionText(node, offset)
    const structure =
      node.type.name === "heading"
        ? { kind: "heading" as const, level: Number(node.attrs.level) }
        : node.firstChild?.marks.some((mark) => mark.type.name === "bold") && text.startsWith(node.firstChild.textContent.trim())
          ? { label: node.firstChild.textContent.trim() }
          : {}
    while (text) {
      const before = text.slice(0, PART_LIMIT)
      const boundary = before.search(/\s+\S*$/)
      const size = text.length > PART_LIMIT && boundary > PART_LIMIT / 2 ? boundary : PART_LIMIT
      const part = text.slice(0, size).trim()
      add({ text: part, block, quote: normalizeQuote(part).slice(0, 100), ...structure })
      text = text.slice(size).trimStart()
    }
  })
  // В пустом редакторе первая строка — заголовок, в неё можно ввести короткую цепочку целиком.
  if (!parts.length && wholeNote && title) {
    const text = title.textContent.trim()
    if (text) add({ block: 0, text, quote: normalizeQuote(text).slice(0, 100) })
  }
  return parts
}

/** После правок сначала сверяем исходный блок, затем ищем фрагмент по всему конспекту. */
export function findSourceBlock(doc: Node, block: number, quote: string): number | undefined {
  const matches: number[] = []
  let original: number | undefined
  doc.forEach((node, offset, index) => {
    const latex: unknown = node.attrs.latex
    const text = typeof latex === "string" ? `$$${latex}$$` : sourceText(node, 0, node.content.size)
    if (!normalizeQuote(text).includes(quote)) return
    matches.push(offset)
    if (index === block) original = offset
  })
  return original ?? (matches.length === 1 ? matches[0] : undefined)
}
