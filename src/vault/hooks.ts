import { useCallback } from "react"
import { useNavigate } from "react-router"
import { toast } from "sonner"
import { useShallow } from "zustand/react/shallow"
import { translate } from "@/app/i18n"
import { errorText } from "@/lib/errors"
import { templates, type TemplateId } from "@/lib/templates"
import { useVault } from "./store"

const byUpdated = <T extends { updated: string }>(a: T, b: T) => b.updated.localeCompare(a.updated)

export const useSubjects = () => useVault((s) => s.subjects)
export const useSubject = (id?: string) => useVault((s) => s.subjects.find((x) => x.id === id))
export const useRootSubject = (id?: string) =>
  useVault((s) => {
    let subject = s.subjects.find((x) => x.id === id)
    const seen = new Set<string>()
    while (subject?.parentId && !seen.has(subject.id)) {
      seen.add(subject.id)
      const parentId = subject.parentId
      const parent = s.subjects.find((x) => x.id === parentId)
      if (!parent) break
      subject = parent
    }
    return subject
  })
export const useNote = (id?: string) => useVault((s) => s.notes.find((x) => x.id === id))
export const useTool = (id?: string) => useVault((s) => s.tools.find((x) => x.id === id))
export const usePin = (id?: string) => useVault((s) => s.pins.find((x) => x.id === id))
export const useBoard = (id?: string) => useVault((s) => s.boards.find((x) => x.id === id))

export const useNotesOf = (subjectId?: string) =>
  useVault(useShallow((s) => s.notes.filter((n) => n.subjectId === subjectId).sort(byUpdated)))
export const usePinsOf = (subjectId?: string) => useVault(useShallow((s) => s.pins.filter((p) => p.subjectId === subjectId)))
export const usePinsOfTree = (subjectId?: string) =>
  useVault(
    useShallow((s) => {
      if (!subjectId) return []
      const ids = new Set<string>([subjectId])
      let changed = true
      while (changed) {
        changed = false
        for (const subject of s.subjects) {
          if (subject.parentId && ids.has(subject.parentId) && !ids.has(subject.id)) {
            ids.add(subject.id)
            changed = true
          }
        }
      }
      return s.pins.filter((p) => ids.has(p.subjectId))
    }),
  )
export const useToolsOf = (subjectId?: string) => useVault(useShallow((s) => s.tools.filter((t) => t.subjectId === subjectId)))
export const useBoardsOf = (subjectId?: string) => useVault(useShallow((s) => s.boards.filter((b) => b.subjectId === subjectId)))
export const useRecentNotes = (limit = 5) => useVault(useShallow((s) => [...s.notes].sort(byUpdated).slice(0, limit)))

export function useCreateNote() {
  const navigate = useNavigate()
  return useCallback(
    async (subjectId?: string, template: TemplateId = "blank") => {
      const { subjects, createNote } = useVault.getState()
      const target = subjectId ?? subjects[0]?.id
      if (!target) {
        toast(translate("Сначала создай предмет"))
        return
      }
      try {
        const note = await createNote(target, templates.find((t) => t.id === template)?.body())
        navigate(`/s/${target}/n/${note.id}?new=1`)
      } catch (e) {
        toast.error(translate("Не удалось создать конспект"), { description: errorText(e) })
      }
    },
    [navigate],
  )
}

export function useCreateBoard() {
  const navigate = useNavigate()
  return useCallback(
    async (subjectId: string) => {
      try {
        const board = await useVault.getState().createBoard(subjectId)
        navigate(`/s/${subjectId}/b/${board.id}?new=1`)
      } catch (e) {
        toast.error(translate("Не удалось создать доску"), { description: errorText(e) })
      }
    },
    [navigate],
  )
}
