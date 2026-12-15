import { Schema } from "@tiptap/pm/model"
import { tableNodes } from "@tiptap/pm/tables"
import { expect, it } from "vitest"
import { findSourceBlock, noteBoardParts } from "./boardSource"

const schema = new Schema({
  nodes: {
    ...Object.fromEntries(
      Object.entries(tableNodes({ tableGroup: "block", cellContent: "paragraph+", cellAttributes: {} })).map(([name, spec]) => [
        { table: "table", table_row: "tableRow", table_cell: "tableCell", table_header: "tableHeader" }[name] ?? name,
        {
          ...spec,
          content: spec.content
            ?.replaceAll("table_row", "tableRow")
            .replaceAll("table_cell", "tableCell")
            .replaceAll("table_header", "tableHeader"),
        },
      ]),
    ),
    doc: { content: "block+" },
    heading: { content: "text*", group: "block", attrs: { level: { default: 1 } } },
    paragraph: { content: "text*", group: "block" },
    bulletList: { content: "listItem+", group: "block" },
    listItem: { content: "paragraph+" },
    text: {},
  },
})

it("передаёт ячейки с заголовками столбцов и идентификаторами строк, учитывает объединение и выделение", () => {
  const cell = (text: string, type = "tableCell", rowspan = 1) =>
    schema.node(type, { rowspan }, schema.node("paragraph", null, schema.text(text)))
  const table = schema.node("table", null, [
    schema.node("tableRow", null, [cell("Группа", "tableHeader"), cell("Название", "tableHeader"), cell("Описание", "tableHeader")]),
    schema.node("tableRow", null, [cell("Общая", "tableCell", 2), cell("Первая"), cell("Детали первой")]),
    schema.node("tableRow", null, [cell("Вторая"), cell("Детали второй")]),
    schema.node("tableRow", null, [cell("Другая"), cell("Третья"), cell("Детали третьей")]),
  ])
  const doc = schema.node("doc", null, [schema.node("heading", null, schema.text("Заголовок")), table])
  const parts = noteBoardParts(doc)
  expect(parts.map(({ id, table }) => [id, table?.cells])).toEqual([
    [1, ["Общая", "Первая", "Детали первой"]],
    [2, ["Общая", "Вторая", "Детали второй"]],
    [3, ["Другая", "Третья", "Детали третьей"]],
  ])
  expect(parts[0].table?.columns).toEqual(["Группа", "Название", "Описание"])
  expect(parts[1].quote).toBe("Вторая")
  expect(findSourceBlock(doc, parts[1].block, parts[1].quote)).toBe(doc.child(0).nodeSize)
  let from = 0
  doc.descendants((node, pos) => {
    if (node.isText && node.text === "Детали третьей") from = pos
  })
  expect(noteBoardParts(doc, from, from + "Детали".length).map((part) => part.table?.cells)).toEqual([["", "", "Детали"]])
})

it("отделяет пункты списка и сохраняет заголовок раздела", () => {
  const para = (text: string) => schema.node("paragraph", null, schema.text(text))
  const doc = schema.node("doc", null, [
    schema.node("heading", null, schema.text("Конспект")),
    schema.node("heading", { level: 2 }, schema.text("Раздел")),
    schema.node("bulletList", null, [schema.node("listItem", null, para("А")), schema.node("listItem", null, para("Б"))]),
  ])
  expect(noteBoardParts(doc).map(({ text, kind, level }) => [text, kind, level])).toEqual([
    ["Раздел", "heading", 2],
    ["А", "listItem", undefined],
    ["Б", "listItem", undefined],
  ])
})

it("отличает заголовок от материала и находит цитату после перестановки блоков", () => {
  const title = schema.node("heading", null, schema.text("Заголовок"))
  const body = schema.node("paragraph", null, schema.text("План → черновик → проверка"))
  const doc = schema.node("doc", null, [title, body])
  expect(noteBoardParts(schema.node("doc", null, [schema.node("heading")]))).toEqual([])
  const [source] = noteBoardParts(doc)
  expect(source).toMatchObject({ id: 1, block: 1, text: body.textContent })
  const updated = schema.node("doc", null, [title, schema.node("paragraph", null, schema.text("Введение")), body])
  expect(findSourceBlock(updated, source.block, source.quote)).toBe(updated.child(0).nodeSize + updated.child(1).nodeSize)
  expect(findSourceBlock(updated, source.block, "другая цитата")).toBeUndefined()
})

it("передаёт короткую цепочку из первой строки, если это весь конспект", () => {
  const text = "План → черновик → проверка"
  const doc = schema.node("doc", null, [schema.node("heading", null, schema.text(text))])
  expect(noteBoardParts(doc)).toEqual([{ id: 1, text, block: 0, quote: text }])
})

it("использует выделение без текста соседних блоков", () => {
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, schema.text("Альфа, бета и гамма")),
    schema.node("paragraph", null, schema.text("Дельта")),
  ])
  expect(noteBoardParts(doc, 8, 12).map((part) => part.text)).toEqual(["бета"])
})
