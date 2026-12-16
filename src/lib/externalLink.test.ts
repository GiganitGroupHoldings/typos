import { beforeEach, expect, it, vi } from "vitest"
import { openExternalLink } from "./externalLink"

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
