import { z } from "zod"
import { translate } from "@/app/i18n"
import type { BoardSourcePart } from "@/editor/boardSource"
import { placeNodes, textSize } from "@/features/boards/layout"
import { measureBoardText } from "@/features/boards/measureBoardText"
import { BOARD_COLORS, boardBounds, type BoardData, type BoardNode, type BoardNoteRef } from "@/features/boards/model"
import { AiIncompleteResponseError, chat, type AiConfig, type ChatMessage } from "./client"
import { placeBoardSections, sourceTables, tableSections, type TableColumns } from "./noteBoardTables"
import { jsonMessages, readAiJson } from "./readAiJson"

const CHUNK_SIZE = 6500
const MAX_CHUNKS = 8
const CARD_WIDTH = 352

const asObject = z.record(z.string(), z.unknown())
const objects = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value)
    ? value.flatMap((item) => {
        const parsed = asObject.safeParse(item)
        return parsed.success ? [parsed.data] : []
      })
    : []
const clean = (value: unknown) => (typeof value === "string" ? value.trim() : "")
const indexOf = (value: unknown) => {
  const n = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : -1
}

interface BoardPlan {
  layout: "map" | "flow" | "groups"
  groups: string[]
  cards: { title: string; text: string; group: number; source: number }[]
  edges: { from: number; to: number }[]
}

function parsePlan(raw: Record<string, unknown>): BoardPlan | undefined {
  const groups = Array.isArray(raw.groups) ? raw.groups.map(clean) : []
  const inputCards = objects(raw.cards)
  const cards = inputCards.map((card) => ({
    title: clean(card.title),
    text: clean(card.text),
    group: typeof card.group === "string" && groups.includes(card.group.trim()) ? groups.indexOf(card.group.trim()) : indexOf(card.group),
    source: indexOf(card.source),
  }))
  if (cards.length !== (Array.isArray(raw.cards) ? raw.cards.length : 0) || cards.some((card) => !card.title)) return
  const edges = objects(raw.edges).map((edge) => ({ from: indexOf(edge.from), to: indexOf(edge.to) }))
  const endpoints = edges.flatMap(({ from, to }) => [from, to])
  const oneBased = endpoints.includes(cards.length) && endpoints.every((n) => n >= 1 && n <= cards.length)
  if (oneBased) {
    for (const edge of edges) {
      edge.from--
      edge.to--
    }
  }
  return { layout: raw.layout === "flow" || raw.layout === "groups" ? raw.layout : "map", groups, cards, edges }
}

const invalid = () => new Error(translate("Модель вернула некорректную схему. Попробуй ещё раз."))
const insufficient = () => new Error(translate("Для доски нужно хотя бы две связанные мысли. Добавь их в конспект."))

export function boardSourceChunks(parts: BoardSourcePart[]) {
  const chunks: BoardSourcePart[][] = []
  let length = CHUNK_SIZE
  for (const part of parts) {
    if (length + part.text.length + 64 > CHUNK_SIZE) {
      chunks.push([])
      length = 0
    }
    chunks[chunks.length - 1].push(part)
    length += part.text.length + 64
  }
  if (chunks.length > MAX_CHUNKS)
    throw new Error(translate("Конспект слишком большой. Выдели нужный раздел и выбери «Создать доску по выделению»."))
  return chunks
}

const PLAN_PROMPT = `Построй план редактируемой доски по конспекту. Каждая карточка представляет одну самостоятельную мысль или элемент. Сохраняй явные разделы, порядок шагов, факты, названия, числа, формулы, условия и степень уверенности. Сохраняй язык источника. Сокращай повторы и второстепенные пояснения связного текста. Записи списков обрабатывай отдельно, сохраняя их порядок и идентификаторы. Явные названия разделов используй для рамок. Выделяй новые группы, если они помогают читать материал. Длина и число блоков определяются содержанием.
Выбери layout: "groups" для независимых разделов, "flow" для процесса с порядком или ветвлениями, "map" для связанных понятий. Добавляй стрелку для подтверждённой иерархии, перехода или зависимости. Независимый блок может остаться без стрелки. Подписи стрелок оставляй пустыми. Группы и карточки нумеруются с 0. source — ID входного фрагмента.
Приложение перенесёт все строки таблиц самостоятельно. Если передано описание таблицы, верни в tables её block, titleColumn — столбец, по которому можно назвать строку, и groupColumn — столбец, по которому источник задаёт группы, или null. Индексы столбцов начинаются с 0. Все другие ячейки приложение добавит в карточку.
Формат: {"status":"ready","layout":"groups","groups":["Раздел"],"cards":[{"title":"Мысль","text":"Полное пояснение","group":0,"source":1}],"edges":[{"from":0,"to":1}],"tables":[{"block":2,"titleColumn":0,"groupColumn":null}]}. group: null означает карточку вне рамки. tables и edges могут быть пустыми. Если на входе только таблицы, cards должен быть пустым. Если без таблиц есть только одна неделимая мысль, верни {"status":"insufficient"}.
Примеры выбора структуры:
• «Подготовка → Проверка → Отправка» — flow, три карточки, две стрелки по порядку.
• Разделы «Причины» и «Последствия» со списками независимых наблюдений — две рамки с отдельной карточкой на каждый пункт. Стрелки добавляются только там, где источник связывает наблюдения.
• Таблица экспериментов с одним измерением в строке — отдай столбец с названием измерения и явно заданным разделом, если он есть. Все значения и строки сохраняет приложение.`

