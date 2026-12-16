import { expect, it } from "vitest"
import { fanAngle, noteFanRadius } from "./fanGeometry"

it("сохраняет зазор между соседними кругами при добавлении команд", () => {
  for (const count of [2, 6, 9, 12]) {
    const adjacent = 2 * noteFanRadius(count) * Math.sin((fanAngle(1, count) * Math.PI) / 360)
    expect(adjacent - 44).toBeGreaterThanOrEqual(10)
  }
  expect(noteFanRadius(9)).toBeGreaterThan(noteFanRadius(6))
  expect(noteFanRadius(1)).toBe(noteFanRadius(0))
})
