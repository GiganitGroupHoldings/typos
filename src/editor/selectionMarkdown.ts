import type { Editor } from "@tiptap/react"

/** Сериализует выделенный фрагмент в Markdown, сохраняя таблицы, формулы и HTML-блоки. */
export function selectionToMarkdown(editor: Editor, from = editor.state.selection.from, to = editor.state.selection.to): string {
  const slice = editor.state.doc.slice(from, to)
  const markdown = editor.markdown?.serialize({ type: "doc", content: slice.content.toJSON() })
  return markdown?.trim() || editor.state.doc.textBetween(from, to, "\n").trim()
}