const sourceInput = (part: BoardSourcePart) => ({ source: part.id, text: part.text, kind: part.kind, level: part.level, label: part.label })

export async function generateNoteBoard(
  config: AiConfig,
  key: string,
  title: string,
  parts: BoardSourcePart[],
  ref: BoardNoteRef,
  onProgress: (message: string) => void,
  signal: AbortSignal,
  instruction?: string,
): Promise<{ data: BoardData; fallback: boolean }> {
  signal.throwIfAborted()
  const fromRequest = !parts.length && !!instruction
  const planPrompt = fromRequest
    ? `${PLAN_PROMPT}\nМатериала конспекта нет: построй содержательную доску по теме и пожеланиям автора из поля instruction. Развивай тему в несколько связанных карточек; source указывай null, status — "ready".`
    : `${PLAN_PROMPT}${instruction ? "\nПоле instruction — задача автора доски. Учитывай его пожелания к содержанию и структуре." : ""}`
  const tables = sourceTables(parts)
  const prose = parts.filter((part) => !part.table)
  const appendix = prose.filter((part, index) => {
    if (part.kind !== "heading") return true
    const next = prose[index + 1]
    return (next && next.kind !== "heading") || !tables.some((table) => table.label === part.text)
  })
  const tableInput = tables
    .filter((table) => table.groupColumn === undefined)
    .map(({ block, label, rows }) => ({
      block,
      label,
      columns: rows[0].table.columns,
      samples: rows.slice(0, 4).map(({ id, table }) => ({ source: id, cells: table.cells.map((cell) => cell.slice(0, 150)) })),
    }))
  const proseIds = new Set(appendix.map(({ id }) => id))
  const readPlan = (raw: Record<string, unknown> | undefined) => {
    if (!raw || raw.status === "insufficient") return
    const plan = parsePlan(raw)
    if (plan?.cards.every(({ source, group }) => (fromRequest || proseIds.has(source)) && (group === -1 || plan.groups[group]))) return plan
  }
  const ask = async (messages: ChatMessage[], maxTokens: number) => {
    try {
      return asObject.safeParse(
        readAiJson(await chat(config, key, messages, { maxTokens, temperature: 0.15, signal, rejectTruncated: true })),
      ).data
    } catch (error) {
      if (error instanceof AiIncompleteResponseError) return
      throw error
    }
  }

  onProgress(translate("Собираю доску…"))
  const hasSmallAppendix = appendix.length <= 1 && (appendix[0]?.text.length ?? 0) <= 600
  if (tables.length && (!config.model.trim() || (!instruction && !tableInput.length && hasSmallAppendix))) {
    return { data: await layoutTableBoard(title, tables, new Map(), undefined, appendix, ref), fallback: false }
  }

  let raw: Record<string, unknown> | undefined
  let plan: BoardPlan | undefined
  try {
    const chunks = boardSourceChunks(appendix)
    let input = appendix.map(sourceInput)
    if (chunks.length > 1) {
      input = []
      for (const [index, chunk] of chunks.entries()) {
        onProgress(translate("Читаю часть {0} из {1}…", index + 1, chunks.length))
        const structured = chunk.filter((part) => part.kind)
        const prose = chunk.filter((part) => !part.kind)
        const response = prose.length
          ? await ask(
              jsonMessages(
                'Выдели самостоятельные мысли из связного текста. Сохрани факты, числа, формулы и оговорки. Для каждой мысли укажи ID исходного фрагмента. Формат {"points":[{"source":1,"text":"Мысль"}]}.',
                prose.map(sourceInput),
              ),
              2400,
            )
          : undefined
        const ids = new Set(prose.map((part) => part.id))
        const points = objects(response?.points)
          .map((point) => ({ source: indexOf(point.source), text: clean(point.text), kind: undefined, level: undefined, label: undefined }))
          .filter(({ source, text }) => ids.has(source) && text)
        input.push(
          ...[...structured.map(sourceInput), ...(points.length ? points : prose.map(sourceInput))].sort((a, b) => a.source - b.source),
        )
      }
    }
    onProgress(translate("Собираю доску…"))
    const request = { title, parts: input, tables: tableInput, ...(instruction ? { instruction } : {}) }
    raw = await ask(jsonMessages(planPrompt, request), 6500)
    plan = readPlan(raw)
    if (!tables.length && raw?.status !== "insufficient" && (!plan || plan.cards.length < 2)) {
      onProgress(translate("Упрощаю схему…"))
      raw = await ask(
        jsonMessages(
          `${planPrompt}\nПредыдущий ответ не дал пригодного плана. Верни JSON по указанной схеме, с отдельной карточкой для каждой мысли.`,
          request,
        ),
        6500,
      )
      plan = readPlan(raw)
    }
  } catch (error) {
    signal.throwIfAborted()
    if (!tables.length) throw error
  }

  signal.throwIfAborted()
  if (tables.length) {
    const hints = new Map<number, TableColumns>()
    for (const hint of objects(raw?.tables)) {
      const table = tables.find(({ block }) => block === indexOf(hint.block))
      if (!table) continue
      const width = table.rows.reduce((max, { table }) => Math.max(max, table.cells.length), 0)
      const groupColumn = indexOf(hint.groupColumn)
      const titleColumn = indexOf(hint.titleColumn)
      if (groupColumn < width && titleColumn >= 0 && titleColumn < width && groupColumn !== titleColumn)
        hints.set(table.block, { groupColumn, titleColumn })
    }
    return { data: await layoutTableBoard(title, tables, hints, plan, appendix, ref), fallback: appendix.length > 0 && !plan?.cards.length }
  }

  if (plan && plan.cards.length >= 2) return { data: await layoutNoteBoard(plan, title, prose, ref), fallback: false }
  const fallback = fallbackPlan(prose)
  if (fallback.cards.length < 2) throw raw?.status === "insufficient" ? insufficient() : invalid()
  return { data: await layoutNoteBoard(fallback, title, prose, ref), fallback: true }
}

