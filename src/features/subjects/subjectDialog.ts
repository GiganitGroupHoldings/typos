import { create } from "zustand"

export const useSubjectDialog = create<{
  open: boolean
  editId?: string
  parentId?: string
  homeFolderId?: string
  set: (open: boolean, editId?: string, parentId?: string, homeFolderId?: string) => void
}>((set) => ({
  open: false,
  set: (open, editId, parentId, homeFolderId) => set({ open, editId, parentId, homeFolderId }),
}))

export const openNewSubject = () => useSubjectDialog.getState().set(true)
export const openNewFolder = (homeFolderId?: string) => useSubjectDialog.getState().set(true, undefined, undefined, homeFolderId)
export const openEditSubject = (id: string) => useSubjectDialog.getState().set(true, id)
export const openNewSubfolder = (id: string) => useSubjectDialog.getState().set(true, undefined, id)
