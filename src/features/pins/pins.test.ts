import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { MemoryRouter, Route, Routes } from "react-router"
import { expect, it, vi } from "vitest"
import { ReviewPage } from "@/pages/ReviewPage"
import type { Pin } from "@/types"
import { useVault } from "@/vault/store"
import { PinBody } from "./PinCard"
import { openPinEditor, PinEditorDialog } from "./PinEditorDialog"

vi.mock("@/components/ui/LiquidLens", () => ({ useLiquidLens: () => ({ className: "" }) }))
vi.mock("./PinRichText", () => ({
  PinMarkdown: ({ text }: { text: string }) => createElement("p", null, text),
  PinRichTextField: () => null,
}))
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)

const pin: Pin = {
  id: "pin",
  subjectId: "subject",
  path: "Закреп/Вопрос.md",
  title: "Вопрос",
  kind: "content",
  text: "Полный ответ",
  hints: [{ title: "Подсказка", text: "Скрытый текст" }],
  order: 0,
}

it("в компактном закрепе показывает только вопрос, а в полном — ответ и подсказки", () => {
  const compact = renderToStaticMarkup(createElement(PinBody, { pin, compact: true }))
  expect(compact).toContain("Вопрос")
  expect(compact).not.toContain("Полный ответ")
  expect(compact).not.toContain("Скрытый текст")
  const full = renderToStaticMarkup(createElement(PinBody, { pin }))
  expect(full).toContain("Полный ответ")
  expect(full).toContain("Скрытый текст")
})

it("компактный режим сохраняет ссылку закрепа", () => {
  const html = renderToStaticMarkup(createElement(PinBody, { pin: { ...pin, kind: "link", url: "https://example.com" }, compact: true }))
  expect(html).toContain('href="https://example.com/"')
  expect(html).toContain("Вопрос")
})

it.each([true, false])("сохраняет участие текстового закрепа в викторине: %s", async (quiz) => {
  const previous = useVault.getState()
  const updatePin = vi.fn().mockResolvedValue(undefined)
  useVault.setState({ pins: [{ ...pin, quiz: false }], updatePin })
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  try {
    await act(async () => {
      openPinEditor({ subjectId: pin.subjectId, pinId: pin.id })
      root.render(createElement(PinEditorDialog))
    })
    const checkbox = document.querySelector<HTMLInputElement>('input[type="checkbox"]')
    expect(checkbox).not.toBeNull()
    expect(checkbox?.parentElement?.textContent).toContain("Включать в викторину")
    if (quiz) await act(async () => checkbox?.click())
    await act(async () => document.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })))
    expect(updatePin).toHaveBeenCalledWith(pin.id, expect.objectContaining({ kind: "content", quiz }))
  } finally {
    await act(async () => root.unmount())
    host.remove()
    useVault.setState(previous)
  }
})

async function withReview(pins: Pin[], check: (host: HTMLDivElement) => Promise<void>) {
  const previous = useVault.getState()
  useVault.setState({
    pins,
    subjects: [{ id: pin.subjectId, name: "Предмет", color: "blue", icon: "book", order: 0, dir: "Предмет" }],
  })
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  try {
    await act(async () =>
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: [`/s/${pin.subjectId}/review`] },
          createElement(Routes, null, createElement(Route, { path: "/s/:subjectId/review", element: createElement(ReviewPage) })),
        ),
      ),
    )
    await check(host)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    useVault.setState(previous)
  }
}

