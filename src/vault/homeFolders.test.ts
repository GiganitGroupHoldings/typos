import "fake-indexeddb/auto"
import { beforeEach, expect, it, vi } from "vitest"
import { sampleVault } from "@/test/sampleVault"
import type { Subject } from "@/types"
import { combineHomeFolders, readHomeFolders, type HomeFolder } from "./homeFolders"
import * as repo from "./repo"
import { useVault } from "./store"

const subjects: Subject[] = ["a", "b", "c", "d"].map((id, order) => ({ id, name: id, dir: id, order, color: "blue", icon: "book" }))
const newFolder = { id: "new", name: "Новая папка" }

it("объединяет две обычные папки, не меняя исходные данные", () => {
  const { folders, folder } = combineHomeFolders([], subjects, { kind: "subject", id: "a" }, { kind: "subject", id: "b" }, newFolder)
  expect(folders).toEqual([{ ...newFolder, subjectIds: ["b", "a"] }])
  expect(folder).toBe(folders[0])
  expect(subjects[0].dir).toBe("a")
})

it("объединяет целые группы, сохраняет имя цели и не дублирует содержимое", () => {
  const before: HomeFolder[] = [
    { id: "one", name: "Первая", subjectIds: ["a", "b"] },
    { id: "two", name: "Вторая", subjectIds: ["c", "d"] },
  ]
  const result = combineHomeFolders(before, subjects, { kind: "group", id: "one" }, { kind: "group", id: "two" }, newFolder)
  expect(result.folders).toEqual([{ id: "two", name: "Вторая", subjectIds: ["c", "d", "a", "b"] }])
  expect(before).toHaveLength(2)
  expect(before[0].subjectIds).toEqual(["a", "b"])
})

it("переносит группу на обычную папку, сохраняя её имя и ссылку", () => {
  const folders = [{ id: "one", name: "Учёба", subjectIds: ["a", "b"] }]
  expect(combineHomeFolders(folders, subjects, { kind: "group", id: "one" }, { kind: "subject", id: "c" }, newFolder).folder).toEqual({
    id: "one",
    name: "Учёба",
    subjectIds: ["c", "a", "b"],
  })
})

it("отклоняет самоперенос, исчезнувшую группу и вложенную физическую папку", () => {
  expect(() => combineHomeFolders([], subjects, { kind: "subject", id: "a" }, { kind: "subject", id: "a" }, newFolder)).toThrow("другую")
  expect(() => combineHomeFolders([], subjects, { kind: "group", id: "missing" }, { kind: "subject", id: "a" }, newFolder)).toThrow(
    "изменилась",
  )
  expect(() =>
    combineHomeFolders([], [{ ...subjects[0], parentId: "parent" }], { kind: "subject", id: "a" }, { kind: "subject", id: "b" }, newFolder),
  ).toThrow("изменилась")
})

let adapter: ReturnType<typeof sampleVault>
beforeEach(async () => {
  adapter = sampleVault()
  useVault.setState({ ...(await repo.loadVault(adapter)), adapter, status: "ready" })
})

it("сохраняет независимые одновременные объединения и не перемещает заметки", async () => {
  const notes = structuredClone(useVault.getState().notes)
  const state = useVault.getState()
  const [first, second] = await Promise.all([
    state.groupHomeFolders({ kind: "subject", id: "la" }, { kind: "subject", id: "ph" }, "Наука"),
    state.groupHomeFolders({ kind: "subject", id: "al" }, { kind: "subject", id: "hi" }, "Учёба"),
  ])
  expect(await readHomeFolders(adapter)).toEqual([first, second])
  expect(useVault.getState().notes).toEqual(notes)
  expect((await repo.loadVault(adapter)).notes).toEqual(notes)
})

it("оставляет прежнюю структуру при ошибке записи объединения", async () => {
  const state = useVault.getState()
  const write = vi.spyOn(adapter, "writeText").mockRejectedValue(new Error("нет места"))
  try {
    await expect(state.groupHomeFolders({ kind: "subject", id: "la" }, { kind: "subject", id: "ph" }, "Наука")).rejects.toThrow("нет места")
    expect(useVault.getState().homeFolders).toEqual([])
  } finally {
    write.mockRestore()
  }
})
