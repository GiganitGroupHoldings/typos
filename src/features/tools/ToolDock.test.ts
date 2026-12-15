import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { MemoryRouter } from "react-router"
import { expect, it } from "vitest"
import { TooltipProvider } from "@/components/ui/Tooltip"
import type { Tool } from "@/types"
import { ToolDock } from "./ToolDock"

it("разрешает перенос большого списка проектов внутри карточки и сохраняет размер и доступность файлов", () => {
  const tools: Tool[] = Array.from({ length: 40 }, (_, i) => ({
    id: `tool-${i}`,
    subjectId: "subject",
    path: `subject/Проекты/Файл-${i}.pdf`,
    name: `Файл ${i}`,
    kind: "pdf",
    ext: "pdf",
    icon: "grid",
    html: "",
  }))
  const host = document.createElement("div")
  host.innerHTML = renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(TooltipProvider, null, createElement(ToolDock, { tools }))),
  )

  const dock = host.firstElementChild!
  expect(dock.classList.contains("max-w-full")).toBe(true)
  expect(dock.classList.contains("flex-wrap")).toBe(true)
  expect(dock.classList.contains("overflow-hidden")).toBe(false)
  const links = Array.from(dock.querySelectorAll("a"))
  expect(links).toHaveLength(tools.length)
  for (const [i, link] of links.entries()) {
    expect(link.classList.contains("shrink-0")).toBe(true)
    expect(link.style.width).toBe("48px")
    expect(link.style.height).toBe("48px")
    expect(link.getAttribute("href")).toBe(`/s/subject/t/tool-${i}`)
    expect(link.getAttribute("aria-label")).toBe(tools[i].name)
  }
})
