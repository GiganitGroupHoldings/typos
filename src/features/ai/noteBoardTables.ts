import { translate } from "@/app/i18n"
import type { BoardSourcePart } from "@/editor/boardSource"
import { BOARD_COLORS, boardBounds, type BoardData, type BoardEdge, type BoardNode } from "@/features/boards/model"

interface TableRow extends BoardSourcePart {
  table: NonNullable<BoardSourcePart["table"]>
}

interface SourceTable {
  block: number
  label: string
  rows: TableRow[]
  groupColumn?: number
}

export function sourceTables(parts: BoardSourcePart[]): SourceTable[] {
  const tables = new Map<number, SourceTable>()
  let heading = ""
  for (const part of parts) {
    if (part.kind === "heading") heading = part.text
    if (!part.table) continue
    const row: TableRow = { ...part, table: part.table }
    const table = tables.get(row.block)
    if (table) table.rows.push(row)
    else tables.set(row.block, { block: row.block, label: heading, rows: [row] })
  }
  for (const table of tables.values()) {
    const values = table.rows.map((row) => row.table.cells[0])
    if (values.every(Boolean) && new Set(values).size < values.length) table.groupColumn = 0
  }
  return [...tables.values()]
}

export interface TableColumns {
  groupColumn: number
  titleColumn: number
}

export interface BoardSection {
  label: string
  cards: BoardNode[]
}

export function tableSections(
  tables: SourceTable[],
  hints: Map<number, TableColumns>,
  makeCard: (title: string, text: string, row: BoardSourcePart) => BoardNode,
): BoardSection[] {
  return tables.flatMap((table) => {
    const columns = hints.get(table.block)
    const groupColumn = table.groupColumn ?? columns?.groupColumn ?? -1
    const titleColumn = columns?.titleColumn ?? (groupColumn === 0 ? 1 : 0)
    const sections = new Map<string, BoardSection>()
    const defaultLabel = table.label || (tables.length === 1 ? translate("Таблица") : translate("Таблица {0}", tables.indexOf(table) + 1))
    for (const row of table.rows) {
      const { cells, columns } = row.table
      const group = cells[groupColumn] || defaultLabel
      const named =
        cells[titleColumn] && titleColumn !== groupColumn ? titleColumn : cells.findIndex((cell, i) => cell && i !== groupColumn)
      const title = cells[named] || group
      const details = cells.filter((cell, i) => cell && i !== groupColumn && i !== named)
      const text = cells
        .flatMap((cell, i) => {
          if (!cell || i === groupColumn || i === named) return []
          return [details.length > 1 && columns[i] ? `**${columns[i]}** ${cell}` : cell]
        })
        .join("\n")
      const card = makeCard(title, text, row)
      const section = sections.get(group)
      if (section) section.cards.push(card)
      else sections.set(group, { label: group, cards: [card] })
    }
    return [...sections.values()]
  })
}

const FRAME_PAD = 24
const COLUMN_GAP = 60
const ARROW_ROOM = 136
const CARD_GAP = 14

/** Два ряда смотрят на общий заголовок. Стрелки проходят в свободном промежутке между ними. */
export function placeBoardSections(header: BoardNode, sections: BoardSection[], appendix: BoardData): BoardData {
  const nodes: BoardNode[] = [header]
  const edges: BoardEdge[] = []
  const rows = [sections.slice(0, Math.ceil(sections.length / 2)), sections.slice(Math.ceil(sections.length / 2))]
  const width = Math.max(...sections.flatMap(({ cards }) => cards.map((card) => card.width)), 320) + FRAME_PAD * 2
  header.x = -header.width / 2
  for (const [row, sections] of rows.entries()) {
    if (!sections.length) continue
    const height =
      Math.max(...sections.map(({ cards }) => cards.reduce((sum, card) => sum + card.height + CARD_GAP, -CARD_GAP))) + FRAME_PAD * 2
    const rowWidth = sections.length * (width + COLUMN_GAP) - COLUMN_GAP
    const y = row === 0 ? -height - ARROW_ROOM : header.height + ARROW_ROOM
    for (const [column, { label, cards }] of sections.entries()) {
      const x = column * (width + COLUMN_GAP) - rowWidth / 2
      const index = row * rows[0].length + column
      const id = `section-${index}`
      nodes.push({ id, type: "group", label, color: BOARD_COLORS[index % BOARD_COLORS.length], x, y, width, height })
      let cardY = y + FRAME_PAD
      for (const card of cards) {
        nodes.push({ ...card, x: x + (width - card.width) / 2, y: cardY })
        cardY += card.height + CARD_GAP
      }
      edges.push({
        id: `section-edge-${index}`,
        fromNode: header.id,
        toNode: id,
        fromSide: row === 0 ? "top" : "bottom",
        toSide: row === 0 ? "bottom" : "top",
        toEnd: "arrow",
      })
    }
  }
  const appendixBounds = boardBounds(appendix.nodes)
  if (appendixBounds) {
    const bounds = boardBounds(nodes)!
    const dx = -appendixBounds.x - appendixBounds.width / 2
    const dy = bounds.y + bounds.height + COLUMN_GAP + FRAME_PAD - appendixBounds.y
    nodes.push(...appendix.nodes.map((node) => ({ ...node, x: node.x + dx, y: node.y + dy })))
    edges.push(...appendix.edges)
  }
  return { nodes, edges }
}
