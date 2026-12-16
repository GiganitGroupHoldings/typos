import { Editor } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { expect, it } from "vitest"
import { buildExtensions } from "@/editor/extensions"
import { MARGIN_GAP, marginCoordinates, marginPosition, marginRail, marginWidths, stackMarginBlocks } from "./marginGeometry"
import { marginAnchorId, marginGroupEnd, marginPlacement, placeInMargin, toggleMarginArrow } from "./marginModel"

const mount = (content: string, margins = true) =>
  new Editor({ extensions: buildExtensions({ margins }), content, contentType: "markdown" })

function find(editor: Editor, match: (node: PMNode) => boolean) {
  let result: { at: number; node: PMNode } | undefined
  editor.state.doc.forEach((node, at) => {
    if (!result && match(node)) result = { at, node }
  })
  if (!result) throw new Error("Блок не найден")
  return result
}

it("сохраняет поле, стрелку, якорь и Markdown таблицы, в том числе в режиме чтения", () => {
  const editor = mount("# Связанный **заголовок**\n\nПояснение\n\n| A | B |\n| - | - |\n| a | b |\n\nПосле")
  const table = () => find(editor, (node) => node.type.name === "table")
  editor.view.dispatch(placeInMargin(editor.state, table().at, "right", 0)!)
  editor.view.dispatch(toggleMarginArrow(editor.state, table().at)!)
  const body = editor.getMarkdown()
  expect(body).toContain("# Связанный **заголовок**")
  expect(body).toMatch(/\| a +\| b +\|/)

  const reader = mount(body, false)
  const restored = find(reader, (node) => node.type.name === "table")
  expect(marginPlacement(restored.node)).toMatchObject({
    side: "right",
    arrow: true,
    anchor: marginAnchorId(reader.state.doc.firstChild!),
    point: null,
  })
  expect(restored.node.textContent).toBe("ABab")
  expect(reader.getMarkdown()).toBe(body)
  expect(reader.state.doc.textContent).not.toContain("typos:margin")
  reader.destroy()
  editor.destroy()
})

it("сохраняет свободную позицию после открытия конспекта и не срывает стрелку при перемещении рядом с тем же абзацем", () => {
  const editor = mount("Начало\n\nАбзац\n\n```html\n<div>Схема</div>\n```")
  const widget = () => find(editor, (node) => node.type.name === "codeBlock")
  const anchor = find(editor, (node) => node.textContent === "Абзац").at
  editor.view.dispatch(placeInMargin(editor.state, widget().at, "right", anchor, { x: 275, y: 143 })!)
  editor.view.dispatch(toggleMarginArrow(editor.state, widget().at)!)
  const old = marginPlacement(widget().node)
  editor.view.dispatch(placeInMargin(editor.state, widget().at, "right", anchor, { x: 720, y: 522 })!)
  expect(marginPlacement(widget().node)).toEqual({ ...old, point: { x: 720, y: 522 } })

  const saved = editor.getMarkdown()
  expect(saved).toContain("arrow at=720,522")
  const reloaded = mount(saved)
  expect(marginPlacement(find(reloaded, (node) => node.type.name === "codeBlock").node)).toEqual(marginPlacement(widget().node))
  reloaded.destroy()
  editor.destroy()
})

it("перемещает только визуализацию, оставляет её под выбранным абзацем на узких экранах и позволяет отменить перенос", () => {
  const body = "Первый\n\nВторой\n\n```html\n<div>график</div>\n```\n\nТретий"
  const editor = mount(body)
  expect(placeInMargin(editor.state, 0, "left")).toBeNull()
  const widget = () => find(editor, (node) => node.type.name === "codeBlock")
  editor.view.dispatch(placeInMargin(editor.state, widget().at, "left", 0)!)
  expect(editor.state.doc.child(1).type.name).toBe("codeBlock")
  const before = marginPlacement(widget().node)?.anchor
  expect(marginGroupEnd(editor.state.doc, 1, before ?? null)).toBe(2)
  editor.view.dispatch(editor.state.tr.insertText("Новый ", 1))
  expect(marginAnchorId(editor.state.doc.firstChild!)).toBe(before)
  editor.view.dispatch(placeInMargin(editor.state, widget().at, "right")!)
  expect(marginPlacement(widget().node)).toMatchObject({ side: "right", anchor: before })
  expect(editor.commands.undo()).toBe(true)
  expect(marginPlacement(widget().node)).toMatchObject({ side: "left", anchor: before })
  editor.view.dispatch(placeInMargin(editor.state, widget().at, null)!)
  expect(marginPlacement(widget().node)).toBeNull()
  editor.destroy()
})

it("сохраняет исходник виджета с HTML-комментариями и не размножает якорь при делении абзаца", () => {
  const body = "Первая вторая\n\n```html\n<!-- Авторский комментарий -->\n<svg><path d='M0 0 L5 5' /></svg>\n```\n\nПосле"
  const editor = mount(body)
  const widget = () => find(editor, (node) => node.type.name === "codeBlock")
  editor.view.dispatch(placeInMargin(editor.state, widget().at, "left", 0)!)
  const anchor = marginAnchorId(editor.state.doc.firstChild!)
  editor.view.dispatch(editor.state.tr.split(7))
  expect(marginAnchorId(editor.state.doc.child(0))).toBe(anchor)
  expect(marginAnchorId(editor.state.doc.child(1))).toBeNull()

  const opened = mount(editor.getMarkdown())
  expect(find(opened, (node) => node.type.name === "codeBlock").node.textContent).toBe(widget().node.textContent)
  opened.destroy()
  editor.destroy()
})

it("складывает высокие виджеты без наложения на той же стороне и не сдвигает противоположную", () => {
  const arranged = stackMarginBlocks([
    { side: "right", top: 45, height: 100 },
    { side: "left", top: 10, height: 1240 },
    { side: "left", top: 40, height: 100 },
  ])
  expect(arranged.map(({ side, top }) => [side, top])).toEqual([
    ["left", 10],
    ["left", 1266],
    ["right", 45],
  ])
  expect(marginWidths(new DOMRect(0, 0, 1200, 600), new DOMRect(310, 0, 580, 600))).toEqual({ left: 234, right: 180 })
  expect(marginWidths(new DOMRect(0, 0, 1100, 600), new DOMRect(260, 0, 580, 600))).toEqual({ left: 184, right: 0 })
  expect(marginWidths(new DOMRect(0, 0, 700, 600), new DOMRect(60, 0, 580, 600))).toEqual({ left: 0, right: 0 })
})

it("даёт независимо двигать карточку по обеим осям и не впускает её в колонку текста", () => {
  const left = marginRail("left", 290, 580)
  expect(left.travel).toBeGreaterThan(0)
  const first = marginCoordinates(left.left + 10, 112, left)
  const second = marginCoordinates(left.left + 42, 347, left)
  expect(marginPosition(first, left)).toEqual({ x: left.left + 10, y: 112 })
  expect(marginPosition(second, left)).toEqual({ x: left.left + 42, y: 347 })

  expect(marginPosition(marginCoordinates(20, -40, left), left)).toEqual({ x: -MARGIN_GAP - left.width, y: 0 })
  const right = marginRail("right", 530, 580)
  expect(marginPosition(marginCoordinates(590, 2000, right), right)).toEqual({ x: 580 + MARGIN_GAP, y: 2000 })
  expect(right.width).toBeGreaterThan(left.width)
})
