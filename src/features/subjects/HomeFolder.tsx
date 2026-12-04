import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { translate } from "@/app/i18n"
import { Button } from "@/components/ui/Button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/Dialog"
import { Input } from "@/components/ui/Input"
import { errorText } from "@/lib/errors"
import { genId } from "@/vault/format"
import type { HomeFolder } from "@/vault/homeFolders"
import { useSubjects } from "@/vault/hooks"
import { useVault } from "@/vault/store"
import { SubjectBadge } from "./visuals"

export function HomeFolderDialog({ folder, onClose }: { folder: HomeFolder | null; onClose: () => void }) {
  const subjects = useSubjects().filter((subject) => !subject.parentId)
  const folders = useVault((s) => s.homeFolders)
  const save = useVault((s) => s.saveHomeFolder)
  const remove = useVault((s) => s.removeHomeFolder)
  const [name, setName] = useState(folder?.name ?? "")
  const [selected, setSelected] = useState(() => new Set(folder?.subjectIds ?? []))
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    try {
      await save({ id: folder?.id ?? genId(), name: name.trim(), subjectIds: [...selected] })
      onClose()
    } catch (error) {
      toast.error(translate("Не удалось сохранить папку. Попробуй ещё раз."), { description: errorText(error) })
    } finally {
      setBusy(false)
    }
  }

  const deleteFolder = async () => {
    if (!folder || busy) return
    setBusy(true)
    try {
      await remove(folder.id)
      onClose()
    } catch (error) {
      toast.error(translate("Не удалось удалить папку. Попробуй ещё раз."), { description: errorText(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent aria-describedby="home-folder-hint" className="sm:max-w-md">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>{translate(folder ? "Изменить папку" : "Новая папка")}</DialogTitle>
          </DialogHeader>
          <label className="space-y-2 text-sm font-medium">
            <span>{translate("Название")}</span>
            <Input autoFocus value={name} onChange={(event) => setName(event.target.value)} maxLength={80} disabled={busy} />
          </label>
          <p id="home-folder-hint" className="text-sm text-muted-foreground">
            {translate("Выбери папки, которые будут внутри. Остальные останутся на главном экране.")}
          </p>
          <div className="max-h-72 overflow-y-auto rounded-xl border p-1">
            {subjects.map((subject) => {
              const owner = folders?.find((item) => item.id !== folder?.id && item.subjectIds.includes(subject.id))
              return (
                <label key={subject.id} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 hover:bg-accent">
                  <input
                    type="checkbox"
                    checked={selected.has(subject.id)}
                    disabled={busy}
                    className="size-4 accent-current"
                    onChange={(event) => {
                      const checked = event.target.checked
                      setSelected((previous) => {
                        const next = new Set(previous)
                        if (checked) next.add(subject.id)
                        else next.delete(subject.id)
                        return next
                      })
                    }}
                  />
                  <SubjectBadge subject={subject} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {subject.name}
                    {owner && <span className="block truncate text-xs text-muted-foreground">{owner.name}</span>}
                  </span>
                </label>
              )
            })}
            {!subjects.length && <p className="p-3 text-sm text-muted-foreground">{translate("Нет предметов")}</p>}
          </div>
          {folder && (
            <p className="text-xs text-muted-foreground">{translate("При удалении папки её содержимое вернётся на главный экран.")}</p>
          )}
          <DialogFooter>
            {folder && (
              <Button
                type="button"
                variant="ghost"
                className="mr-auto text-destructive"
                disabled={busy}
                onClick={() => void deleteFolder()}
              >
                {translate("Удалить папку")}
              </Button>
            )}
            <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
              {translate("Отмена")}
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {translate(folder ? "Сохранить" : "Создать")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
