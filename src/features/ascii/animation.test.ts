// @vitest-environment node
import { gzipSync } from "node:zlib"
import { expect, it } from "vitest"
import { loadAsciiAnimation } from "./animation"

function file(cells: number[], glyph = { char: "@", opacity: 0.6 }, fit?: string, masks?: unknown) {
  const raw = Buffer.alloc(cells.length * 2)
  cells.forEach((value, index) => raw.writeUInt16LE(value, index * 2))
  return new Blob([
    JSON.stringify({
      format: "typos-ascii-animation",
      version: 1,
      cols: 2,
      rows: 1,
      fps: 60,
      cellAspect: 0.8,
      frames: 2,
      fit,
      masks,
      glyphs: [glyph],
      encoding: "u16le+gzip+base64",
      data: gzipSync(raw).toString("base64"),
    }),
  ])
}

it("читает кадры с прозрачными ячейками и частотой 60 кадров в секунду", async () => {
  const animation = await loadAsciiAnimation(file([0, 1, 1, 0]))
  expect(animation).toMatchObject({ cols: 2, rows: 1, fps: 60, frames: 2 })
  expect(animation.glyphs[0]).toEqual({ char: "@", opacity: 0.6 })
  expect([...animation.cells]).toEqual([0, 1, 1, 0])
})

it("читает ранее сохранённую анимацию без её палитры", async () => {
  const glyph = { char: "@", opacity: 0.6, color: "#ed93b8" }
  const animation = await loadAsciiAnimation(file([0, 1, 1, 0], glyph))
  expect(animation.glyphs[0]).toEqual({ char: "@", opacity: 0.6 })
})

it("принимает настройку размещения на весь холст", async () => {
  const animation = await loadAsciiAnimation(file([0, 1, 1, 0], undefined, "canvas"))
  expect(animation.fit).toBe("canvas")
  await expect(loadAsciiAnimation(file([0, 1, 1, 0], undefined, "stretch"))).rejects.toThrow("Неверный формат ASCII-анимации")
})

it("сохраняет исходную форму символа и проверяет длину его маски", async () => {
  const masks = { width: 2, height: 1, glyphs: { "@": "AP8=" } }
  const animation = await loadAsciiAnimation(file([0, 1, 1, 0], undefined, undefined, masks))
  expect(animation.masks).toMatchObject({ width: 2, height: 1 })
  expect(animation.masks?.glyphs.get("@")).toEqual(Uint8Array.of(0, 255))
  await expect(loadAsciiAnimation(file([0, 1, 1, 0], undefined, undefined, { ...masks, width: 3 }))).rejects.toThrow(
    "Неверные маски символов ASCII-анимации",
  )
})

it("отклоняет лишние, неполные и неизвестные ячейки", async () => {
  await expect(loadAsciiAnimation(file([0, 1, 0, 1, 0]))).rejects.toThrow("Данные превышают размер сетки")
  await expect(loadAsciiAnimation(file([0, 1, 0]))).rejects.toThrow("Не хватает данных для кадров")
  await expect(loadAsciiAnimation(file([0, 2, 0, 1]))).rejects.toThrow("Кадр ссылается на неизвестный символ")
})
