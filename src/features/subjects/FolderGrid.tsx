import "./folderCards.css"
import { Ellipsis, Hand, Pencil, Plus, Settings2 } from "lucide-react"
import { motion } from "motion/react"
import { useRef, useState, type CSSProperties, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { Link } from "react-router"
import { toast } from "sonner"
import { translate, useLanguage } from "@/app/i18n"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu"
import { Input } from "@/components/ui/Input"
import { useLiquidLens } from "@/components/ui/LiquidLens"
import { CARD_LENS } from "@/components/ui/liquidLensOptions"
import { errorText } from "@/lib/errors"
import { cn } from "@/lib/utils"
import type { Subject } from "@/types"
import type { HomeFolder, HomeFolderItem } from "@/vault/homeFolders"
import { useVault } from "@/vault/store"
import { openEditSubject, openNewFolder } from "./subjectDialog"
import { useFolderDrag } from "./useFolderDrag"
import { SubjectBadge, subjectStyle } from "./visuals"

interface Card {
  item: HomeFolderItem
  name: string
  subjects: Subject[]
  folder?: HomeFolder
}

const itemKey = (item: HomeFolderItem) => `${item.kind}:${item.id}`
const selectName = (input: HTMLInputElement | null) => input?.select()

function FolderFace({ card, title }: { card: Card; title?: ReactNode }) {
  return (
    <>
      <div className="folder-card-visual" aria-hidden="true">
        {card.folder ? (
          <div className="folder-card-preview">
            {Array.from({ length: 4 }, (_, i) =>
              card.subjects[i] ? (
                <SubjectBadge key={i} subject={card.subjects[i]} className="folder-card-mini" />
              ) : (
                <span key={i} className="folder-card-empty" />
              ),
            )}
          </div>
        ) : (
          <SubjectBadge subject={card.subjects[0]} className="folder-card-badge" />
        )}
      </div>
      <div className="folder-card-title">{title ?? <span className="line-clamp-2 wrap-anywhere">{card.name}</span>}</div>
      <div className="folder-card-bar" aria-hidden="true">
        {card.subjects.slice(0, card.folder ? 4 : 1).map((subject) => (
          <span key={subject.id} style={subjectStyle(subject)} />
        ))}
        {!card.subjects.length && <span style={{ "--subject": "var(--highlight)" } as CSSProperties} />}
      </div>
    </>
  )
}

function InlineFolderName({ folder, onClose }: { folder: HomeFolder; onClose: () => void }) {
  const [name, setName] = useState(folder.name)
  const [busy, setBusy] = useState(false)
  const finished = useRef(false)
  const save = async () => {
    if (finished.current) return
    finished.current = true
    setBusy(true)
    try {
      const current = useVault.getState().homeFolders?.find((item) => item.id === folder.id)
      if (!current) throw new Error(translate("Папка уже изменилась. Выбери её ещё раз."))
      await useVault.getState().saveHomeFolder({ ...current, name: name.trim() || folder.name })
      onClose()
    } catch (error) {
      finished.current = false
      toast.error(translate("Не удалось сохранить папку. Попробуй ещё раз."), { description: errorText(error) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <Input
        ref={selectName}
        autoFocus
        aria-label={translate("Название папки")}
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={80}
        disabled={busy}
        className="h-9 text-center text-base font-semibold md:text-lg"
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault()
            finished.current = true
            onClose()
          }
        }}
      />
    </form>
  )
}

export function FolderGrid({
  subjects,
  folders,
  onEditGroup,
  canGroup = true,
  parentGroupId,
}: {
  subjects: Subject[]
  folders: HomeFolder[]
  onEditGroup: (folder: HomeFolder) => void
  canGroup?: boolean
  parentGroupId?: string
}) {
  useLanguage()
  const lens = useLiquidLens(CARD_LENS)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const grouping = useRef(false)
  const groupedIds = new Set(folders.flatMap((folder) => folder.subjectIds))
  const cards: Card[] = [
    ...folders.map((folder) => ({
      item: { kind: "group" as const, id: folder.id },
      name: folder.name,
      subjects: subjects.filter((subject) => folder.subjectIds.includes(subject.id)),
      folder,
    })),
    ...subjects
      .filter((subject) => !groupedIds.has(subject.id))
      .map((subject) => ({ item: { kind: "subject" as const, id: subject.id }, name: subject.name, subjects: [subject] })),
  ]
  const group = async (source: string, target: string) => {
    if (grouping.current) return
    const from = cards.find((card) => itemKey(card.item) === source)
    const to = cards.find((card) => itemKey(card.item) === target)
    if (!from || !to) return
    grouping.current = true
    setBusy(true)
    try {
      const folder = await useVault.getState().groupHomeFolders(from.item, to.item, translate("Новая папка"))
      setRenaming(folder.id)
    } catch (error) {
      toast.error(translate("Не удалось объединить папки. Попробуй ещё раз."), { description: errorText(error) })
    } finally {
      grouping.current = false
      setBusy(false)
    }
  }
  const drag = useFolderDrag((source, target) => void group(source, target))
  const ghost = cards.find((card) => itemKey(card.item) === drag.active?.key)

  return (
    <>
      <ul data-folder-grid aria-busy={busy} className="mt-8 grid grid-cols-2 items-start gap-3 md:grid-cols-3 md:gap-4 xl:grid-cols-4">
        {cards.map((card) => {
          const key = itemKey(card.item)
          const editing = card.folder && renaming === card.folder.id
          const className = cn(
            lens.className,
            "folder-card outline-none focus-visible:ring-2 focus-visible:ring-ring",
            drag.active?.key === key && "folder-card-source",
            drag.over === key && "folder-card-target",
            editing && "border-highlight ring-2 ring-highlight/10",
          )
          return (
            <li
              key={key}
              data-folder-key={key}
              className="group relative min-w-0"
              onPointerDown={(event) => {
                if (canGroup && !busy && !renaming) drag.start(event, key)
              }}
              onDragStart={(event) => event.preventDefault()}
              onClickCapture={(event) => {
                if (drag.suppressClick() || busy) {
                  event.preventDefault()
                  event.stopPropagation()
                }
              }}
            >
              {editing && card.folder ? (
                <div className={className}>
                  <FolderFace
                    card={card}
                    title={<InlineFolderName key={card.folder.id} folder={card.folder} onClose={() => setRenaming(null)} />}
                  />
                </div>
              ) : (
                <Link
                  to={card.folder ? `/?folder=${encodeURIComponent(card.folder.id)}` : `/s/${card.item.id}`}
                  className={className}
                  title={card.name}
                  aria-label={card.name}
                >
                  <FolderFace card={card} />
                </Link>
              )}
              {!editing && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="folder-card-menu outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={translate("Действия с папкой «{0}»", card.name)}
                    >
                      <Ellipsis aria-hidden="true" className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => (card.folder ? setRenaming(card.folder.id) : openEditSubject(card.item.id))}>
                      <Pencil aria-hidden="true" /> {translate("Переименовать папку")}
                    </DropdownMenuItem>
                    {card.folder && (
                      <DropdownMenuItem onSelect={() => onEditGroup(card.folder!)}>
                        <Settings2 aria-hidden="true" /> {translate("Изменить состав папки")}
                      </DropdownMenuItem>
                    )}
                    {canGroup && cards.length > 1 && (
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>{translate("Объединить с…")}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                          {cards
                            .filter((other) => itemKey(other.item) !== key)
                            .map((other) => (
                              <DropdownMenuItem key={itemKey(other.item)} onSelect={() => void group(key, itemKey(other.item))}>
                                <span className="max-w-64 truncate">{other.name}</span>
                              </DropdownMenuItem>
                            ))}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          )
        })}
        <li className="min-w-0">
          <button
            type="button"
            className="folder-card folder-card-add outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => openNewFolder(parentGroupId)}
          >
            <span>
              <Plus aria-hidden="true" className="size-7" />
            </span>
            <span className="text-[15px] font-medium">{translate("Новая папка")}</span>
          </button>
        </li>
      </ul>
      {canGroup && cards.length > 1 && (
        <p className="mt-6 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
          <Hand aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {translate("Удерживай папку и перетащи на другую, чтобы объединить.")}
        </p>
      )}
      {drag.active &&
        ghost &&
        createPortal(
          <motion.div
            aria-hidden="true"
            className="folder-card-ghost"
            style={{ ...drag.style, width: drag.active.width, height: drag.active.height }}
            initial={{ scale: 1 }}
            animate={{ scale: drag.reduced ? 1 : 0.83 }}
            transition={{ type: "spring", stiffness: 450, damping: 30 }}
          >
            <div className="folder-card h-full border-0">
              <FolderFace card={ghost} />
            </div>
          </motion.div>,
          document.body,
        )}
    </>
  )
}
