import type { Editor } from "@tiptap/core"
import { closeHistory } from "@tiptap/pm/history"
import { Slice, type Node as PMNode } from "@tiptap/pm/model"
import { translate } from "@/app/i18n"
import type { NoteChatContext, NoteChatEdit, NoteChatTarget } from "@/features/ai/noteChat"
import { AI_TEXT_LIMIT } from "@/features/ai/prompts"
import { revealAiEdit } from "./aiEditEffect"
import { normalizeMarkdownMath } from "./texImport"
import { widgetInsertPos } from "./widgets"

type Range = { from: number; to: number }
type Block = Range & { partial: boolean }
type PlannedEdit = Range & { text: string; markdown: boolean; replaceNote?: true }

export interface ChatNoteSnapshot {
  doc: PMNode
  range: Range
  blocks: Map<number, Block>
  context: NoteChatContext
}

export function chatNoteSnapshot(editor: Editor, title: string): ChatNoteSnapshot {
  const { doc, selection } = editor.state
  const range = { from: selection.from, to: selection.to }
  const selected = doc.textBetween(range.from, range.to, "\n", (leaf) =>
    typeof leaf.attrs.latex === "string" ? `$${leaf.attrs.latex}$` : "",
  )
  const blocks = new Map<number, Block>()
  const context: NoteChatContext = { title, selection: selected.slice(0, AI_TEXT_LIMIT / 2), blocks: [], complete: true }
  let room = AI_TEXT_LIMIT - context.selection.length
  doc.forEach((node, at, index) => {
    if (room < 48) {
      context.complete = false
      return
    }
    const markdown = editor.markdown?.serialize({ type: "doc", content: [node.toJSON()] }) ?? node.textContent
    const partial = markdown.length > room || markdown.length > AI_TEXT_LIMIT / 2
    const visible = partial ? markdown.slice(0, Math.min(1200, room - 24)) : markdown
    const id = index + 1
    context.blocks.push({ id, markdown: visible, ...(partial ? { partial: true } : {}) })
    blocks.set(id, { from: at, to: at + node.nodeSize, partial })
    room -= visible.length + 36
    if (partial) context.complete = false
  })
  return { doc, range, blocks, context }
}

export function assertChatSnapshot(editor: Editor, snapshot: ChatNoteSnapshot) {
  if (editor.isDestroyed || !editor.isEditable || !editor.state.doc.eq(snapshot.doc))
    throw new Error(translate("Текст изменился, пока помощник думал. Попробуй ещё раз."))
}

export function chatTargetRange(snapshot: ChatNoteSnapshot, target: NoteChatTarget): Range {
  if (target === "note") return { from: 0, to: snapshot.doc.content.size }
  if (target === "selection") {
    if (snapshot.range.from === snapshot.range.to) throw new Error(translate("Выдели текст"))
    return snapshot.range
  }
  const block = snapshot.blocks.get(target)
  if (!block) throw new Error(translate("Не удалось найти фрагмент для правки. Выдели его и повтори просьбу."))
  return block
}

function literalEdits(doc: PMNode, range: Range, edit: Extract<NoteChatEdit, { op: "replace_text" }>): PlannedEdit[] {
  const matches: PlannedEdit[] = []
  const word = /[\p{L}\p{N}\p{M}_]/u
  doc.nodesBetween(range.from, range.to, (node, pos) => {
    if (node.type.spec.code) return false
    if (!node.isTextblock) return
    if (matches.length && edit.all === false) return false
    let text = ""
    let start = 0
    const scan = () => {
      for (let at = text.indexOf(edit.find); at >= 0; at = text.indexOf(edit.find, at + edit.find.length)) {
        const end = at + edit.find.length
        if (edit.wholeWord && (word.test(text[at - 1] ?? "") || word.test(text[end] ?? ""))) continue
        if (start + at < range.from || start + end > range.to) continue
        matches.push({ from: start + at, to: start + end, text: edit.text, markdown: false })
        if (edit.all === false) break
      }
      text = ""
    }
    // Собираем смежный текст через границы жирного и других меток, но не через формулы или переносы.
    node.forEach((child, offset) => {
      if (matches.length && edit.all === false) return
      if (!child.isText) {
        scan()
        return
      }
      if (!text) start = pos + 1 + offset
      text += child.text
    })
    if ((!matches.length || edit.all !== false) && text) scan()
    return false
  })
  if (!matches.length) throw new Error(translate("Не нашёл точное совпадение: {0}", edit.find))
  return edit.find === edit.text ? [] : matches
}