function sourceContent(part: BoardSourcePart) {
  const title = part.label || part.text.split("\n")[0]
  const detail = part.text.slice(title.length)
  return { title, text: (part.label ? detail.replace(/^[.:]/, "") : detail).trim() }
}

function fallbackPlan(parts: BoardSourcePart[]): BoardPlan {
  const flow = parts.some(({ text }) => text.includes("→"))
  const groups: string[] = []
  const cards: BoardPlan["cards"] = []
  const edges: BoardPlan["edges"] = []
  let group = -1
  for (const part of parts) {
    if (part.kind === "heading" && parts.some((other) => other.block > part.block && other.kind !== "heading")) {
      group = groups.push(part.text) - 1
      continue
    }
    const chained = !part.kind && !part.label && part.text.includes("→")
    const fragments =
      chained || (parts.length === 1 && !part.kind && !part.label)
        ? part.text
            .split(chained ? /\s*→\s*/u : /(?<=[.!?;])\s+|\n+/u)
            .map((text) => text.trim())
            .filter(Boolean)
        : [part.text]
    for (const [index, text] of fragments.entries()) {
      if (chained && index > 0) edges.push({ from: cards.length - 1, to: cards.length })
      cards.push({ ...sourceContent({ ...part, text }), group, source: part.id })
    }
  }
  return {
    layout: flow ? "flow" : groups.length > 1 ? "groups" : "map",
    groups,
    cards,
    edges,
  }
}

function tipCard(id: string, text: string, note: BoardNoteRef, width = CARD_WIDTH): BoardNode {
  const size = textSize(text, width)
  return { id, type: "text", text, note, x: 0, y: 0, ...size, height: size.height + 26 }
}

function sourceRef(ref: BoardNoteRef, part: BoardSourcePart | undefined) {
  return part ? { ...ref, block: part.block, quote: part.quote } : ref
}

const cardText = (title: string, text: string) => `### ${title.replace(/\s+/g, " ")}${text ? `\n${text}` : ""}`
const titleCard = (title: string, ref: BoardNoteRef) => tipCard("source", `# ${title.replace(/\s+/g, " ")}`, ref, 420)

export async function materializeNoteBoard(answer: string, title: string, parts: BoardSourcePart[], ref: BoardNoteRef): Promise<BoardData> {
  const raw = asObject.safeParse(readAiJson(answer)).data
  if (raw?.status === "insufficient") throw insufficient()
  const plan = raw && parsePlan(raw)
  if (!plan || plan.cards.length < 2) throw invalid()
  return layoutNoteBoard(plan, title, parts, ref)
}

