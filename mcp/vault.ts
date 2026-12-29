import path from "node:path"
import katex from "katex"
import sharp from "sharp"
import { normalizeMarkdownMath } from "@/editor/texImport"
import { boardText } from "@/features/boards/model"
import { SUBJECT_COLOR_IDS } from "@/lib/subjectPalette"
import { basename, joinPath, type VaultAdapter } from "@/storage/VaultAdapter"
import type { Board, Note, PinHint, Subject, SubjectColor, SubjectIcon, Tool, ToolIcon } from "@/types"
import { genId, NOTES_DIR, SUBFOLDERS_DIR } from "@/vault/format"
import * as repo from "@/vault/repo"
import { boardForModel, editBoard, type BoardEdit } from "./boards"
import { fetchPublic } from "./fetchPublic"
import { LocalFiles } from "./localFiles"
import { readProjectText, type ProjectReadOptions } from "./projectText"

const MAX_IMAGE = 25 * 1024 * 1024
const norm = (s: string) => s.toLowerCase().replaceAll("ё", "е").trim()
const folderPath = (subject: Subject) => subject.dir.replaceAll(`/${SUBFOLDERS_DIR}/`, "/")
const folderRef = (ref: string) => ref.split("/").map(norm).join("/")
const subtree = (subjects: Subject[], root: Subject) =>
  new Set(subjects.filter((s) => s.id === root.id || s.dir.startsWith(`${root.dir}/${SUBFOLDERS_DIR}/`)).map((s) => s.id))
const projectInfo = (tool: Tool) => ({ id: tool.id, name: tool.name, kind: tool.kind, file: basename(tool.path) })

export type UpdateMode = "replace" | "append" | "replace_section"

type NoteSnapshot = {
  id: string
  subject: string
  title: string
  path: string
  updated: string
} & Record<string, unknown>

export class StudyVault {
  readonly a: VaultAdapter

  readonly remote: boolean

  readonly files: LocalFiles

  constructor(adapter: VaultAdapter, options: { remote?: boolean; files?: LocalFiles } = {}) {
    this.a = adapter
    this.remote = options.remote ?? false
    this.files = options.remote ? new LocalFiles([]) : (options.files ?? new LocalFiles([]))
  }

  private load = () => repo.loadVault(this.a, { includeProjectSizes: false })

  private subject(data: repo.VaultData, ref: string): Subject {
    const requested = folderRef(ref)
    const paths = data.subjects.filter((x) => folderRef(folderPath(x)) === requested)
    const matches = data.subjects.filter((x) => norm(x.name) === requested)
    const s =
      data.subjects.find((x) => x.id === ref) ??
      paths.find((x) => folderPath(x) === ref.trim()) ??
      (paths.length === 1 ? paths[0] : undefined) ??
      (matches.length === 1 ? matches[0] : undefined)
    if (!s && (paths.length > 1 || matches.length > 1))
      throw new Error(`Несколько папок с названием «${ref}». Укажи id или путь из list_subjects.`)
    if (!s) throw new Error(`Нет предмета «${ref}». Есть: ${data.subjects.map((x) => x.name).join(", ") || "пока ни одного"}`)
    return s
  }

  private note(data: repo.VaultData, id: string): Note {
    const n = data.notes.find((x) => x.id === id)
    if (!n) throw new Error(`Нет конспекта с id «${id}». Получи id через get_subject или search.`)
    return n
  }

  private board(data: repo.VaultData, id: string): Board {
    const b = data.boards.find((x) => x.id === id)
    if (!b) throw new Error(`Нет доски с id «${id}». Получи id через get_subject или search.`)
    return b
  }

  async listSubjects() {
    const d = await this.load()
    return d.subjects.map((s) => ({
      id: s.id,
      name: s.name,
      folderPath: folderPath(s),
      color: s.color,
      ...(s.customColor ? { customColor: s.customColor } : {}),
      ...(s.parentId ? { parentId: s.parentId } : {}),
      icon: s.icon,
      notes: d.notes.filter((n) => n.subjectId === s.id).length,
      pins: d.pins.filter((p) => p.subjectId === s.id).length,
      tools: d.tools.filter((t) => t.subjectId === s.id).length,
      boards: d.boards.filter((b) => b.subjectId === s.id).length,
    }))
  }

