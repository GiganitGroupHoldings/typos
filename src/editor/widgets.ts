import type { Editor } from "@tiptap/core"
import { closeHistory } from "@tiptap/pm/history"
import type { Node as PMNode } from "@tiptap/pm/model"
import type { ViewMutationRecord } from "@tiptap/pm/view"
import { translate } from "@/app/i18n"
import { TOOL_SANDBOX, withCsp } from "@/features/tools/sandbox"
import { genId } from "@/vault/format"
import { widgetRuntime } from "./widgetRuntime"

interface WidgetOptions {
  node: PMNode
  editor: Editor
  getPos: () => number | undefined
  prefix: string
}

const HEIGHT_MIN = 96
const HEIGHT_INITIAL = 200
const HEIGHT_LIMIT = 100_000

const isDark = () => document.documentElement.classList.contains("dark")

const queuedEntrances = new WeakMap<Editor, Set<string>>()

export function queueWidgetEntrance(editor: Editor, id: string) {
  const pending = queuedEntrances.get(editor) ?? new Set<string>()
  queuedEntrances.set(editor, pending)
  pending.add(id)
}

/** Вставляет новый блок HTML за одно действие и запускает сборку только при первом показе. */
export function insertGeneratedWidget(editor: Editor, at: number, html: string): boolean {
  const entrance = genId()
  queueWidgetEntrance(editor, entrance)
  const node = editor.schema.nodes.codeBlock.create({ language: "html", widgetEntrance: entrance }, editor.schema.text(html))
  const inserted = editor
    .chain()
    .command(({ tr }) => {
      closeHistory(tr)
      return true
    })
    .insertContentAt(at, node)
    .command(({ tr }) => tr.docChanged)
    .run()
  if (!inserted) {
    queuedEntrances.get(editor)?.delete(entrance)
    return false
  }
  // Курсор внутри блока открывает код вместо превью.
  editor.commands.setTextSelection(at + node.nodeSize)
  return true
}

function widgetDocument(source: string, entrance = false): string {
  const html = /^\uFEFF?\s*<!doctype\b/i.test(source) ? source : `<!doctype html>${source.replace(/^\uFEFF/, "")}`
  return withCsp(html, widgetRuntime(entrance))
}

/** Готовый цвет акцента: CSS-переменная темы видна только документу, поэтому шлём вычисленное значение. */
function accentColor(): string {
  const probe = document.createElement("span")
  probe.style.cssText = "position:absolute;visibility:hidden;color:var(--highlight)"
  document.body.append(probe)
  const value = getComputedStyle(probe).color
  probe.remove()
  return value
}

function themeMessage() {
  return {
    type: "theme",
    value: isDark() ? ("dark" as const) : ("light" as const),
    accent: accentColor(),
    font: getComputedStyle(document.body).fontFamily,
  }
}

