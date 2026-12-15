import type { VaultAdapter } from "@/storage/VaultAdapter"
import type { Subject } from "@/types"
import { SYSTEM_DIR } from "./format"

export interface HomeFolder {
  id: string
  name: string
  subjectIds: string[]
}

export type HomeFolderItem = { kind: "subject" | "group"; id: string }

/** Объединяет карточки без перемещения файлов и сохраняет существующее имя общей папки. */
export function combineHomeFolders(
  folders: HomeFolder[],
  subjects: Subject[],
  source: HomeFolderItem,
  target: HomeFolderItem,
  newFolder: Pick<HomeFolder, "id" | "name">,
): { folders: HomeFolder[]; folder: HomeFolder } {
  if (source.kind === target.kind && source.id === target.id) throw new Error("Выбери другую папку для объединения.")
  const members = (item: HomeFolderItem) => {
    if (item.kind === "group") {
      const folder = folders.find((folder) => folder.id === item.id)
      if (!folder) throw new Error("Папка уже изменилась. Выбери её ещё раз.")
      return folder.subjectIds
    }
    if (!subjects.some((subject) => subject.id === item.id && !subject.parentId)) {
      throw new Error("Папка уже изменилась. Выбери её ещё раз.")
    }
    return [item.id]
  }
  const subjectIds = [...new Set([...members(target), ...members(source)])]
  const existing = folders.find((folder) =>
    target.kind === "group" ? folder.id === target.id : source.kind === "group" && folder.id === source.id,
  )
  const folder = { ...(existing ?? newFolder), subjectIds }
  const removed = new Set([source, target].filter((item) => item.kind === "group").map((item) => item.id))
  const remaining = folders
    .filter((item) => !removed.has(item.id))
    .map((item) => ({ ...item, subjectIds: item.subjectIds.filter((id) => !subjectIds.includes(id)) }))
  const position = existing ? folders.slice(0, folders.indexOf(existing)).filter((item) => !removed.has(item.id)).length : remaining.length
  remaining.splice(Math.min(position, remaining.length), 0, folder)
  return { folders: remaining, folder }
}

const PATH = `${SYSTEM_DIR}/home-folders.json`

export async function readHomeFolders(adapter: VaultAdapter): Promise<HomeFolder[]> {
  const text = await adapter.readText(PATH)
  if (!text) return []
  const value: unknown = JSON.parse(text)
  if (!Array.isArray(value)) throw new Error("Не удалось прочитать большие папки. Проверь файл home-folders.json в хранилище.")
  const ids = new Set<string>()
  const subjects = new Set<string>()
  return value.flatMap((item: unknown) => {
    if (!item || typeof item !== "object" || !("id" in item) || !("name" in item) || !("subjectIds" in item)) return []
    if (typeof item.id !== "string" || typeof item.name !== "string" || !Array.isArray(item.subjectIds) || ids.has(item.id)) return []
    ids.add(item.id)
    const subjectIds = item.subjectIds.filter((id: unknown): id is string => {
      if (typeof id !== "string" || subjects.has(id)) return false
      subjects.add(id)
      return true
    })
    return [{ id: item.id, name: item.name, subjectIds }]
  })
}

export async function writeHomeFolders(adapter: VaultAdapter, folders: HomeFolder[]): Promise<void> {
  await adapter.writeText(PATH, JSON.stringify(folders, null, 2))
}
