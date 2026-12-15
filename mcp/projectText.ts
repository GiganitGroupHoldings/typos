import { createRequire } from "node:module"
import path from "node:path"
import { Writable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { StringDecoder } from "node:string_decoder"
import JSZip from "jszip"
import { SaxesParser } from "saxes"

const MAX_FILE_BYTES = 50 * 1024 * 1024
const MAX_DOCX_XML_BYTES = 12 * 1024 * 1024
const wordNamespaces = new Set([
  "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  "http://purl.oclc.org/ooxml/wordprocessingml/main",
])

export interface ProjectReadOptions {
  startPage?: number
  pageCount?: number
  offset?: number
  maxChars?: number
}

export async function readProjectText(kind: "pdf" | "docx", blob: Blob, options: ProjectReadOptions) {
  if (blob.size > MAX_FILE_BYTES) throw new Error("Файл больше 50 МБ. Сохрани нужную часть отдельным файлом в «Проектах».")
  const data = new Uint8Array(await blob.arrayBuffer())
  const offset = options.offset ?? 0
  const maxChars = options.maxChars ?? 16_000
  if (kind === "pdf") return readPdf(data, options.startPage ?? 1, options.pageCount ?? 5, offset, maxChars)
  if (options.startPage !== undefined || options.pageCount !== undefined) {
    throw new Error("Для DOCX укажи offset и maxChars. Номера страниц доступны для PDF.")
  }
  const text = await docxText(data)
  const nextOffset = Math.min(offset + maxChars, text.length)
  return {
    text: text.slice(offset, nextOffset),
    totalChars: text.length,
    ...(nextOffset < text.length && { next: { offset: nextOffset } }),
    ...(!text && { warning: "В основном тексте DOCX нет распознанных символов." }),
  }
}

async function docxText(data: Uint8Array) {
  const zip = await JSZip.loadAsync(data).catch(() => {
    throw new Error("Не удалось открыть DOCX. Проверь, что файл открывается в Word, и попробуй снова.")
  })
  const document = zip.file("word/document.xml")
  if (!document) throw new Error("В DOCX не найден основной документ. Проверь формат файла.")

  const parser = new SaxesParser({ xmlns: true })
  const decoder = new StringDecoder("utf8")
  const parts: string[] = []
  let readingText = false
  let size = 0
  parser.on("doctype", () => {
    throw new Error("DOCX содержит недопустимый DTD.")
  })
  parser.on("opentag", ({ uri, local }) => {
    if (!wordNamespaces.has(uri)) return
    if (local === "t") readingText = true
    if (local === "tab") parts.push("\t")
    if (local === "br" || local === "cr") parts.push("\n")
  })
  parser.on("text", (text) => {
    if (readingText) parts.push(text)
  })
  parser.on("closetag", ({ uri, local }) => {
    if (!wordNamespaces.has(uri)) return
    if (local === "t") readingText = false
    if (local === "p" || local === "tr") parts.push("\n")
    if (local === "tc") parts.push("\t")
  })
  await pipeline(
    document.nodeStream(),
    new Writable({
      write(chunk: Buffer, _encoding, callback) {
        size += chunk.length
        try {
          if (size > MAX_DOCX_XML_BYTES) throw new Error("Текст DOCX больше допустимого размера. Раздели документ на несколько файлов.")
          parser.write(decoder.write(chunk))
          callback()
        } catch (error) {
          callback(error instanceof Error ? error : new Error(String(error)))
        }
      },
    }),
  )
  parser.write(decoder.end()).close()
  return parts
    .join("")
    .replace(/\n\t/g, "\t")
    .replace(/\t+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

async function readPdf(data: Uint8Array, startPage: number, count: number, offset: number, maxChars: number) {
  const { getDocument, VerbosityLevel } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const packageDir = path.dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"))
  const task = getDocument({
    data,
    cMapUrl: path.join(packageDir, "cmaps") + "/",
    standardFontDataUrl: path.join(packageDir, "standard_fonts") + "/",
    useWorkerFetch: false,
    useSystemFonts: false,
    useWasm: false,
    verbosity: VerbosityLevel.ERRORS,
  })

  try {
    const pdf = await task.promise.catch((error: unknown) => {
      if (error instanceof Error && error.name === "PasswordException")
        throw new Error("PDF защищён паролем. Добавь в «Проекты» копию, которую можно открыть без пароля.")
      throw new Error("Не удалось открыть PDF. Проверь, что файл открывается в просмотрщике, и попробуй снова.")
    })
    if (startPage > pdf.numPages) throw new Error(`В PDF всего ${pdf.numPages} стр. Укажи меньший startPage.`)
    const pages: { page: number; text: string }[] = []
    const lastPage = Math.min(pdf.numPages, startPage + count - 1)
    let remaining = maxChars
    let next: { startPage: number; offset?: number } | undefined
    for (let number = startPage; number <= lastPage && remaining > 0; number++) {
      const page = await pdf.getPage(number)
      const from = number === startPage ? offset : 0
      const reader = page.streamTextContent().getReader()
      let seen = 0
      let text = ""
      try {
        for (;;) {
          const chunk = await reader.read()
          if (chunk.done) break
          if (text.length > remaining) continue
          for (const item of chunk.value.items) {
            if (!("str" in item)) continue
            const part = item.str + (item.hasEOL ? "\n" : " ")
            const start = Math.max(0, from - seen)
            seen += part.length
            text += part.slice(start, start + remaining + 1 - text.length)
            if (text.length > remaining) break
          }
        }
      } finally {
        reader.releaseLock()
        page.cleanup()
      }
      const clipped = text.slice(0, remaining)
      pages.push({ page: number, text: text.length > remaining ? clipped : clipped.trimEnd() })
      if (text.length > remaining) {
        next = { startPage: number, offset: from + clipped.length }
        break
      }
      remaining -= clipped.length
      if (number < pdf.numPages) next = { startPage: number + 1 }
      else next = undefined
    }
    return {
      pageCount: pdf.numPages,
      pages,
      ...(next && { next }),
      ...(pages.every((page) => !page.text.trim()) && { warning: "На выбранных страницах нет извлечённого текста. Для скана нужен OCR." }),
    }
  } finally {
    await task.destroy()
  }
}