  async createSubject(input: { name: string; color?: SubjectColor; icon?: SubjectIcon }) {
    const d = await this.load()
    const roots = d.subjects.filter((s) => !s.parentId)
    const existing = roots.find((s) => norm(s.name) === norm(input.name))
    if (existing) return { id: existing.id, name: existing.name, created: false }
    const used = new Set(roots.map((s) => s.color))
    const color = input.color ?? SUBJECT_COLOR_IDS.find((c) => !used.has(c)) ?? SUBJECT_COLOR_IDS[roots.length % SUBJECT_COLOR_IDS.length]
    const order = Math.max(-1, ...roots.map((s) => s.order)) + 1
    const s = await repo.createSubject(this.a, { name: input.name, color, icon: input.icon ?? "book" }, order)
    return { id: s.id, name: s.name, created: true }
  }

  async getSubject(ref: string, recursive = false) {
    const d = await this.load()
    const s = this.subject(d, ref)
    const descendants = recursive ? subtree(d.subjects, s) : new Set([s.id])
    const folders = new Map(d.subjects.map((folder) => [folder.id, folderPath(folder)]))
    const location = (id: string) => ({ subjectId: id, folderPath: folders.get(id) })
    return {
      id: s.id,
      name: s.name,
      folderPath: folderPath(s),
      ...(s.parentId ? { parentId: s.parentId } : {}),
      subfolders: d.subjects
        .filter((child) => (recursive ? child.id !== s.id && descendants.has(child.id) : child.parentId === s.id))
        .map((child) => ({ id: child.id, name: child.name, parentId: child.parentId, folderPath: folderPath(child) })),
      notes: d.notes
        .filter((n) => descendants.has(n.subjectId))
        .sort((x, y) => y.updated.localeCompare(x.updated))
        .map((n) => ({
          id: n.id,
          title: n.title,
          updated: n.updated,
          excerpt: n.excerpt,
          ...location(n.subjectId),
          ...(n.meta.parentNoteId ? { parentNoteId: n.meta.parentNoteId } : {}),
          ...(n.meta.source ? { source: n.meta.source } : {}),
        })),
      pins: d.pins
        .filter((p) => descendants.has(p.subjectId))
        .map((p) => ({
          id: p.id,
          title: p.title,
          tex: p.tex,
          text: p.text,
          hints: p.hints,
          order: p.order,
          kind: p.kind,
          quiz: p.quiz,
          url: p.url,
          icon: p.icon,
          ...location(p.subjectId),
        })),
      tools: d.tools.filter((t) => descendants.has(t.subjectId)).map((t) => ({ ...projectInfo(t), ...location(t.subjectId) })),
      boards: d.boards
        .filter((b) => descendants.has(b.subjectId))
        .map((b) => ({ id: b.id, name: b.name, nodes: b.data.nodes.length, edges: b.data.edges.length, ...location(b.subjectId) })),
    }
  }

  async readNote(id: string): Promise<NoteSnapshot & { markdown: string }>
  async readNote(id: string, options: { blocks: true }): Promise<NoteSnapshot & { blocks: { id: number; markdown: string }[] }>
  async readNote(
    id: string,
    options?: { blocks?: boolean },
  ): Promise<NoteSnapshot & { markdown?: string; blocks?: { id: number; markdown: string }[] }>
  async readNote(id: string, options: { blocks?: boolean } = {}) {
    const d = await this.load()
    const n = this.note(d, id)
    const s = d.subjects.find((x) => x.id === n.subjectId)!
    const meta: NoteSnapshot = { id: n.id, subject: s.name, title: n.title, path: n.path, updated: n.updated, ...n.meta }
    if (options.blocks) return { ...meta, blocks: markdownBlocks(n.body).map((markdown, index) => ({ id: index + 1, markdown })) }
    return { ...meta, markdown: n.body }
  }

