import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { MemoryRouter, useLocation } from "react-router"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { TooltipProvider } from "@/components/ui/Tooltip"
import { TOOL_DRAG_TYPE } from "@/features/tools/drag"
import type { Board } from "@/types"
import { useVault } from "@/vault/store"
import { BoardCanvas } from "./BoardCanvas"
import { frameRadius } from "./frameGeometry"
import type { BoardFrameShape, BoardNode } from "./model"

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.useFakeTimers()
  vi.spyOn(useVault.getState(), "adoptBoard").mockImplementation(() => {})
  vi.spyOn(useVault.getState(), "saveBoard").mockResolvedValue(null)
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000)
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800)
  vi.stubGlobal("PointerEvent", MouseEvent)
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => null })
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  useVault.setState({ tools: [] })
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, "elementFromPoint")
})

function LocationProbe() {
  const { pathname } = useLocation()
  return createElement("span", { "data-location": "" }, pathname)
}

async function openBoard(shape?: BoardFrameShape, extra: BoardNode[] = []) {
  const frame: BoardNode = { id: "frame", type: "group", x: 100, y: 200, width: 600, height: 140, shape, color: "6", label: "Раздел" }
  const card: BoardNode = { id: "card", type: "text", x: 110, y: 210, width: 580, height: 120, text: "Содержимое" }
  const board: Board = {
    id: "board",
    subjectId: "subject",
    path: "board.md",
    name: "Доска",
    data: { nodes: [frame, card, ...extra], edges: [] },
  }
  await act(async () =>
    root.render(
      createElement(
        MemoryRouter,
        null,
        createElement(LocationProbe),
        createElement(TooltipProvider, null, createElement(BoardCanvas, { board })),
      ),
    ),
  )
  return { frame, card }
}

async function click(label: string) {
  const button = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button).not.toBeNull()
  await act(async () => button!.click())
}

it("открывает большую доску из конспекта у первой рамки и отдельно вписывает всю доску", async () => {
  await openBoard(undefined, [
    { id: "source", type: "text", x: 800, y: 760, width: 420, height: 70, note: { subjectId: "subject", noteId: "note" } },
    { id: "section-0", type: "group", x: 0, y: 0, width: 400, height: 600, label: "Первый раздел" },
    { id: "section-1", type: "group", x: 1440, y: 960, width: 400, height: 800, label: "Последний раздел" },
  ])
  const world = host.querySelector<HTMLElement>("[data-board-canvas] > div")!
  expect(world.style.transform).toBe("translate(36px, 48px) scale(0.85)")
  await click("Показать всё")
  expect(Number(world.style.getPropertyValue("--inv"))).toBeGreaterThan(2)
})

it("помещает маленький заголовок над окружностью даже у вытянутой рамки", async () => {
  const { frame } = await openBoard("circle")
  const label = host.querySelector('[data-node-id="frame"]')!.querySelector<HTMLElement>(".text-center")!
  expect(Number.parseFloat(label.style.bottom)).toBe((frame.height + Math.min(frame.width, frame.height)) / 2)
  expect(label.classList.contains("-translate-x-1/2")).toBe(true)
  expect(label.textContent).toBe("Раздел")
  expect(label.firstElementChild!.getAttribute("style")).toContain("12px")
})

it("размещает заголовок по центру над верхней гранью шестиугольника", async () => {
  const { frame } = await openBoard("hexagon")
  const label = host.querySelector('[data-node-id="frame"] .text-center') as HTMLElement
  const top = frameRadius("hexagon", frame.width, frame.height, 0, -1)
  expect(parseFloat(label.style.bottom)).toBeCloseTo(frame.height / 2 + top)
  expect(label.textContent).toBe("Раздел")
})

