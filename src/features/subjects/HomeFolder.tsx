import { Folder, MoreHorizontal } from "lucide-react"
import { useState, type FormEvent } from "react"
import { Link } from "react-router"
import { toast } from "sonner"
import { translate } from "@/app/i18n"
import { Button } from "@/components/ui/Button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/Dialog"
import { Input } from "@/components/ui/Input"
import { useLiquidLens } from "@/components/ui/LiquidLens"
import { CARD_LENS } from "@/components/ui/liquidLensOptions"
import { errorText } from "@/lib/errors"
import { plural } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { Subject } from "@/types"
import { genId } from "@/vault/format"
import type { HomeFolder } from "@/vault/homeFolders"
import { useSubjects } from "@/vault/hooks"
import { useVault } from "@/vault/store"
import { SubjectBadge, subjectStyle } from "./visuals"

export function HomeFolderCard({ folder, subjects }: { folder: HomeFolder; subjects: Subject[] }) {
  const lens = useLiquidLens(CARD_LENS)
  return (
    <Link
      to={`/?folder=${encodeURIComponent(folder.id)}`}
      data-ui-hover="card"
      className={cn(
        lens.className,
        "group block h-full rounded-[var(--radius-surface)] p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98] md:p-5",
      )}
    >
      <div aria-hidden className="grid aspect-square grid-cols-2 grid-rows-2 gap-3 rounded-2xl border border-border/60 bg-muted/25 p-3">
        {subjects.slice(0, 3).map((subject) => (
          <div
            key={subject.id}
            style={subjectStyle(subject)}
            className="flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl bg-(--subject)/10 p-2 text-(--subject)"
          >
            <Folder className="size-8 fill-current/20" strokeWidth={1.5} />
            <span className="w-full truncate text-center text-[11px] font-medium">{subject.name}</span>
          </div>
        ))}
        {subjects.length >= 4 && (
          <div className="col-start-2 row-start-2 flex items-center justify-center rounded-xl bg-muted/50 text-muted-foreground">
            <MoreHorizontal className="size-8" />
          </div>
        )}
      </div>
      <div className="mt-4 truncate text-[17px] font-semibold tracking-tight">{folder.name}</div>
      <div className="mt-1 text-[13px] text-muted-foreground">{plural(subjects.length, ["папка", "папки", "папок"])}</div>
    </Link>
  )
}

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
            <DialogTitle>{translate(folder ? "Изменить большую папку" : "Новая большая папка")}</DialogTitle>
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
            <p className="text-xs text-muted-foreground">
              {translate("При удалении большой папки её содержимое вернётся на главный экран.")}
            </p>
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
