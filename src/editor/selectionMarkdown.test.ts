import { Editor } from "@tiptap/core"
import { expect, it } from "vitest"
import { buildExtensions } from "./extensions"
import { selectionToMarkdown } from "./selectionMarkdown"

it("переносит выделение с таблицей и HTML-блоком в Markdown", () => {
  const editor = new Editor({
    extensions: buildExtensions({ diagrams: true, widgets: true }),
    content: "# Вопрос\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```html\n<div>hi</div>\n```",
    contentType: "markdown",
  })
  editor.commands.selectAll()
  const md = selectionToMarkdown(editor)
  expect(md).toMatch(/\|\s*a\s*\|\s*b\s*\|/)
  expect(md).toContain("```html")
  expect(md).toContain("<div>hi</div>")
  editor.destroy()
})
