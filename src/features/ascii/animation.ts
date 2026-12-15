export const ASCII_ANIMATION_FILE_MIB = 64
export const ASCII_ANIMATION_FILE_LIMIT = ASCII_ANIMATION_FILE_MIB * 1024 * 1024
const CELL_LIMIT = 64 * 1024 * 1024

export interface AsciiGlyph {
  char: string
  opacity: number
}

interface GlyphMasks {
  width: number
  height: number
  glyphs: Map<string, Uint8Array>
}

export interface AsciiAnimation {
  cols: number
  rows: number
  fps: number
  cellAspect: number
  fit?: "canvas"
  glyphs: AsciiGlyph[]
  masks?: GlyphMasks
  frames: number
  cells: Uint16Array
}

const integerIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max

const printableGlyph = /^[!-~]$/

function isGlyph(value: unknown): value is AsciiGlyph {
  if (!value || typeof value !== "object") return false
  const { char, opacity } = value as Partial<AsciiGlyph>
  return (
    typeof char === "string" &&
    printableGlyph.test(char) &&
    typeof opacity === "number" &&
    Number.isFinite(opacity) &&
    opacity >= 0 &&
    opacity <= 1
  )
}

function readMasks(value: unknown): GlyphMasks | undefined {
  if (value === undefined) return
  const error = () => new Error("Неверные маски символов ASCII-анимации")
  if (!value || typeof value !== "object") throw error()
  const { width, height, glyphs } = value as Record<string, unknown>
  if (!integerIn(width, 1, 32) || !integerIn(height, 1, 40) || !glyphs || typeof glyphs !== "object") throw error()
  const entries = Object.entries(glyphs)
  const length = width * height
  if (entries.length > 94) throw error()
  const masks = new Map<string, Uint8Array>()
  for (const [char, encoded] of entries) {
    if (!printableGlyph.test(char) || typeof encoded !== "string" || encoded.length !== 4 * Math.ceil(length / 3)) throw error()
    const data = atob(encoded)
    if (data.length !== length) throw error()
    masks.set(
      char,
      Uint8Array.from(data, (pixel) => pixel.charCodeAt(0)),
    )
  }
  return { width, height, glyphs: masks }
}

/** Читает ASCII-анимацию с фиксированной сеткой и прозрачностью глифов. */
export async function loadAsciiAnimation(blob: Blob): Promise<AsciiAnimation> {
  if (blob.size > ASCII_ANIMATION_FILE_LIMIT) throw new Error("Слишком большой файл анимации")
  const source: unknown = JSON.parse(await blob.text())
  if (!source || typeof source !== "object") throw new Error("Ожидается объект ASCII-анимации")
  const { format, version, cols, rows, fps, cellAspect, fit, glyphs, masks, frames, encoding, data } = source as Record<string, unknown>
  if (
    format !== "typos-ascii-animation" ||
    version !== 1 ||
    encoding !== "u16le+gzip+base64" ||
    !integerIn(cols, 1, 512) ||
    !integerIn(rows, 1, 160) ||
    !integerIn(fps, 1, 60) ||
    !integerIn(frames, 2, 1200) ||
    typeof cellAspect !== "number" ||
    !Number.isFinite(cellAspect) ||
    cellAspect < 0.5 ||
    cellAspect > 1 ||
    (fit !== undefined && fit !== "canvas") ||
    !Array.isArray(glyphs) ||
    !glyphs.length ||
    glyphs.length > 8192 ||
    !glyphs.every(isGlyph) ||
    typeof data !== "string" ||
    cols * rows * frames > CELL_LIMIT
  )
    throw new Error("Неверный формат ASCII-анимации")

  const glyphMasks = readMasks(masks)
  const binary = atob(data)
  const compressed = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) compressed[i] = binary.charCodeAt(i)
  const bytes = new Uint8Array(cols * rows * frames * 2)
  const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip")).getReader()
  let offset = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      if (offset + value.length > bytes.length) throw new Error("Данные превышают размер сетки")
      bytes.set(value, offset)
      offset += value.length
    }
    if (offset !== bytes.length) throw new Error("Не хватает данных для кадров")
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }

  const view = new DataView(bytes.buffer)
  const cells = new Uint16Array(bytes.buffer)
  for (let i = 0; i < cells.length; i++) {
    const entry = view.getUint16(i * 2, true)
    if (entry > glyphs.length) throw new Error("Кадр ссылается на неизвестный символ")
    cells[i] = entry
  }
  return {
    cols,
    rows,
    fps,
    cellAspect,
    fit,
    glyphs: glyphs.map(({ char, opacity }) => ({ char, opacity })),
    masks: glyphMasks,
    frames,
    cells,
  }
}
