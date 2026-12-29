import { Editor } from "@tiptap/core"
import { expect, it } from "vitest"
import { buildExtensions } from "./extensions"
import { applyNoteChatEdits, chatNoteSnapshot } from "./noteChatEdits"

const mount = (content: string) => new Editor({ extensions: buildExtensions(), content, contentType: "markdown" })

it("заменяет слова, сохраняет разметку и отменяет группу правок за одно действие", () => {
  const editor = mount("# Закон спроса\n\n**цена** и спрос; ценами делились; цена растёт.")
  const before = editor.getMarkdown()
  const snapshot = chatNoteSnapshot(editor, "Спрос")
  expect(applyNoteChatEdits(editor, snapshot, [{ op: "replace_text", target: "note", find: "цена", text: "попа", wholeWord: true }])).toBe(
    true,
  )
  expect(editor.getMarkdown()).toContain("**попа** и спрос; ценами делились; попа растёт.")
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getMarkdown()).toBe(before)
  editor.destroy()
})

it("переписывает только выбранный блок и добавляет Markdown в конец без потери соседних блоков", () => {
  const editor = mount("# Конспект\n\nПервый блок\n\nВторой блок")
  expect(
    applyNoteChatEdits(editor, chatNoteSnapshot(editor, "Конспект"), [
      { op: "replace", target: 2, text: "Новый **первый** блок" },
      { op: "insert", target: "end", text: "## Итог\n\n- Один\n- Два" },
    ]),
  ).toBe(true)
  // Tiptap держит пустой параграф в конце документа, чтобы можно было продолжить ввод.
  expect(editor.getMarkdown().trimEnd()).toBe("# Конспект\n\nНовый **первый** блок\n\nВторой блок\n\n## Итог\n\n- Один\n- Два")
  editor.destroy()
})

it("не затирает новые правки, сделанные во время ответа модели", () => {
  const editor = mount("# Конспект\n\nИсходный текст")
  const snapshot = chatNoteSnapshot(editor, "Конспект")
  editor.commands.insertContentAt(snapshot.doc.content.size, { type: "paragraph", content: [{ type: "text", text: "Моя правка" }] })
  expect(() => applyNoteChatEdits(editor, snapshot, [{ op: "replace", target: "note", text: "Заменённый текст" }])).toThrow()
  expect(editor.getMarkdown()).toContain("Моя правка")
  expect(editor.getMarkdown()).toContain("Исходный текст")
  editor.destroy()
})

it("не применяет часть ответа, если другая правка не совпала или текст показан не полностью", () => {
  const editor = mount(`# Конспект\n\nПервый блок\n\n${"Второй ".repeat(12000)}`)
  const before = editor.getMarkdown()
  const snapshot = chatNoteSnapshot(editor, "Конспект")
  expect(snapshot.context.complete).toBe(false)
  expect(() => applyNoteChatEdits(editor, snapshot, [{ op: "replace", target: "note", text: "Потерянный конец" }])).toThrow()
  expect(() =>
    applyNoteChatEdits(editor, snapshot, [
      { op: "replace", target: 2, text: "Готово" },
      { op: "replace_text", target: "note", find: "Чего нет", text: "Добавка" },
    ]),
  ).toThrow()
  expect(editor.getMarkdown()).toBe(before)
  editor.destroy()
})