it("открывает ответ в широком поп-апе, а отметка не закрывает его и не переключает вопросы", () =>
  withReview([pin], async (host) => {
    expect(host.textContent).not.toContain("Полный ответ")
    const card = host.querySelector("article")
    expect(card?.classList.contains("bg-card")).toBe(true)
    expect(card?.className).not.toMatch(/absolute|max-h-|overflow-y-auto|perspective/)
    await act(async () => host.querySelector<HTMLElement>('[aria-label="Показать ответ"]')?.click())
    const popup = document.querySelector<HTMLElement>('[role="dialog"]')
    expect(popup?.textContent).toContain("Полный ответ")
    expect(popup?.classList.contains("bg-card")).toBe(true)
    expect(popup?.classList.contains("glass")).toBe(false)
    expect(popup?.classList.contains("sm:max-w-5xl")).toBe(true)
    expect(popup?.querySelector(".overflow-y-auto")).not.toBeNull()
    expect(card?.textContent).not.toContain("Полный ответ")
    expect(popup?.textContent).not.toContain("Следующие вопросы")
    expect(popup?.textContent).not.toContain("Завершить")
    const remember = popup!.querySelector<HTMLButtonElement>('[aria-label="Помню"]')
    expect(remember?.disabled).toBe(false)
    await act(async () => remember?.click())
    expect(remember?.getAttribute("aria-pressed")).toBe("true")
    expect(document.querySelector('[role="dialog"]')).toBe(popup)
    expect(host.querySelectorAll("article")).toHaveLength(1)
    expect(host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("0")
    expect(host.querySelector('[role="status"][aria-label="Помню"]')).not.toBeNull()
  }))

it("раскрывает подсказки по одной, не показывая ответ", () =>
  withReview([{ ...pin, hints: [...pin.hints!, { title: "Вторая", text: "Ещё немного помощи" }] }], async (host) => {
    expect(host.textContent).not.toContain("Скрытый текст")
    const hintButton = () =>
      Array.from(host.querySelectorAll("button")).find(
        (button) => button.textContent?.includes("подсказка") || button.textContent === "Подсказка",
      )
    await act(async () => hintButton()?.click())
    expect(host.textContent).toContain("Скрытый текст")
    expect(host.textContent).not.toContain("Ещё немного помощи")
    expect(host.textContent).not.toContain("Полный ответ")
    await act(async () => hintButton()?.click())
    expect(host.textContent).toContain("Ещё немного помощи")
    expect(hintButton()).toBeUndefined()
  }))

it("показывает пустое состояние, если в закрепе нет подсказок", () =>
  withReview([{ ...pin, hints: undefined }], async (host) => {
    expect(host.textContent).toContain("Подсказок пока нет")
    expect(Array.from(host.querySelectorAll("button")).some((button) => button.textContent === "Добавить подсказки")).toBe(true)
  }))

it("подхватывает добавленные подсказки без перезапуска викторины", () =>
  withReview([{ ...pin, hints: undefined }], async (host) => {
    expect(host.textContent).toContain("Подсказок пока нет")
    await act(async () => useVault.setState({ pins: [pin] }))
    expect(host.textContent).not.toContain("Подсказок пока нет")
    const hint = Array.from(host.querySelectorAll("button")).find((button) => button.textContent === "Подсказка")
    await act(async () => hint?.click())
    expect(host.textContent).toContain("Скрытый текст")
  }))

it("показывает выбранное число карточек и открывает выбранную в поп-апе", () =>
  withReview([pin, { ...pin, id: "second", title: "Второй вопрос", text: "Второй ответ" }, { ...pin, id: "third" }], async (host) => {
    expect(host.querySelectorAll("article")).toHaveLength(1)
    const count = host.querySelector<HTMLSelectElement>('select[aria-label="Карточек на экране"]')!
    await act(async () => {
      count.value = "2"
      count.dispatchEvent(new Event("change", { bubbles: true }))
    })
    expect(host.querySelectorAll("article")).toHaveLength(2)
    await act(async () => host.querySelectorAll<HTMLElement>('[aria-label="Показать ответ"]')[1].click())
    expect(host.querySelectorAll("article")[0].textContent).not.toContain("Полный ответ")
    const popup = document.querySelector('[role="dialog"]')!
    expect(popup.textContent).toContain("Второй ответ")
    expect(popup.textContent).not.toContain("Полный ответ")
    const remember = popup.querySelector<HTMLButtonElement>('[aria-label="Помню"]')!
    await act(async () => remember.click())
    expect(host.querySelectorAll("article")).toHaveLength(2)
    expect(host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("0")
    expect(host.textContent).toContain("Второй вопрос")
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })))
    const next = Array.from(host.querySelectorAll("button")).filter((button) => button.textContent?.includes("Следующие вопросы"))
    expect(next).toHaveLength(1)
    await act(async () => next[0].click())
    await vi.waitFor(() => {
      expect(host.querySelectorAll("article")).toHaveLength(1)
      expect(host.textContent).not.toContain("Второй вопрос")
    })
    expect(host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("2")
  }))

it("позволяет изменить отметку и учитывает только последнюю при завершении", () =>
  withReview([pin], async (host) => {
    await act(async () => host.querySelector<HTMLElement>('[aria-label="Показать ответ"]')?.click())
    const popup = document.querySelector('[role="dialog"]')!
    const forgotten = popup.querySelector<HTMLButtonElement>('[aria-label="Не помню"]')!
    const remembered = popup.querySelector<HTMLButtonElement>('[aria-label="Помню"]')!
    await act(async () => forgotten.click())
    expect(forgotten.getAttribute("aria-pressed")).toBe("true")
    await act(async () => remembered.click())
    expect(remembered.getAttribute("aria-pressed")).toBe("true")
    expect(forgotten.getAttribute("aria-pressed")).toBe("false")
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })))
    const finish = Array.from(host.querySelectorAll("button")).find((button) => button.textContent?.includes("Завершить"))!
    await act(async () => finish.click())
    await vi.waitFor(() => expect(host.textContent).toContain("Викторина завершена"))
    expect(Array.from(host.querySelectorAll("dl > div")).map((item) => item.textContent)).toEqual(["Помню1", "Не помню0", "Не отмечено0"])
  }))

it("разрешает завершить викторину раньше и честно считает неотмеченные вопросы", () =>
  withReview([pin, { ...pin, id: "second" }], async (host) => {
    const finish = Array.from(host.querySelectorAll("button")).find((button) => button.textContent?.includes("Завершить"))!
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    await act(async () => finish.click())
    await vi.waitFor(() => expect(host.textContent).toContain("Викторина завершена"))
    expect(Array.from(host.querySelectorAll("dl > div")).map((item) => item.textContent)).toEqual(["Помню0", "Не помню0", "Не отмечено2"])
  }))

it("закрывает поп-ап по Escape без изменения прогресса и возвращает фокус карточке", () =>
  withReview([pin], async (host) => {
    const trigger = host.querySelector<HTMLButtonElement>('[aria-label="Показать ответ"]')!
    await act(async () => trigger.click())
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })))
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("0")
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger))
  }))
