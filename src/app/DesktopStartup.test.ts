import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import { DesktopStartup } from "./DesktopStartup"

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), error: vi.fn() }))
vi.mock("@tauri-apps/api/core", () => ({
  invoke: mocks.invoke,
  Channel: class {
    send: (event: unknown) => void

    constructor(send: (event: unknown) => void) {
      this.send = send
    }
  },
}))
vi.mock("sonner", () => ({ toast: { error: mocks.error } }))
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)

function pendingCheck() {
  let resolve!: () => void
  let reject!: (reason: Error) => void
  const promise = new Promise<void>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

it("открывает приложение только после завершения проверки", async () => {
  const check = pendingCheck()
  mocks.invoke.mockReturnValueOnce(check.promise)
  const host = document.createElement("div")
  const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(DesktopStartup, null, "Конспекты")))
    expect(host.textContent).toBe("Проверяем обновления")
    expect(mocks.invoke).toHaveBeenCalledWith("desktop_update", { progress: expect.anything() })
    await act(async () => check.resolve())
    expect(host.textContent).toBe("Конспекты")
  } finally {
    await act(async () => root.unmount())
  }
})

it("при истечении времени проверки открывает приложение без уведомления об ошибке", async () => {
  mocks.error.mockClear()
  mocks.invoke.mockRejectedValueOnce(new Error("Истекло время ожидания"))
  const host = document.createElement("div")
  const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(DesktopStartup, null, "Конспекты")))
    expect(host.textContent).toBe("Конспекты")
    expect(mocks.error).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
  }
})

it("показывает ход установки и открывает приложение, если обновление сорвалось", async () => {
  const check = pendingCheck()
  let report: (event: unknown) => void = () => {}
  mocks.error.mockClear()
  mocks.invoke.mockImplementationOnce((_, { progress }: { progress: { send: (event: unknown) => void } }) => {
    report = progress.send
    return check.promise
  })
  const host = document.createElement("div")
  const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(DesktopStartup, null, "Конспекты")))
    await act(async () => report({ phase: "downloading", version: "1.2.3", percent: 42 }))
    expect(host.textContent).toBe("Скачиваем TYPOS 1.2.3")
    expect(host.querySelector("progress")?.value).toBe(42)
    await act(async () => report({ phase: "installing", version: "1.2.3" }))
    expect(host.textContent).toBe("Устанавливаем TYPOS 1.2.3")
    await act(async () => check.reject(new Error("Установка прервана")))
    expect(host.textContent).toBe("Конспекты")
    expect(mocks.error).toHaveBeenCalledOnce()
  } finally {
    await act(async () => root.unmount())
  }
})