  async readProject(id: string, options: ProjectReadOptions) {
    const data = await this.load()
    const project = data.tools.find((item) => item.id === id)
    if (!project) throw new Error(`Нет файла проекта с id «${id}». Получи id через get_subject или search.`)
    if (project.kind !== "pdf" && project.kind !== "docx")
      throw new Error("Чтение текста доступно для файлов DOCX и PDF. Проверь поле kind в списке проектов.")
    const file = await this.a.readBlob(project.path)
    if (!file) throw new Error("Файл проекта не найден. Обнови список проектов и попробуй ещё раз.")
    const subject = data.subjects.find((item) => item.id === project.subjectId)
    return {
      ...projectInfo(project),
      subjectId: project.subjectId,
      folderPath: subject && folderPath(subject),
      ...(await readProjectText(project.kind, file, options)),
    }
  }

  async createNote(input: { subject: string; title: string; markdown: string; source?: string }) {
    const d = await this.load()
    const s = this.subject(d, input.subject)
    const { body, warnings } = await this.prepare(s, composeBody(input.markdown, input.title))
    const same = input.source ? d.notes.find((n) => n.subjectId === s.id && n.meta.source === input.source) : undefined
    if (same) {
      const saved = await repo.saveNote(this.a, same, body)
      return { id: saved.id, path: saved.path, action: "updated" as const, warnings }
    }
    const created = await repo.createNote(this.a, s, body)
    const saved = input.source ? await repo.saveNote(this.a, { ...created, meta: { source: input.source } }, body) : created
    return { id: saved.id, path: saved.path, action: "created" as const, warnings }
  }

