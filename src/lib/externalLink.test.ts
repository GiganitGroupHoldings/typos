import { beforeEach, expect, it, vi } from "vitest"
import { installDesktopExternalLinks, openExternalLink } from "./externalLink"

const mocks = vi.hoisted(() => ({ tauri: false, invoke: vi.fn<(cmd: string, args: { url: string }) => Promise<void>>() }))

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => mocks.tauri, invoke: mocks.invoke }))

beforeEach(() => {
  mocks.tauri = false
  mocks.invoke.mockReset()
  mocks.invoke.mockResolvedValue()
})

it("в desktop открывает веб-ссылку системным браузером", async () => {
  mocks.tauri = true
  expect(await openExternalLink("https://example.com/a")).toBe(true)
  expect(mocks.invoke).toHaveBeenCalledWith("open_web_link", { url: "https://example.com/a" })
})

it("в браузере открывает новую вкладку и не пропускает опасные схемы", async () => {
  const open = vi.spyOn(window, "open").mockImplementation(() => null)
  expect(await openExternalLink("mailto:test@example.com")).toBe(true)
  expect(open).toHaveBeenCalledWith("mailto:test@example.com", "_blank", "noopener,noreferrer")
  open.mockClear()
  expect(await openExternalLink("javascript:alert(1)")).toBe(false)
  expect(open).not.toHaveBeenCalled()
  open.mockRestore()
})

it("в desktop оставляет внутренние переходы приложению и перехватывает только внешние ссылки", () => {
  mocks.tauri = true
  installDesktopExternalLinks()
  const host = document.createElement("div")
  const onClick = vi.fn()
  host.addEventListener("click", (event) => {
    onClick(event.defaultPrevented)
    event.preventDefault()
  })
  document.body.append(host)
  try {
    for (const href of [
      "/",
      "/welcome",
      "/trash",
      "/?folder=test",
      "/s/test",
      "/s/test/n/note",
      "?tab=tools",
      "#section",
      `${location.origin}/welcome`,
    ]) {
      const link = document.createElement("a")
      link.href = href
      const icon = document.createElement("span")
      link.append(icon)
      host.replaceChildren(link)
      const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })
      icon.dispatchEvent(event)
      expect(onClick, href).toHaveBeenLastCalledWith(false)
    }
    expect(onClick).toHaveBeenCalledTimes(9)
    expect(mocks.invoke).not.toHaveBeenCalled()
    onClick.mockClear()
    const link = document.createElement("a")
    link.href = "https://example.com/a"
    host.replaceChildren(link)
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })
    link.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(onClick).not.toHaveBeenCalled()
    expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith("open_web_link", { url: "https://example.com/a" })
  } finally {
    host.remove()
  }
})
