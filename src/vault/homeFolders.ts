import type { VaultAdapter } from "@/storage/VaultAdapter"
import { SYSTEM_DIR } from "./format"

export interface HomeFolder {
  id: string
  name: string
  subjectIds: string[]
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
