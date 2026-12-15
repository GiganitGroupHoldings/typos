import { useState, type DragEvent } from "react"
import { toast } from "sonner"
import { translate } from "@/app/i18n"
import { errorText } from "@/lib/errors"
import type { Subject } from "@/types"
import { useVault } from "@/vault/store"

const noteType = "application/x-typos-note"
let draggingNote: string | undefined

export function startNoteDrag(event: DragEvent, id: string) {
  draggingNote = id
  event.dataTransfer.clearData()
  event.dataTransfer.setData(noteType, id)
  event.dataTransfer.effectAllowed = "move"
}

export function endNoteDrag() {
  draggingNote = undefined
}

export function noteMoveTargets(subjects: Subject[], subjectId: string) {
  const parentId = subjects.find((subject) => subject.id === subjectId)?.parentId
  return subjects.filter((subject) => subject.id === parentId || subject.parentId === subjectId)
}

export async function moveNoteTo(id: string, target: Subject) {
  try {
    const moved = await useVault.getState().moveNote(id, target.id)
    if (moved) toast.success(translate("Конспект перемещён в «{0}»", target.name))
  } catch (error) {
    toast.error(translate("Не удалось переместить конспект"), { description: errorText(error) })
  }
}

export function useNoteDrop(target: Subject) {
  const [over, setOver] = useState(false)
  const canDrop = (id?: string) => {
    const { notes, subjects } = useVault.getState()
    const note = notes.find((item) => item.id === id)
    return note && noteMoveTargets(subjects, note.subjectId).some((subject) => subject.id === target.id)
  }
  const accept = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes(noteType) || !canDrop(draggingNote)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = "move"
    setOver(true)
  }
  return {
    "data-note-drop": over || undefined,
    onDragEnter: accept,
    onDragOver: accept,
    onDragLeave: (event: DragEvent) => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(false)
    },
    onDrop: (event: DragEvent) => {
      setOver(false)
      const id = event.dataTransfer.getData(noteType)
      if (!id || id !== draggingNote || !canDrop(id)) return
      event.preventDefault()
      endNoteDrag()
      void moveNoteTo(id, target)
    },
  }
}