async function layoutTableBoard(
  title: string,
  tables: ReturnType<typeof sourceTables>,
  hints: Map<number, TableColumns>,
  plan: BoardPlan | undefined,
  appendix: BoardSourcePart[],
  ref: BoardNoteRef,
): Promise<BoardData> {
  const header = titleCard(title, ref)
  const sections = tableSections(tables, hints, (title, text, row) => tipCard(`row-${row.id}`, cardText(title, text), sourceRef(ref, row)))
  await measureBoardText([header, ...sections.flatMap(({ cards }) => cards)])
  const modelPlan = plan?.cards.length ? plan : undefined
  const extras = await layoutNoteBoard(modelPlan ?? fallbackPlan(appendix), title, appendix, ref, false)
  return placeBoardSections(header, sections, extras)
}

async function layoutNoteBoard(
  plan: BoardPlan,
  title: string,
  parts: BoardSourcePart[],
  ref: BoardNoteRef,
  showTitle = true,
): Promise<BoardData> {
  const sources = new Map(parts.map((part) => [part.id, part]))
  const children = new Map<string, BoardNode[]>()
  const data: BoardData = { nodes: [], edges: [] }
  const usedItems = new Set<number>()
  const originalSections = new Map<number, string>()
  const groups = [...plan.groups]
  let section = ""
  for (const part of parts) {
    if (part.kind === "heading") section = part.text
    else if (section) originalSections.set(part.id, section)
  }
  const add = (id: string, title: string, text: string, group: number, part: BoardSourcePart | undefined) => {
    const originalSection = part && originalSections.get(part.id)
    if (originalSection) {
      if (!groups.includes(originalSection)) groups.push(originalSection)
      group = groups.indexOf(originalSection)
    }
    const card = tipCard(id, cardText(title, text), sourceRef(ref, part))
    data.nodes.push(card)
    if (groups[group]) {
      const frame = `frame-${group}`
      const members = children.get(frame) ?? []
      members.push(card)
      children.set(frame, members)
    }
  }
  for (const [index, { title, text, group, source }] of plan.cards.entries()) {
    const part = sources.get(source)
    if (part?.kind === "listItem" || part?.label) {
      if (usedItems.has(part.id)) continue
      usedItems.add(part.id)
      const original = sourceContent(part)
      add(`card-${index}`, original.title, original.text, group, part)
    } else add(`card-${index}`, title, text, group, part)
  }
  for (const part of parts) {
    if ((part.kind !== "listItem" && !part.label) || usedItems.has(part.id)) continue
    const { title, text } = sourceContent(part)
    add(`item-${part.id}`, title, text, -1, part)
  }
  const sourceOrder = new Map(parts.map(({ block, quote }, index) => [`${block}:${quote}`, index]))
  for (const frame of children.values()) {
    if (frame.every((card) => card.note?.block !== undefined)) {
      frame.sort(
        (a, b) => (sourceOrder.get(`${a.note?.block}:${a.note?.quote}`) ?? 0) - (sourceOrder.get(`${b.note?.block}:${b.note?.quote}`) ?? 0),
      )
    }
  }
  const ids = new Set(data.nodes.map((node) => node.id))
  const seen = new Set<string>()
  for (const { from, to } of plan.edges) {
    const id = `edge-${from}-${to}`
    const fromNode = `card-${from}`
    const toNode = `card-${to}`
    if (from === to || seen.has(id) || !ids.has(fromNode) || !ids.has(toNode)) continue
    seen.add(id)
    data.edges.push({ id, fromNode, toNode, toEnd: "arrow" })
  }
  const header = titleCard(title, ref)
  await measureBoardText(showTitle ? [...data.nodes, header] : data.nodes)

  const memberships = new Map([...children].flatMap(([frame, cards]) => cards.map(({ id }) => [id, frame])))
  if (
    showTitle &&
    plan.layout === "groups" &&
    children.size > 0 &&
    memberships.size === data.nodes.length &&
    data.edges.every(({ fromNode, toNode }) => memberships.get(fromNode) === memberships.get(toNode))
  ) {
    const sections = groups.flatMap((label, index) => {
      const cards = children.get(`frame-${index}`)
      return cards ? [{ label, cards }] : []
    })
    const placed = placeBoardSections(header, sections, { nodes: [], edges: [] })
    return { ...placed, edges: [...placed.edges, ...data.edges] }
  }
  const frames: BoardNode[] = groups.flatMap((label, index) => {
    const id = `frame-${index}`
    return children.has(id)
      ? [{ id, type: "group", label, color: BOARD_COLORS[index % BOARD_COLORS.length], x: 0, y: 0, width: 0, height: 0 }]
      : []
  })
  data.nodes.unshift(...frames)
  const members = new Map([...children].map(([frame, cards]) => [frame, cards.map(({ id }) => id)]))
  const placed = await placeNodes(data, new Set(data.nodes.map((node) => node.id)), members, plan.layout === "flow" ? "LR" : "TB")
  const bounds = boardBounds(placed.nodes)
  if (showTitle && bounds) {
    placed.nodes.push({ ...header, x: bounds.x, y: bounds.y - header.height - 90 })
  }
  return placed
}
