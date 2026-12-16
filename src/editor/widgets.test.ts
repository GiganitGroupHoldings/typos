import { Editor } from "@tiptap/core"
import { expect, it } from "vitest"
import { TOOL_SANDBOX } from "@/features/tools/sandbox"
import { buildExtensions } from "./extensions"
import { queueWidgetEntrance, widgetInsertPos } from "./widgets"

const mount = (options: Parameters<typeof buildExtensions>[0], content: string) => {
  const element = document.createElement("div")
  document.body.append(element)
  const editor = new Editor({ element, extensions: buildExtensions(options), content, contentType: "markdown" })
  return { element, editor }
}

it("```html-блок с виджетами становится iframe в песочнице с CSP", () => {
  const { element, editor } = mount({ widgets: true }, "```html\n<p id='hi'>Привет</p>\n```")
  const block = element.querySelector(".widget-block")
  expect(block).not.toBeNull()
  expect(block?.hasAttribute("data-editing")).toBe(false)
  const frame = block?.querySelector("iframe")
  expect(frame).not.toBeNull()
  expect(frame?.getAttribute("sandbox")).toBe(TOOL_SANDBOX)
  expect(frame?.getAttribute("scrolling")).toBe("no")
  expect(block?.querySelector(".widget-edit")).toBeNull()
  const srcdoc = frame?.getAttribute("srcdoc") ?? ""
  expect(srcdoc).toContain('http-equiv="Content-Security-Policy"')
  expect(srcdoc).toContain("Привет")
  expect(srcdoc.indexOf("Content-Security-Policy")).toBeLessThan(srcdoc.indexOf("Привет"))
  editor.destroy()
  element.remove()
})

it("открывает меню виджета по правому клику: редактирование и удаление", () => {
  const first = mount({ widgets: true }, "```html\n<p>Привет</p>\n```")
  const block = first.element.querySelector(".widget-block")!
  expect(block.hasAttribute("data-editing")).toBe(false)
  block
    .querySelector(".widget-view")!
    .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }))
  const menu = document.querySelector(".widget-menu")!
  const buttons = [...menu.querySelectorAll("button")]
  expect(buttons.map((button) => button.textContent)).toEqual(["Редактировать HTML", "Удалить виджет"])
  expect(block.hasAttribute("data-editing")).toBe(false)
  buttons[0].click()
  expect(block.hasAttribute("data-editing")).toBe(true)
  expect(document.querySelector(".widget-menu")).toBeNull()
  first.editor.destroy()
  first.element.remove()

  const second = mount({ widgets: true }, "```html\n<p>Пока</p>\n```")
  const other = second.element.querySelector(".widget-block")!
  const frame = other.querySelector("iframe")!
  window.dispatchEvent(new MessageEvent("message", { source: frame.contentWindow, data: { type: "typos:widget-edit", x: 5, y: 6 } }))
  const deleteButton = [...document.querySelectorAll(".widget-menu button")].find(
    (button) => button.textContent === "Удалить виджет",
  ) as HTMLButtonElement
  deleteButton.click()
  expect(second.editor.state.doc.textContent).not.toContain("Пока")
  expect(second.element.querySelector(".widget-block")).toBeNull()
  second.editor.destroy()
  second.element.remove()
})

it("пустой ```html-блок показывает исходник и не создаёт iframe", () => {
  const { element, editor } = mount({ widgets: true }, "```html\n```")
  const block = element.querySelector(".widget-block")
  // contentDOM и есть код: в пустом блоке показываем его, поэтому флаг стоит на pre.
  expect(block?.hasAttribute("data-editing")).toBe(true)
  expect(block?.querySelector("iframe")).toBeNull()
  editor.destroy()
  element.remove()
})

it("без опции widgets ```html остаётся обычным блоком кода", () => {
  const { element, editor } = mount({}, "```html\n<p>x</p>\n```")
  expect(element.querySelector(".widget-block")).toBeNull()
  expect(element.querySelector(".widget-block iframe")).toBeNull()
  editor.destroy()
  element.remove()
})

it("высокий виджет растёт за 640 пикселей и может снова уменьшиться", () => {
  const { element, editor } = mount({ widgets: true }, "```html\n<div>График</div>\n```")
  const frame = element.querySelector("iframe")!
  const report = (height: number, source: MessageEventSource | null = frame.contentWindow) => {
    window.dispatchEvent(new MessageEvent("message", { source, data: { type: "typos:widget-height", height } }))
  }
  report(1048)
  expect(frame.style.height).toBe("1048px")
  report(1200, window)
  report(Infinity)
  expect(frame.style.height).toBe("1048px")
  report(220)
  expect(frame.style.height).toBe("220px")
  editor.destroy()
  element.remove()
})

it("помечает для сборки только новый виджет, не сохраняет метку в Markdown и не повторяет сборку при правке", () => {
  const { element, editor } = mount({ widgets: true }, "```html\n<div>Старый</div>\n```\n\nТекст")
  expect(element.querySelector("iframe")?.srcdoc).toContain("})(false);")
  queueWidgetEntrance(editor, "generated")
  const at = editor.state.doc.content.size
  const generated = editor.schema.nodes.codeBlock.create(
    { language: "html", widgetEntrance: "generated" },
    editor.schema.text("<div>Новый</div>"),
  )
  editor.view.dispatch(editor.state.tr.insert(at, generated))
  const frame = element.querySelectorAll("iframe")[1]
  expect(frame.srcdoc).toContain("})(true);")
  expect(editor.getMarkdown()).not.toContain("generated")
  editor.commands.setTextSelection(at + 1)
  editor.commands.setTextSelection(1)
  expect(frame.srcdoc).toContain("})(true);")
  editor.view.dispatch(editor.state.tr.delete(at, at + generated.nodeSize))
  editor.view.dispatch(editor.state.tr.insert(at, generated))
  expect(element.querySelectorAll("iframe")[1].srcdoc).toContain("})(false);")
  editor.destroy()
  element.remove()
})

it("виджет вставляется после блока, в котором было выделение", () => {
  const editor = new Editor({ extensions: buildExtensions(), content: "<p>Первый</p><p>Второй</p>" })
  const doc = editor.state.doc
  const starts: number[] = []
  doc.forEach((_child, at) => starts.push(at))
  expect(starts).toHaveLength(2)
  // Выделение внутри второго абзаца: вставка после него.
  expect(widgetInsertPos(doc, starts[1], starts[1] + 3)).toBe(starts[1] + doc.child(1).nodeSize)
  // Курсор на стыке двух абзацев относится к следующему блоку.
  expect(widgetInsertPos(doc, starts[1], starts[1])).toBe(starts[1] + doc.child(1).nodeSize)
  editor.destroy()
})
