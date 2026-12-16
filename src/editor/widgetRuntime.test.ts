import { expect, it } from "vitest"
import { expandWidgetScrollers, widgetRuntime } from "./widgetRuntime"

it("раскрывает вложенную вертикальную обёртку, но сохраняет горизонтальную прокрутку и поля ввода", () => {
  const area = document.createElement("section")
  area.innerHTML = `
    <div style="max-height:300px;overflow-x:auto;overflow-y:scroll"></div>
    <textarea style="max-height:100px;overflow-y:auto"></textarea>
    <div style="max-height:300px;overflow-y:hidden"></div>
    <div style="max-height:300px;overflow-x:auto;overflow-y:auto"></div>
  `
  const [panel, input, clipped, table] = Array.from(area.children) as HTMLElement[]
  for (const element of [panel, input, clipped, table]) {
    Object.defineProperties(element, {
      clientHeight: { value: 300 },
      scrollHeight: { value: element === table ? 300 : 900 },
    })
  }
  expandWidgetScrollers(area)
  expect(panel.style.maxHeight).toBe("none")
  expect(panel.style.overflowY).toBe("auto")
  expect(panel.style.overflowX).toBe("auto")
  expect(input.style.maxHeight).toBe("100px")
  expect(clipped.style.maxHeight).toBe("300px")
  expect(table.style.maxHeight).toBe("300px")
})

it("прячет полосы прокрутки и не добавляет их высоту к размеру виджета", () => {
  const code = widgetRuntime(false)
  expect(code).toContain("scrollbar-width: none")
  expect(code).toContain("::-webkit-scrollbar { display: none")
  expect(code).toContain("overflow: hidden")
  expect(code).not.toContain("innerHeight - root.clientHeight")
  expect(code).toContain("typos:widget-edit")
})