function planEdits(snapshot: ChatNoteSnapshot, edits: NoteChatEdit[]): PlannedEdit[] {
  const plans = edits.flatMap<PlannedEdit>((edit) => {
    if (edit.op === "insert") {
      if (!edit.text.trim()) return []
      const { doc, range } = snapshot
      const at =
        edit.target === "start"
          ? 0
          : edit.target === "end"
            ? doc.content.size
            : edit.target === "selection"
              ? (widgetInsertPos(doc, range.from, range.to) ?? doc.content.size)
              : chatTargetRange(snapshot, edit.target).to
      return [{ from: at, to: at, text: edit.text, markdown: true }]
    }
    const range = chatTargetRange(snapshot, edit.target)
    if (edit.op === "replace_text") return literalEdits(snapshot.doc, range, edit)
    if (
      (edit.target === "note" && !snapshot.context.complete) ||
      (typeof edit.target === "number" && snapshot.blocks.get(edit.target)?.partial)
    )
      throw new Error(translate("Фрагмент слишком длинный для полной замены. Выдели часть или попроси точечную правку."))
    return [{ ...range, text: edit.text, markdown: true, ...(edit.target === "note" ? { replaceNote: true } : {}) }]
  })
  plans.sort((a, b) => a.from - b.from || a.to - b.to)
  if (plans.some((plan, i) => i > 0 && (plan.from < plans[i - 1].to || plan.from === plans[i - 1].from)))
    throw new Error(translate("Правки пересекаются. Попробуй разделить просьбу на несколько."))
  return plans
}

/** Собирает все правки перед отправкой транзакции: плохая команда не применится частично. */
export function applyNoteChatEdits(editor: Editor, snapshot: ChatNoteSnapshot, edits: NoteChatEdit[]): boolean {
  assertChatSnapshot(editor, snapshot)
  const tr = closeHistory(editor.state.tr)
  for (const edit of planEdits(snapshot, edits).reverse()) {
    if (!edit.markdown) {
      tr.insertText(edit.text, edit.from, edit.to)
      continue
    }
    if (!edit.text.trim()) {
      tr.deleteRange(edit.from, edit.to)
      continue
    }
    const parsed = editor.markdown?.parse(normalizeMarkdownMath(edit.text))
    if (!parsed) throw new Error(translate("Не удалось вставить ответ помощника. Попробуй ещё раз."))
    const fragment = editor.schema.nodeFromJSON(parsed).content
    if (!fragment.size) throw new Error(translate("Не удалось вставить ответ помощника. Попробуй ещё раз."))
    if (edit.replaceNote) {
      tr.replaceWith(edit.from, edit.to, fragment)
      continue
    }
    const from = tr.doc.resolve(edit.from)
    const to = tr.doc.resolve(edit.to)
    const inline =
      from.sameParent(to) && from.parent.inlineContent && fragment.childCount === 1 && fragment.firstChild?.type.name === "paragraph"
    tr.replaceRange(edit.from, edit.to, new Slice(inline && fragment.firstChild ? fragment.firstChild.content : fragment, 0, 0))
  }
  if (!tr.docChanged || tr.doc.eq(snapshot.doc)) return false
  editor.view.dispatch(revealAiEdit(tr))
  return true
}
