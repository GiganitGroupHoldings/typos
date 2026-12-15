import { beforeEach, expect, it, vi } from "vitest"
import type { BoardSourcePart } from "@/editor/boardSource"
import { insideGroup, parseBoard, serializeBoard } from "@/features/boards/model"
import { chat } from "./client"
import { generateNoteBoard, materializeNoteBoard } from "./noteBoard"

vi.mock("./client", async (importOriginal) => ({ ...(await importOriginal<typeof import("./client")>()), chat: vi.fn() }))

beforeEach(() => {
  vi.mocked(chat).mockReset()
})

const ref = { subjectId: "math", noteId: "note" }
const parts = [{ id: 1, text: "Сначала черновик, затем проверка.", block: 2, quote: "Сначала черновик" }]
const plan = {
  status: "ready",
  layout: "flow",
  groups: ["Проверка"],
  cards: [
    { title: "Черновик", text: "", group: null, source: 1 },
    { title: "Проверка", text: "Сверить с условиями", group: 0, source: 1 },
  ],
  edges: [{ from: 0, to: 1, label: "затем" }],
}

it("строит редактируемую схему с рамкой, стрелкой и сохранёнными ссылками на текст", async () => {
  const data = await materializeNoteBoard(JSON.stringify(plan), "Подготовка", parts, ref)
  const saved = parseBoard(serializeBoard("board", data)).data
  const frame = saved.nodes.find((node) => node.type === "group")!
  const card = saved.nodes.find((node) => node.id === "card-1")!
  expect(insideGroup(frame, card)).toBe(true)
  expect(saved.nodes.find((node) => node.id === "card-0")!.x).toBeLessThan(card.x)
  expect(card.note).toEqual({ ...ref, block: 2, quote: "Сначала черновик" })
  expect(saved.nodes.find((node) => node.id === "source")?.note).toEqual(ref)
  expect(saved.edges[0]).toMatchObject({ fromNode: "card-0", toNode: "card-1" })
  expect(saved.edges[0].label).toBeUndefined()
})

it("сохраняет карточку с неверным источником без ссылки на случайный фрагмент", async () => {
  const invalid = { ...plan, cards: [{ ...plan.cards[0], source: 100 }, plan.cards[1]] }
  const board = await materializeNoteBoard(JSON.stringify(invalid), "Тема", parts, ref)
  expect(board.nodes.find((node) => node.id === "card-0")?.note).toEqual(ref)
  await expect(materializeNoteBoard('{"status":"insufficient"}', "Тема", parts, ref)).rejects.toThrow("две связанные мысли")
})

it("принимает JSON в пояснении, строковые индексы и неполные карточки", async () => {
  const input = {
    cards: [{ title: "Черновик", source: "1" }, { title: "Проверка" }, { title: "Публикация" }],
    edges: [{ from: "2", to: "3", label: "затем" }],
  }
  const answer = ["Вот схема:", "", "```json", JSON.stringify(input), "```"].join("\n")
  const board = await materializeNoteBoard(answer, "Тема", parts, ref)
  expect(board.nodes).toHaveLength(4)
  expect(board.edges).toEqual([{ id: "edge-1-2", fromNode: "card-1", toNode: "card-2", toEnd: "arrow" }])
})

it("при двух несвязных ответах делает доску из текста и сохраняет ссылки", async () => {
  vi.mocked(chat).mockResolvedValueOnce("Вот схема без JSON").mockResolvedValueOnce("Не могу")
  const source = [{ ...parts[0], text: "План → Черновик → Проверка" }]
  const result = await generateNoteBoard(
    { baseUrl: "http://localhost", model: "test" },
    "",
    "Тема",
    source,
    ref,
    () => {},
    new AbortController().signal,
  )
  expect(chat).toHaveBeenCalledTimes(2)
  expect(result.fallback).toBe(true)
  expect(result.data.nodes.map((node) => node.text)).toEqual(["### План", "### Черновик", "### Проверка", "# Тема"])
  expect(result.data.nodes[0].note).toEqual({ ...ref, block: 2, quote: "Сначала черновик" })
})

it("учитывает конец длинного конспекта в общем плане", async () => {
  const input = Array.from({ length: 4 }, (_, i) => ({
    id: i + 1,
    text: `${"абзац ".repeat(440)}часть ${i + 1}`,
    block: i,
    quote: `часть ${i + 1}`,
  }))
  vi.mocked(chat)
    .mockResolvedValueOnce('{"points":[{"source":1,"text":"Начало"}]}')
    .mockResolvedValueOnce('{"points":[{"source":4,"text":"Ограничения"}]}')
    .mockResolvedValueOnce(JSON.stringify({ ...plan, cards: [plan.cards[0], { ...plan.cards[1], source: 4 }] }))
  const { data } = await generateNoteBoard(
    { baseUrl: "http://localhost", model: "test" },
    "",
    "Статья",
    input,
    ref,
    () => {},
    new AbortController().signal,
  )
  expect(vi.mocked(chat).mock.calls[2][2][1].content).toContain("Ограничения")
  expect(data.nodes.find((node) => node.id === "card-1")?.note).toEqual({ ...ref, block: 3, quote: "часть 4" })
})

