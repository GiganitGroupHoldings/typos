import "fake-indexeddb/auto"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { MemoryRouter } from "react-router"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { useUi } from "@/app/store"
import { sampleVault } from "@/test/sampleVault"
import * as repo from "@/vault/repo"
import { useVault } from "@/vault/store"
import { FolderGrid } from "./FolderGrid"
import { useSubjectDialog } from "./subjectDialog"
import { useFolderDrag } from "./useFolderDrag"

let host: HTMLDivElement
let root: Root

class TestPointerEvent extends MouseEvent {
  pointerId = 1
  isPrimary = true
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("PointerEvent", TestPointerEvent)
  useUi.getState().setLanguage("ru")
  const adapter = sampleVault()
  useVault.setState({ ...(await repo.loadVault(adapter)), adapter, status: "ready" })
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  useSubjectDialog.getState().set(false)
  useUi.getState().setLanguage("ru")
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function Grid() {
  const subjects = useVault((state) => state.subjects)
  const folders = useVault((state) => state.homeFolders)
  return createElement(FolderGrid, { subjects, folders: folders ?? [], onEditGroup: () => {} })
}

it("показывает обычные и общие папки в едином виде без счётчиков и открывает создание через плюс", async () => {
  await useVault.getState().groupHomeFolders({ kind: "subject", id: "la" }, { kind: "subject", id: "ph" }, "Наука")
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(Grid))))
  expect(host.querySelectorAll(".folder-card-preview")).toHaveLength(1)
  expect(host.querySelectorAll("a.folder-card")).toHaveLength(3)
  expect(host.textContent).not.toMatch(/конспект|Большая папка/)
  await act(async () => host.querySelector<HTMLButtonElement>(".folder-card-add")!.click())
  expect(useSubjectDialog.getState()).toMatchObject({ open: true, parentId: undefined, homeFolderId: undefined })
})

it("переводит новую кнопку, меню и подсказку на английский", async () => {
  useUi.getState().setLanguage("en")
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(Grid))))
  expect(host.textContent).toContain("New folder")
  expect(host.textContent).toContain("Hold a folder")
  expect(host.querySelector(".folder-card-menu")?.getAttribute("aria-label")).toContain("Actions for folder")
})

it("после удержания и сброса объединяет папки и сразу выделяет имя для переименования", async () => {
  vi.useFakeTimers()
  await act(async () => root.render(createElement(MemoryRouter, null, createElement(Grid))))
  const source = host.querySelector<HTMLElement>('[data-folder-key="subject:la"]')!
  const target = host.querySelector<HTMLElement>('[data-folder-key="subject:ph"]')!
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => target })
  await act(async () => source.dispatchEvent(new TestPointerEvent("pointerdown", { bubbles: true, clientX: 100, clientY: 100 })))
  await act(async () => vi.advanceTimersByTime(321))
  expect(document.querySelector(".folder-card-ghost")).not.toBeNull()
  await act(async () => window.dispatchEvent(new TestPointerEvent("pointermove", { clientX: 300, clientY: 100 })))
  await act(async () => window.dispatchEvent(new TestPointerEvent("pointerup")))
  expect(document.querySelector(".folder-card-ghost")).toBeNull()
  expect(useVault.getState().homeFolders?.[0].subjectIds).toEqual(["ph", "la"])
  const input = host.querySelector<HTMLInputElement>('input[aria-label="Название папки"]')!
  expect(document.activeElement).toBe(input)
  expect(input.selectionStart).toBe(0)
  expect(input.selectionEnd).toBe(input.value.length)
  Reflect.deleteProperty(document, "elementFromPoint")
})

it("обычный клик и движение до удержания не запускают перенос, Escape отменяет активный перенос", async () => {
  vi.useFakeTimers()
  const onDrop = vi.fn()
  function Harness() {
    const drag = useFolderDrag(onDrop)
    return createElement(
      "div",
      { "data-folder-grid": "" },
      createElement("div", { "data-folder-key": "a", onPointerDown: (event) => drag.start(event, "a") }, drag.active ? "перенос" : "покой"),
      createElement("div", { "data-folder-key": "b" }, "цель"),
    )
  }
  await act(async () => root.render(createElement(Harness)))
  const source = host.querySelector<HTMLElement>('[data-folder-key="a"]')!
  await act(async () => {
    source.dispatchEvent(new TestPointerEvent("pointerdown", { bubbles: true, clientX: 10, clientY: 10 }))
    window.dispatchEvent(new TestPointerEvent("pointerup"))
    vi.advanceTimersByTime(400)
  })
  expect(source.textContent).toBe("покой")
  await act(async () => {
    source.dispatchEvent(new TestPointerEvent("pointerdown", { bubbles: true, clientX: 10, clientY: 10 }))
    window.dispatchEvent(new TestPointerEvent("pointermove", { clientX: 50, clientY: 50 }))
    vi.advanceTimersByTime(400)
  })
  expect(source.textContent).toBe("покой")
  await act(async () => source.dispatchEvent(new TestPointerEvent("pointerdown", { bubbles: true, clientX: 10, clientY: 10 })))
  await act(async () => vi.advanceTimersByTime(321))
  expect(source.textContent).toBe("перенос")
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })))
  expect(source.textContent).toBe("покой")
  expect(onDrop).not.toHaveBeenCalled()
})
