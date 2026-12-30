import "fake-indexeddb/auto"
import type { Editor } from "@tiptap/core"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { MemoryRouter } from "react-router"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useUi } from "@/app/store"
import { sampleVault } from "@/test/sampleVault"
import { serializeFrontmatter } from "@/vault/format"
import * as repo from "@/vault/repo"
import { useVault } from "@/vault/store"
import { NoteEditor } from "./NoteEditor"

vi.mock("./SideToolbar", () => ({ SideToolbar: () => null }))
vi.mock("./BubbleToolbar", () => ({ BubbleToolbar: () => null }))
vi.mock("./TableMenu", () => ({ TableMenu: () => null }))
vi.mock("./MathPopover", () => ({ MathPopover: () => null }))
vi.mock("./blocks/BlockHandle", () => ({ BlockHandle: () => null }))
vi.mock("./map/NoteCanvas", () => ({ NoteCanvas: () => null }))
vi.mock("@/features/pins/PinEditorDialog", () => ({ openPinEditor: vi.fn() }))
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)

let root: Root
let host: HTMLDivElement
let adapter: ReturnType<typeof sampleVault>

beforeEach(async () => {
  vi.useFakeTimers()
  adapter = sampleVault()
  const data = await repo.loadVault(adapter)
  const note = data.notes[0]
  note.body = "# Формулы\n\n\\(x^2\\)\n\n\nБез правок"
  await adapter.writeText(note.path, serializeFrontmatter({ id: note.id, created: note.created, updated: note.updated }, note.body))
  useVault.setState({ ...data, adapter, status: "ready" })
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function openNote() {
  const note = useVault.getState().notes[0]
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(NoteEditor, { note }))))
  await act(async () => vi.advanceTimersByTimeAsync(600))
  return (host.querySelector(".tiptap") as HTMLElement & { editor: Editor }).editor
}

function aiAnswer(content: string) {
  return Response.json({ choices: [{ finish_reason: "stop", message: { content } }] })
}

it("открывает внешнюю ссылку из текста конспекта в новой вкладке", async () => {
  const editor = await openNote()
  await act(async () => editor.commands.setContent("[Сайт](https://example.com/)", { contentType: "markdown" }))
  const open = vi.spyOn(window, "open").mockReturnValue(null)
  await act(async () => host.querySelector<HTMLAnchorElement>(".tiptap a")!.click())
  expect(open).toHaveBeenCalledExactlyOnceWith("https://example.com/", "_blank", "noopener,noreferrer")
})

async function sendToChat(text: string) {
  const area = document.querySelector<HTMLTextAreaElement>('[aria-label="Сообщение помощнику"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area, text)
    area.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await act(async () => area.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })))
}

it("отдельный чат выполняет шуточную замену в конспекте и оставляет переписку открытой", async () => {
  const editor = await openNote()
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(aiAnswer('{"kind":"edit","edits":[{"op":"replace_text","target":"note","find":"правок","text":"попы"}]}'))
  await act(async () => document.querySelector<HTMLButtonElement>('.assistant-chat-trigger[aria-label="Чат с помощником"]')!.click())
  await sendToChat("Замени правок на попы")
  expect(fetch).toHaveBeenCalledOnce()
  expect(editor.getMarkdown()).toContain("Без попы")
  expect(document.querySelector('[aria-label="Чат с помощником"].assistant-result')?.textContent).toContain("Конспект изменён.")
  await act(async () => editor.commands.undo())
  expect(editor.getMarkdown()).toContain("Без правок")
})

it("форматирует ответ в чате и не запускает HTML модели", async () => {
  await openNote()
  const text = "**Ответ** $x^2$\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```js\nconst x = 1\n```\n\n<script>alert(1)</script>"
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(aiAnswer(JSON.stringify({ kind: "reply", text })))
  await act(async () => document.querySelector<HTMLButtonElement>(".assistant-chat-trigger")!.click())
  await sendToChat("Объясни")
  const chat = document.querySelector(".chat-prose")!
  expect(chat.querySelector("strong")?.textContent).toBe("Ответ")
  expect(chat.querySelector("td")?.textContent).toBe("1")
  expect(chat.querySelector(".katex")).not.toBeNull()
  expect(chat.querySelector("pre .hljs-keyword")?.textContent).toBe("const")
  expect(chat.querySelector("script")).toBeNull()
  const resize = document.querySelector<HTMLButtonElement>('[aria-label="Изменить размер чата"]')!
  await act(async () => resize.click())
  expect(resize.parentElement?.style.width).toBe("720px")
})

