import "fake-indexeddb/auto"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { MemoryRouter } from "react-router"
import { expect, it, vi } from "vitest"
import { useUi } from "@/app/store"
import { TooltipProvider } from "@/components/ui/Tooltip"
import { AppShell } from "./AppShell"

vi.mock("@/app/pwa", () => ({ useInstallPrompt: () => ({ available: false }) }))

it("левая кнопка сворачивает и разворачивает панель независимо от режима фокуса", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(MemoryRouter, null, createElement(TooltipProvider, null, createElement(AppShell)))))
    const sidebar = host.querySelector('[data-slot="sidebar"]')!
    const trigger = host.querySelector<HTMLButtonElement>('[data-sidebar="trigger"]')!
    expect(sidebar.getAttribute("data-state")).toBe("expanded")
    await act(async () => trigger.click())
    expect(sidebar.getAttribute("data-state")).toBe("collapsed")
    await act(async () => trigger.click())
    expect(sidebar.getAttribute("data-state")).toBe("expanded")
    await act(async () => useUi.getState().setFocusMode(true))
    expect(sidebar.getAttribute("data-state")).toBe("collapsed")
    await act(async () => useUi.getState().setFocusMode(false))
    expect(sidebar.getAttribute("data-state")).toBe("expanded")
  } finally {
    await act(async () => root.unmount())
    useUi.getState().setFocusMode(false)
    host.remove()
    vi.unstubAllGlobals()
  }
})