it.each<BoardFrameShape | undefined>([undefined, "rectangle", "circle", "hexagon"])(
  "при отдалении накрывает содержимое рамки %s затемнением и убирает его при приближении",
  async (shape) => {
    await openBoard(shape)
    const overlays = () => host.querySelectorAll("[data-frame-overview]")
    expect(overlays()).toHaveLength(0)
    for (let i = 0; i < 6; i++) await click("Уменьшить масштаб")
    expect(overlays()).toHaveLength(1)
    const card = host.querySelector('[data-node-id="card"]')!
    expect(card.compareDocumentPosition(overlays()[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(overlays()[0].classList.contains("pointer-events-none")).toBe(true)
    expect(overlays()[0].querySelector("path")?.getAttribute("fill")).toBe("var(--board-line-6)")
    expect(overlays()[0].textContent).toBe("Раздел")
    expect(host.querySelector('[data-node-id="frame"] .truncate')).toBeNull()
    for (let i = 0; i < 6; i++) await click("Увеличить масштаб")
    expect(overlays()).toHaveLength(0)
  },
)

it("сохраняет размеры новой формы со всем содержимым и отменяет смену формы целиком", async () => {
  const link: BoardNode = {
    id: "link",
    type: "link",
    x: 45,
    y: 205,
    width: 160,
    height: 96,
    url: "https://github.com",
    label: "Репозиторий",
  }
  const { frame, card } = await openBoard(undefined, [link])
  const canvas = host.querySelector<HTMLElement>("[data-board-canvas]")!
  canvas.setPointerCapture = vi.fn()
  await act(async () => {
    host.querySelector('[data-node-id="frame"] path')!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }))
  })
  await act(async () => canvas.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0 })))
  await click("Круг")
  await act(async () => vi.advanceTimersByTimeAsync(600))
  const saved = vi.mocked(useVault.getState().saveBoard).mock.calls.at(-1)![1]
  const fitted = saved.nodes.find((n) => n.id === frame.id)!
  expect(fitted.shape).toBe("circle")
  expect(saved.nodes.find((n) => n.id === card.id)).toEqual(card)
  expect(saved.nodes.find((n) => n.id === link.id)).toEqual(link)
  for (const item of [card, link])
    for (const x of [item.x, item.x + item.width]) {
      for (const y of [item.y, item.y + item.height]) {
        const dx = x - fitted.x - fitted.width / 2
        const dy = y - fitted.y - fitted.height / 2
        const distance = Math.hypot(dx, dy)
        expect(frameRadius(fitted.shape, fitted.width, fitted.height, dx / distance, dy / distance)).toBeGreaterThan(distance)
      }
    }
  await click("Отменить")
  await act(async () => vi.advanceTimersByTimeAsync(600))
  expect(vi.mocked(useVault.getState().saveBoard).mock.calls.at(-1)![1].nodes).toEqual([frame, card, link])
})

it("добавляет на доску ярлык файла проекта, не копируя сам файл", async () => {
  await openBoard()
  const canvas = host.querySelector<HTMLElement>("[data-board-canvas]")!
  const dt = {
    files: [],
    types: [TOOL_DRAG_TYPE],
    getData: (type: string) => (type === TOOL_DRAG_TYPE ? JSON.stringify({ subjectId: "s1", toolId: "t1", name: "Схема.pdf" }) : ""),
  } as unknown as DataTransfer
  const event = new MouseEvent("drop", { bubbles: true, clientX: 500, clientY: 400 })
  Object.defineProperty(event, "dataTransfer", { value: dt })
  await act(async () => canvas.dispatchEvent(event))
  await act(async () => vi.advanceTimersByTimeAsync(600))
  const saved = vi.mocked(useVault.getState().saveBoard).mock.calls.at(-1)![1]
  expect(saved.nodes.find((n) => n.tool)).toMatchObject({
    type: "link",
    label: "Схема.pdf",
    tool: { subjectId: "s1", toolId: "t1" },
  })
})

it("по щелчку на ярлыке открывает файл в его проекте", async () => {
  useVault.setState({
    tools: [
      {
        id: "t1",
        subjectId: "s1",
        path: "s1/Проекты/Схема.pdf",
        name: "Схема.pdf",
        kind: "pdf",
        ext: "pdf",
        icon: "grid",
        html: "",
      },
    ],
  })
  const toolNode: BoardNode = {
    id: "tool",
    type: "link",
    x: 0,
    y: 0,
    width: 160,
    height: 96,
    label: "Схема.pdf",
    tool: { subjectId: "s1", toolId: "t1" },
  }
  await openBoard(undefined, [toolNode])
  const canvas = host.querySelector<HTMLElement>("[data-board-canvas]")!
  canvas.setPointerCapture = vi.fn()
  const surface = host.querySelector('[data-node-id="tool"] [data-link-surface]')!
  await act(async () => surface.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 300, clientY: 300 })))
  await act(async () => canvas.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0, clientX: 300, clientY: 300 })))
  expect(host.querySelector("[data-location]")?.textContent).toBe("/s/s1/t/t1")
})