it("переспрашивает модель, если карточка ссылается на фрагмент, которого нет в конспекте", async () => {
  vi.mocked(chat)
    .mockResolvedValueOnce(JSON.stringify({ ...plan, cards: [{ ...plan.cards[0], source: 999 }, plan.cards[1]] }))
    .mockResolvedValueOnce(JSON.stringify(plan))
  const { data, fallback } = await generateNoteBoard(
    { baseUrl: "", model: "test" },
    "",
    "Подготовка",
    parts,
    ref,
    () => {},
    new AbortController().signal,
  )
  expect(chat).toHaveBeenCalledTimes(2)
  expect(fallback).toBe(false)
  expect(data.nodes.find(({ id }) => id === "card-0")?.note?.block).toBe(2)
})

it("укладывает восемь групп таблицы в два ряда и переносит все 25 строк и отдельный блок без сокращений", async () => {
  const rows: BoardSourcePart[] = Array.from({ length: 25 }, (_, i) => {
    const id = i + 1
    const cells = [`Раздел ${Math.min(Math.floor(i / 3), 7) + 1}`, `Позиция ${id}`, `Полное описание ${id}. `.repeat(20).trim()]
    return { id, block: 1, quote: cells[1], text: cells.join("\n"), table: { columns: ["Раздел", "Название", "Описание"], cells } }
  })
  const appendix = { id: 26, block: 2, quote: "Примечание", label: "Примечание", text: "Примечание. \nВсе значения предварительные." }
  const { data } = await generateNoteBoard(
    { baseUrl: "", model: "test" },
    "",
    "Справочник",
    [...rows, appendix],
    ref,
    () => {},
    new AbortController().signal,
  )
  expect(chat).not.toHaveBeenCalled()
  const frames = data.nodes.filter(({ type }) => type === "group")
  const positions = data.nodes.filter(({ id }) => id.startsWith("row-"))
  expect(frames).toHaveLength(8)
  expect(positions).toHaveLength(25)
  expect(frames.slice(0, 4).map(({ x }) => x)).toEqual(frames.slice(4).map(({ x }) => x))
  expect(new Set(frames.map(({ y }) => y)).size).toBe(2)
  for (const row of rows) {
    const node = positions.find(({ id }) => id === `row-${row.id}`)!
    expect(node.text).toBe(`### ${row.table!.cells[1]}\n${row.table!.cells[2]}`)
    expect(frames.filter((frame) => insideGroup(frame, node)).map(({ label }) => label)).toEqual([row.table!.cells[0]])
  }
  expect(data.edges).toHaveLength(8)
  expect(data.edges.every(({ fromNode, toNode, label }) => fromNode === "source" && frames.some(({ id }) => toNode === id) && !label)).toBe(
    true,
  )
  expect(data.nodes.find(({ text }) => text?.includes("предварительные"))).toMatchObject({
    text: "### Примечание\nВсе значения предварительные.",
  })
})

it("использует подсказку модели о столбцах, но переносит все строки смешанного конспекта из источника", async () => {
  const rows = ["А", "Б"].map((title, i) => {
    const cells = [title, `Описание ${title}`, "Архив"]
    return { id: i + 2, block: 2, quote: title, text: cells.join("\n"), table: { columns: ["Имя", "Описание", "Папка"], cells } }
  })
  vi.mocked(chat).mockResolvedValueOnce(
    '{"status":"ready","groups":[],"cards":[{"title":"Порядок","text":"Сортировка по алфавиту","source":1}],"edges":[],"tables":[{"block":2,"titleColumn":0,"groupColumn":2}]}',
  )
  const { data } = await generateNoteBoard(
    { baseUrl: "", model: "test" },
    "",
    "Архив",
    [{ ...parts[0], text: "Записи отсортированы по алфавиту" }, ...rows],
    ref,
    () => {},
    new AbortController().signal,
  )
  expect(vi.mocked(chat).mock.calls[0][2][1].content).toContain('"cells":["А","Описание А","Архив"]')
  expect(data.nodes.find(({ type }) => type === "group")?.label).toBe("Архив")
  expect(data.nodes.filter(({ id }) => id.startsWith("row-")).map(({ text }) => text)).toEqual(["### А\nОписание А", "### Б\nОписание Б"])
  expect(data.nodes.find(({ id }) => id === "card-0")?.text).toBe("### Порядок\nСортировка по алфавиту")
})

it("возвращает пропущенные пункты списка и сохраняет их исходный текст и порядок", async () => {
  const source: BoardSourcePart[] = [
    { id: 1, text: "Состав работ", block: 3, quote: "Состав работ", kind: "heading", level: 2 },
    ...["Первый", "Второй", "Третий"].map((text, index) => ({ id: index + 2, text, block: 4, quote: text, kind: "listItem" as const })),
  ]
  const board = await materializeNoteBoard(
    '{"cards":[{"title":"Три","source":4},{"title":"Один","source":2}],"layout":"groups"}',
    "Работы",
    source,
    ref,
  )
  const frame = board.nodes.find(({ type }) => type === "group")!
  expect(frame.label).toBe("Состав работ")
  expect(board.nodes.filter((node) => node.type === "text" && insideGroup(frame, node)).map(({ text }) => text)).toEqual([
    "### Первый",
    "### Второй",
    "### Третий",
  ])
  expect(board.edges).toHaveLength(1)
})