it("создаёт запрошенный HTML-виджет из чата без выделения текста", async () => {
  const editor = await openNote()
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(aiAnswer('{"kind":"widget","target":"request","instruction":"Нарисуй синусоиду"}'))
    .mockResolvedValueOnce(aiAnswer("<svg><title>Синусоида</title></svg>"))
  await act(async () => document.querySelector<HTMLButtonElement>(".assistant-chat-trigger")!.click())
  await sendToChat("Создай виджет с синусоидой")
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch.mock.calls[1][1]?.body).toContain("Нарисуй синусоиду")
  expect(editor.getMarkdown()).toContain("```html\n<svg><title>Синусоида</title></svg>")
  expect(document.querySelector(".assistant-result")?.textContent).toContain("Виджет добавлен в конспект.")
})

it("открывает список шрифтов вне области прокрутки меню и применяет выбранный шрифт", async () => {
  await openNote()
  const initial = useUi.getState().noteFont
  try {
    const trigger = host.querySelector('[aria-label="Действия с конспектом"]')!
    await act(async () => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })))
    const menu = document.querySelector('[data-slot="dropdown-menu-content"]')!
    const fonts = menu.querySelector('[data-slot="dropdown-menu-sub-trigger"]')!
    await act(async () => fonts.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })))
    const submenu = document.querySelector('[data-slot="dropdown-menu-sub-content"]')!
    expect(menu.contains(submenu)).toBe(false)
    const target = initial === "serif" ? "Inter" : "PT Serif"
    const item = [...submenu.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((el) => el.textContent === target)!
    await act(async () => item.click())
    expect(useUi.getState().noteFont).toBe(target === "Inter" ? "inter" : "serif")
  } finally {
    await act(async () => useUi.getState().setNoteFont(initial))
  }
})

it("показывает объединённый текст после независимых правок MCP и пользователя", async () => {
  const note = useVault.getState().notes[0]
  const base = "# План\n\nПервый раздел\n\nВторой раздел"
  const write = (body: string) =>
    adapter.writeText(note.path, serializeFrontmatter({ id: note.id, created: note.created, updated: note.updated }, body))
  await write(base)
  await useVault.getState().refresh()
  const editor = await openNote()
  await write(base.replace("Первый раздел", "Правка агента"))
  await act(async () => {
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, " — правка пользователя")
  })
  await act(async () => vi.advanceTimersByTimeAsync(600))
  expect(editor.getMarkdown()).toContain("Правка агента")
  expect(editor.getMarkdown()).toContain("Второй раздел — правка пользователя")
  const saved = useVault.getState().notes.find((n) => n.id === note.id)!
  expect(await repo.readNoteBody(adapter, saved.path)).toBe(editor.getMarkdown())
})

it("не теряет ввод во время медленного сохранения со слиянием", async () => {
  const note = useVault.getState().notes[0]
  const base = "# План\n\nПервый раздел\n\nВторой раздел"
  const write = (body: string) =>
    adapter.writeText(note.path, serializeFrontmatter({ id: note.id, created: note.created, updated: note.updated }, body))
  await write(base)
  await useVault.getState().refresh()
  const editor = await openNote()
  await write(base.replace("Первый раздел", "Правка агента"))
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const read = adapter.readText.bind(adapter)
  vi.spyOn(adapter, "readText").mockImplementationOnce(async (path) => {
    const text = await read(path)
    await gate
    return text
  })
  await act(async () => {
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, " — моя правка")
  })
  await act(async () => vi.advanceTimersByTimeAsync(500))
  await act(async () => {
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, " и продолжение")
  })
  await act(async () => vi.advanceTimersByTimeAsync(500))
  await act(async () => {
    release()
    await vi.advanceTimersByTimeAsync(1000)
  })
  expect(editor.getMarkdown()).toContain("Правка агента")
  expect(editor.getMarkdown()).toContain("Второй раздел — моя правка и продолжение")
  const saved = useVault.getState().notes.find((n) => n.id === note.id)!
  expect(await repo.readNoteBody(adapter, saved.path)).toBe(editor.getMarkdown())
})

it("открытие и выделение не меняют файл или дату конспекта", async () => {
  const note = useVault.getState().notes[0]
  const original = await adapter.readText(note.path)
  const write = vi.spyOn(adapter, "writeText")
  const editor = await openNote()
  expect(host.textContent).toContain("Без правок")
  await act(async () => {
    editor.commands.setTextSelection(3)
  })
  await act(async () => vi.advanceTimersByTimeAsync(600))
  await act(async () => vi.advanceTimersByTimeAsync(600))
  await act(async () => root.unmount())
  expect(write).not.toHaveBeenCalled()
  expect(await adapter.readText(note.path)).toBe(original)
  expect(useVault.getState().notes[0].updated).toBe(note.updated)
})

it("настоящая правка по-прежнему сохраняется после задержки", async () => {
  const editor = await openNote()
  const write = vi.spyOn(adapter, "writeText")
  await act(async () => {
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, " — дописано")
  })
  await act(async () => vi.advanceTimersByTimeAsync(600))
  expect(write).toHaveBeenCalledOnce()
  expect(useVault.getState().notes[0].body).toContain("дописано")
})