/** Блок ```html: живое превью в песочнице, ленивый запуск при скролле, исходник открывается по клику. */
export function widgetNodeView({ node, editor, getPos, prefix }: WidgetOptions) {
  const dom = document.createElement("div")
  dom.className = "widget-block"
  const view = document.createElement("div")
  view.className = "widget-view"
  view.contentEditable = "false"
  const pre = document.createElement("pre")
  const code = document.createElement("code")
  code.className = `${prefix}html`
  pre.append(code)
  dom.append(view, pre)

  let current = node
  let inside = false
  let visible = typeof IntersectionObserver === "undefined"
  let timer = 0
  let rendered = ""
  let iframe: HTMLIFrameElement | null = null

  const sync = () => {
    const editing = inside || !current.textContent.trim()
    // Флаг «редактируется» держим на самом pre: CSS-селекторы data-editing бьют по нему.
    pre.toggleAttribute("data-editing", editing)
    dom.toggleAttribute("data-editing", editing)
  }
  const post = () => iframe?.contentWindow?.postMessage(themeMessage(), "*")

  const onMessage = (event: MessageEvent) => {
    if (!iframe || event.source !== iframe.contentWindow) return
    const data = event.data as { type?: unknown; height?: unknown } | null
    if (data?.type === "typos:widget-height" && typeof data.height === "number" && Number.isFinite(data.height) && data.height >= 0) {
      iframe.style.height = `${Math.min(Math.max(Math.ceil(data.height), HEIGHT_MIN), HEIGHT_LIMIT)}px`
    }
  }
  addEventListener("message", onMessage)

  const mount = () => {
    if (iframe || !visible || inside || !current.textContent.trim()) return
    const frame = document.createElement("iframe")
    iframe = frame
    frame.className = "widget-frame"
    frame.title = translate("HTML-виджет")
    frame.setAttribute("sandbox", TOOL_SANDBOX)
    frame.setAttribute("referrerpolicy", "no-referrer")
    frame.style.height = `${HEIGHT_INITIAL}px`
    frame.addEventListener("load", () => {
      if (frame !== iframe) return
      post()
      frame.contentWindow?.postMessage({ type: "typos:widget-reveal" }, "*")
    })
    const key: unknown = current.attrs.widgetEntrance
    rendered = current.textContent
    frame.srcdoc = widgetDocument(rendered, typeof key === "string" && queuedEntrances.get(editor)?.delete(key) === true)
    view.append(frame)
  }

  const apply = () => {
    sync()
    const text = current.textContent
    if (!text.trim()) {
      iframe?.remove()
      iframe = null
      return
    }
    if (inside) return
    if (!iframe) mount()
    else if (text !== rendered) {
      rendered = text
      iframe.srcdoc = widgetDocument(text)
    }
  }

  // Пока блок ниже вьюпорта, iframe не создаём: конспект из виджетов не должен грузить их все сразу.
  const io =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(
          (entries, observer) => {
            if (entries.some((entry) => entry.isIntersecting)) {
              observer.disconnect()
              visible = true
              mount()
            }
          },
          { rootMargin: "0px 0px -5% 0px" },
        )
      : null
  if (io) io.observe(dom)
  else mount()
  sync()

  const openCode = (event: MouseEvent) => {
    event.preventDefault()
    const pos = getPos()
    if (pos === undefined || !editor.isEditable) return
    inside = true
    sync()
    editor
      .chain()
      .focus()
      .setTextSelection(pos + 1 + current.content.size)
      .run()
  }
  if (editor.isEditable) {
    const edit = document.createElement("button")
    edit.type = "button"
    edit.className = "widget-edit"
    edit.title = translate("Редактировать HTML")
    edit.setAttribute("aria-label", edit.title)
    edit.addEventListener("click", openCode)
    view.append(edit)
  }

  const onSelection = () => {
    const pos = getPos()
    if (pos === undefined) return
    const { from, to } = editor.state.selection
    const now = from > pos && to < pos + current.nodeSize
    if (now !== inside) {
      inside = now
      sync()
      apply()
    }
  }
  editor.on("selectionUpdate", onSelection)

  const themeWatch = new MutationObserver(post)
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })

  return {
    dom,
    contentDOM: code,
    update(next: PMNode) {
      if (next.type !== current.type || next.attrs.language !== "html") return false
      const changed = next.textContent !== current.textContent
      current = next
      if (changed) {
        clearTimeout(timer)
        timer = window.setTimeout(apply, 350)
      }
      return true
    },
    ignoreMutation: (m: ViewMutationRecord) =>
      m.type !== "selection" && (!code.contains(m.target as Node) || (m.type === "attributes" && m.target === code)),
    stopEvent: (event: Event) => view.contains(event.target as Node),
    destroy() {
      removeEventListener("message", onMessage)
      editor.off("selectionUpdate", onSelection)
      io?.disconnect()
      themeWatch.disconnect()
      clearTimeout(timer)
      iframe?.remove()
    },
  }
}

/** Позиция сразу после верхнеуровневого блока с выделением: виджет встаёт под блоком запроса. */
export function widgetInsertPos(doc: PMNode, from: number, to: number): number | null {
  const lo = Math.min(from, to)
  const hi = Math.max(from, to)
  let after: number | null = null
  doc.forEach((child, offset) => {
    // Границы включительно: курсор на стыке блоков относится к следующему за ними.
    if (lo <= offset + child.nodeSize && hi >= offset) after = offset + child.nodeSize
  })
  return after
}