  async updateNote(input: { id: string; mode: UpdateMode; markdown: string; section?: string }) {
    const d = await this.load()
    const n = this.note(d, input.id)
    const s = d.subjects.find((x) => x.id === n.subjectId)!
    let next: string
    if (input.mode === "replace") {
      next = composeBody(input.markdown, /^#\s/.test(input.markdown.trimStart()) ? undefined : n.title)
    } else if (input.mode === "append") {
      next = `${n.body.trimEnd()}\n\n${normalizeMarkdownMath(input.markdown).trim()}\n`
    } else {
      if (!input.section) throw new Error("Для replace_section нужен section — текст заголовка раздела")
      next = replaceSection(n.body, input.section, normalizeMarkdownMath(input.markdown))
    }
    const { body, warnings } = await this.prepare(s, next)
    const saved = await repo.saveNote(this.a, n, body)
    return { id: saved.id, path: saved.path, title: saved.title, warnings }
  }

  private async prepare(s: Subject, body: string) {
    const warnings: string[] = []
    const localized = await this.localizeImages(s, body, warnings)
    warnings.push(...checkMarkdown(localized))
    return { body: localized, warnings }
  }

  private async localizeImages(s: Subject, md: string, warnings: string[]) {
    const re = /!\[([^\]]*)\]\(((?:https?:\/\/|data:image\/)[^)\s]+)\)/g
    let out = md
    for (const [whole, alt, src] of md.matchAll(re)) {
      try {
        if (this.remote && !src.startsWith("data:")) throw new Error("Передай картинку через add_image в формате data:image/…;base64")
        const rel = await this.saveImage(s, src)
        out = out.replace(whole, `![${alt}](${rel})`)
      } catch (e) {
        warnings.push(
          `Не удалось скачать картинку (${src.slice(0, 80)}): ${(e as Error).message}. В приложении внешние ссылки на картинки не показываются.`,
        )
      }
    }
    return out
  }

  async addImage(input: { subject: string; source: string; alt?: string }) {
    if (this.remote && !input.source.startsWith("data:"))
      throw new Error("Удалённый MCP принимает картинки только в формате data:image/…;base64")
    const s = this.subject(await this.load(), input.subject)
    const rel = await this.saveImage(s, input.source)
    return { markdown: `![${input.alt ?? ""}](${rel})`, path: joinPath(s.dir, NOTES_DIR, rel) }
  }

  private async saveImage(s: Subject, source: string) {
    const { data, ext } = await toWebImage(await loadImage(source, this.files))
    const rel = `assets/${genId()}.${ext}`
    await this.a.writeBlob(joinPath(s.dir, NOTES_DIR, rel), new Blob([new Uint8Array(data)]))
    return rel
  }

  async listPins(input: { subject: string; recursive?: boolean }) {
    const d = await this.load()
    const s = this.subject(d, input.subject)
    const ids = input.recursive ? subtree(d.subjects, s) : new Set([s.id])
    const folders = new Map(d.subjects.map((folder) => [folder.id, folderPath(folder)]))
    return d.pins
      .filter((p) => ids.has(p.subjectId))
      .sort((x, y) => x.order - y.order || x.title.localeCompare(y.title, "ru"))
      .map((p) => ({ id: p.id, title: p.title, kind: p.kind ?? "content", order: p.order, folderPath: folders.get(p.subjectId) }))
  }

  async createPin(input: { subject: string } & repo.PinInput) {
    const d = await this.load()
    const s = this.subject(d, input.subject)
    const warnings = checkPin(input.tex, input.text, input.hints)
    const order = Math.max(-1, ...d.pins.filter((p) => p.subjectId === s.id).map((p) => p.order)) + 1
    const p = await repo.createPin(this.a, s, input, order)
    return { id: p.id, path: p.path, warnings }
  }

  async createPins(input: { subject: string; pins: PinDraft[] }) {
    const d = await this.load()
    const s = this.subject(d, input.subject)
    let order = Math.max(-1, ...d.pins.filter((p) => p.subjectId === s.id).map((p) => p.order)) + 1
    const ids: string[] = []
    const warnings: string[] = []
    for (const draft of input.pins) {
      const { fromBlocks, ...pin } = draft
      if (fromBlocks) {
        const note = this.note(d, fromBlocks.noteId)
        const blocks = markdownBlocks(note.body)
        const from = fromBlocks.fromBlock
        const to = fromBlocks.toBlock ?? from
        if (from < 1 || to < from || to > blocks.length)
          throw new Error(`Неверный диапазон блоков ${from}..${to} у конспекта «${note.title}»: всего блоков ${blocks.length}.`)
        pin.text = [pin.text?.trim(), blocks.slice(from - 1, to).join("\n\n")].filter(Boolean).join("\n\n")
      }
      if (!pin.text && !pin.tex && pin.kind !== "link") throw new Error(`У закрепа «${pin.title}» нет текста: передай text или fromBlocks.`)
      warnings.push(...checkPin(pin.tex, pin.text, pin.hints).map((w) => `${pin.title}: ${w}`))
      const created = await repo.createPin(this.a, s, pin, order++)
      ids.push(created.id)
    }
    return { created: ids.length, ids, warnings }
  }

  async updatePin(input: { id: string } & Partial<repo.PinInput>) {
    const d = await this.load()
    const p = d.pins.find((x) => x.id === input.id)
    if (!p) throw new Error(`Нет карточки с id «${input.id}»`)
    const next = {
      title: input.title ?? p.title,
      tex: input.tex ?? p.tex,
      text: input.text ?? p.text,
      hints: input.hints ?? p.hints,
      kind: input.kind ?? p.kind,
      quiz: input.quiz ?? p.quiz,
      url: input.url ?? p.url,
      icon: input.icon ?? p.icon,
    }
    const saved = await repo.updatePin(this.a, p, next)
    return { id: saved.id, path: saved.path, warnings: checkPin(next.tex, next.text, next.hints) }
  }

  async importTool(input: { subject: string; name: string; html: string; icon?: ToolIcon }) {
    const s = this.subject(await this.load(), input.subject)
    const t = await repo.importTool(this.a, s, { name: input.name, html: input.html, icon: input.icon ?? "calculator" })
    return { id: t.id, path: t.path }
  }

  async addProjectFile(input: { subject: string; fileName: string; data: Uint8Array; title?: string }) {
    const s = this.subject(await this.load(), input.subject)
    const t = await repo.importProjectFile(this.a, s, {
      name: path.basename(input.fileName),
      blob: new Blob([new Uint8Array(input.data)]),
      title: input.title,
    })
    return { id: t.id, path: t.path, kind: t.kind }
  }

  async readBoard(id: string) {
    const d = await this.load()
    const b = this.board(d, id)
    const s = d.subjects.find((x) => x.id === b.subjectId)!
    return { id: b.id, subject: s.name, name: b.name, path: b.path, ...boardForModel(b.data) }
  }

  async createBoard(input: { subject: string; name: string } & BoardEdit) {
    const s = this.subject(await this.load(), input.subject)
    const { data, ids } = await editBoard({ nodes: [], edges: [] }, input)
    const b = await repo.createBoard(this.a, s, input.name, data)
    return { id: b.id, path: b.path, nodes: ids, warnings: checkBoard(data, ids) }
  }

  async updateBoard(input: { id: string; name?: string } & BoardEdit) {
    const d = await this.load()
    let b = this.board(d, input.id)
    const { data, ids } = await editBoard(b.data, input)
    b = await repo.saveBoard(this.a, b, data)
    if (input.name?.trim()) b = await repo.renameBoard(this.a, b, input.name)
    return { id: b.id, path: b.path, name: b.name, nodes: ids, warnings: checkBoard(data, ids) }
  }

  async search(input: { query: string; subject?: string; limit?: number }) {
    const d = await this.load()
    const only = input.subject ? subtree(d.subjects, this.subject(d, input.subject)) : undefined
    const terms = norm(input.query).split(/\s+/).filter(Boolean)
    if (!terms.length) return []
    const subjects = new Map(d.subjects.map((s) => [s.id, s]))
    const hits: {
      kind: "note" | "pin" | "board" | "project"
      id: string
      subject?: string
      folderPath?: string
      title: string
      snippet: string
      score: number
    }[] = []
    const consider = (kind: (typeof hits)[number]["kind"], id: string, subjectId: string, title: string, text: string) => {
      if (only && !only.has(subjectId)) return
      const hay = norm(`${title}\n${text}`)
      if (!terms.every((t) => hay.includes(t))) return
      const score = terms.reduce((sum, t) => sum + hay.split(t).length - 1 + (norm(title).includes(t) ? 5 : 0), 0)
      const at = Math.max(0, hay.indexOf(terms[0]) - 60)
      const snippet = `${at > 0 ? "…" : ""}${`${title}\n${text}`
        .slice(at, at + 180)
        .replace(/\s+/g, " ")
        .trim()}…`
      const folder = subjects.get(subjectId)
      hits.push({ kind, id, subject: folder?.name, folderPath: folder && folderPath(folder), title, snippet, score })
    }
    for (const n of d.notes) consider("note", n.id, n.subjectId, n.title, n.body)
    for (const p of d.pins) {
      const hints = (p.hints ?? []).map((hint) => `${hint.title}\n${hint.text}`).join("\n")
      consider("pin", p.id, p.subjectId, p.title, `${p.tex ?? ""}\n${p.text ?? ""}\n${hints}`)
    }
    for (const b of d.boards) consider("board", b.id, b.subjectId, b.name, boardText(b.data))
    for (const t of d.tools) consider("project", t.id, t.subjectId, t.name, basename(t.path))
    return hits.sort((x, y) => y.score - x.score).slice(0, input.limit ?? 20)
  }

  async trash(input: { kind: "note" | "pin" | "tool" | "board"; id: string }) {
    const d = await this.load()
    const list = { note: d.notes, pin: d.pins, tool: d.tools, board: d.boards }[input.kind]
    const item = list.find((x) => x.id === input.id)
    if (!item) throw new Error(`Не найдено: ${input.kind} «${input.id}»`)
    const trashPath = await repo.trashEntry(this.a, item.path)
    return { moved: item.path, trash: trashPath, note: "Вернуть можно в приложении: Корзина → Восстановить (30 дней)." }
  }
}

export function composeBody(markdown: string, title?: string): string {
  let md = normalizeMarkdownMath(markdown.replace(/\r\n/g, "\n")).trim()
  const h1 = md.match(/^#\s+.*(\n|$)/)
  if (title?.trim()) {
    if (h1) md = md.slice(h1[0].length).trimStart()
    md = `# ${title.trim()}${md ? `\n\n${md}` : ""}`
  } else if (!h1) {
    throw new Error("Нужен заголовок: передай title или начни markdown с «# Заголовок»")
  }
  return `${md}\n`
}

export function replaceSection(body: string, section: string, markdown: string): string {
  const lines = body.split("\n")
  const heading = (l: string) => l.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/)
  const start = lines.findIndex((l) => {
    const h = heading(l)
    return h && norm(h[2]) === norm(section)
  })
  if (start < 0) {
    const all = lines
      .map(heading)
      .filter(Boolean)
      .map((h) => h![2])
    throw new Error(`Нет раздела «${section}». Заголовки: ${all.join(" | ")}`)
  }
  const level = heading(lines[start])![1].length
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    const h = heading(lines[i])
    if (h && h[1].length <= level) {
      end = i
      break
    }
  }
  const md = markdown.trim()
  const head = heading(md.split("\n")[0]) ? [] : [lines[start], ""]
  return [...lines.slice(0, start), ...head, md, "", ...lines.slice(end)].join("\n").replace(/\n{3,}/g, "\n\n")
}

export function checkMarkdown(md: string): string[] {
  const warnings: string[] = []
  const tryTex = (tex: string, where: string) => {
    try {
      katex.renderToString(tex, { throwOnError: true, strict: "ignore", displayMode: true })
    } catch (e) {
      warnings.push(`${where}: формула «${tex.trim().slice(0, 60)}» — ${(e as Error).message.replace(/^KaTeX parse error: /, "")}`)
    }
  }

  const rest = md.replace(/\$\$([\s\S]+?)\$\$/g, (m, tex: string) => {
    tryTex(tex, `Блок у строки ${md.slice(0, md.indexOf(m)).split("\n").length}`)
    return "\n".repeat(m.split("\n").length - 1)
  })
  let fence = false
  rest.split("\n").forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    if (fence || /^\s*(```|~~~)/.test(line)) return
    const leftover = line.replace(/`[^`]*`/g, "").replace(/\$([^$\n]+)\$/g, (_m, tex: string) => {
      tryTex(tex, `Строка ${i + 1}`)
      return ""
    })
    if (/(?<!\\)\$/.test(leftover))
      warnings.push(`Строка ${i + 1}: непарный «$» — редактор не поймёт формулу. Для знака доллара пиши «\\$».`)
  })
  return warnings
}

function checkBoard(data: { nodes: { id: string; text?: string }[] }, ids: string[]): string[] {
  return data.nodes.filter((n) => ids.includes(n.id) && n.text).flatMap((n) => checkMarkdown(n.text!).map((w) => `Узел ${n.id}: ${w}`))
}

function checkPin(tex?: string, text?: string, hints?: PinHint[]): string[] {
  const w: string[] = []
  if (tex) w.push(...checkMarkdown(`$$\n${tex}\n$$`))
  if (text) w.push(...checkMarkdown(text))
  for (const hint of hints ?? []) w.push(...checkMarkdown(hint.text).map((warning) => `Подсказка «${hint.title}»: ${warning}`))
  return w
}

export interface PinDraft extends repo.PinInput {
  fromBlocks?: { noteId: string; fromBlock: number; toBlock?: number }
}

/** Делит Markdown конспекта на блоки по пустым строкам вне ограждённых блоков кода. */
export function markdownBlocks(markdown: string): string[] {
  const blocks: string[] = []
  let current: string[] = []
  let fence = false
  const flush = () => {
    const text = current.join("\n").trim()
    if (text) blocks.push(text)
    current = []
  }
  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    if (!fence && !line.trim()) {
      flush()
      continue
    }
    current.push(line)
  }
  flush()
  return blocks
}

async function loadImage(source: string, files: LocalFiles): Promise<Buffer> {
  if (source.startsWith("data:")) {
    const m = source.match(/^data:image\/[\w+.-]+;base64,(.+)$/)
    if (!m) throw new Error("Ожидался data:image/…;base64,…")
    return Buffer.from(m[1], "base64")
  }
  if (/^https?:\/\//i.test(source)) {
    const { body, type } = await fetchPublic(source, { maxBytes: MAX_IMAGE })
    if (type && !/^(image\/|application\/octet-stream)/.test(type)) throw new Error(`Это не картинка (${type})`)
    return body
  }
  if (!/\.(png|jpe?g|gif|webp|bmp|svg|avif|tiff?)$/i.test(source))
    throw new Error("Локальный файл должен быть картинкой (png, jpg, gif, webp, svg…)")
  return files.read(source, MAX_IMAGE)
}

async function toWebImage(buf: Buffer): Promise<{ data: Buffer; ext: string }> {
  const meta = await sharp(buf, { animated: true }).metadata()
  if (meta.format === "svg") return { data: buf, ext: "svg" }
  if (meta.format === "gif" && (meta.pages ?? 1) > 1) return { data: buf, ext: "gif" }
  const data = await sharp(buf)
    .rotate()
    .resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 90 })
    .toBuffer()
  return { data, ext: "webp" }
}
