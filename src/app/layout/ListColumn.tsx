import { ChevronDown, FileDown, FileUp, GraduationCap, LayoutDashboard, Maximize2, Plus, SquarePen } from "lucide-react"
import { motion } from "motion/react"
import { useEffect } from "react"
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router"
import { translate, useLanguage } from "@/app/i18n"
import { useUi } from "@/app/store"
import { Button } from "@/components/ui/Button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu"
import { Kbd } from "@/components/ui/Kbd"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/Sheet"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/Tooltip"
import { BoardActions } from "@/features/boards/BoardActions"
import { boardText } from "@/features/boards/model"
import { pickAndImportNotes } from "@/features/import/importFiles"
import { useFileDrop } from "@/features/import/useFileDrop"
import { ExportMarkdownButton } from "@/features/notes/ExportMarkdownButton"
import { NoteTree } from "@/features/notes/NoteTree"
import { PinActions } from "@/features/pins/PinActions"
import { PinBody } from "@/features/pins/PinCard"
import { openPinEditor } from "@/features/pins/PinEditorDialog"
import { tabOfPath } from "@/features/subjects/tabs"
import { SubjectBadge, toolIcon } from "@/features/subjects/visuals"
import { writeToolDrag } from "@/features/tools/drag"
import { ToolActions } from "@/features/tools/ToolActions"
import { openToolDialog } from "@/features/tools/ToolDialog"
import { plural, relativeTime } from "@/lib/format"
import { listItem, listParent, spring } from "@/lib/motion"
import { isQuizPin } from "@/lib/pins"
import { templates } from "@/lib/templates"
import { cn } from "@/lib/utils"
import type { Subject, SubjectTab } from "@/types"
import { useBoardsOf, useCreateBoard, useCreateNote, useNotesOf, usePinsOfTree, useSubject, useSubjects, useToolsOf } from "@/vault/hooks"

const tabs: { id: SubjectTab; label: string }[] = [
  { id: "notes", label: "Конспекты" },
  { id: "pins", label: "Закреп" },
  { id: "tools", label: "Проекты" },
  { id: "boards", label: "Доски" },
]

function useCurrentTab(): SubjectTab {
  const [params] = useSearchParams()
  const { pathname } = useLocation()
  const t = params.get("tab") as SubjectTab | null
  if (t) return t
  return tabOfPath(pathname)
}

function CreateButton({ subject, tab }: { subject: Subject; tab: SubjectTab }) {
  useLanguage()
  const createNote = useCreateNote()
  const createBoard = useCreateBoard()
  const navigate = useNavigate()
  if (tab === "boards")
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={translate("Новая доска")} onClick={() => void createBoard(subject.id)}>
            <Plus />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{translate("Новая доска")}</TooltipContent>
      </Tooltip>
    )
  if (tab === "pins")
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={translate("Новый закреп")}
            onClick={() => openPinEditor({ subjectId: subject.id })}
          >
            <Plus />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{translate("Новый закреп")}</TooltipContent>
      </Tooltip>
    )
  if (tab === "tools")
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={translate("Добавить в проекты")}
            onClick={() => openToolDialog({ subjectId: subject.id })}
          >
            <FileUp />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{translate("Добавить файл в проекты")}</TooltipContent>
      </Tooltip>
    )
  return (
    <div className="flex">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={translate("Новый конспект")} onClick={() => createNote(subject.id)}>
            <SquarePen />
          </Button>
        </TooltipTrigger>
        <TooltipContent className="flex items-center gap-2">
          {translate("Новый конспект")} <Kbd>Alt N</Kbd>
        </TooltipContent>
      </Tooltip>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="w-5" aria-label={translate("Конспект по шаблону")}>
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-1rem)]">
          <DropdownMenuLabel>{translate("Шаблон")}</DropdownMenuLabel>
          {templates.map((t) => (
            <DropdownMenuItem key={t.id} onSelect={() => createNote(subject.id, t.id)}>
              <div>
                <div>{translate(t.label)}</div>
                <div className="text-[12px] text-muted-foreground">{translate(t.hint)}</div>
              </div>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void pickAndImportNotes(subject.id, navigate)}>
            <FileDown />
            <div>
              <div>{translate("Импорт из .md…")}</div>
              <div className="text-[12px] text-muted-foreground">{translate("Можно сразу с картинками")}</div>
            </div>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function SubjectList({ className, onNavigate }: { className?: string; onNavigate?: () => void }) {
  useLanguage()
  const { subjectId, noteId, toolId, boardId } = useParams()
  const subject = useSubject(subjectId)
  const notes = useNotesOf(subjectId)
  const pins = usePinsOfTree(subjectId)
  const tools = useToolsOf(subjectId)
  const boards = useBoardsOf(subjectId)
  const subjects = useSubjects()
  const currentTab = useCurrentTab()
  const tab = currentTab
  const [, setParams] = useSearchParams()
  const openWindow = useUi((s) => s.openWindow)
  const windows = useUi((s) => s.windows)
  const drop = useFileDrop(subjectId)

  if (!subject) return null

  return (
    <div
      {...drop.handlers}
      onClickCapture={(e) => {
        if (onNavigate && (e.target as HTMLElement).closest("a[href]")) onNavigate()
      }}
      className={cn("liquid-column-soft relative flex h-full flex-col", drop.over && "ring-2 ring-highlight ring-inset", className)}
    >
      <header className="flex items-center gap-2.5 px-4 pt-4 pb-3">
        {!subject.parentId && <SubjectBadge subject={subject} />}
        <h2 className="flex-1 truncate text-[15px] font-semibold tracking-tight">{subject.name}</h2>
        <CreateButton subject={subject} tab={tab} />
      </header>

      <div role="tablist" aria-label={translate("Разделы предмета")} className="liquid-2 mx-4 mb-2 flex rounded-xl p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setParams({ tab: t.id })}
            className={cn(
              "relative flex-1 rounded-lg py-1.5 text-[13px] font-medium transition-colors duration-(--dur-fast) outline-none focus-visible:ring-2 focus-visible:ring-ring",
              tab === t.id ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab === t.id && <motion.span layoutId="tab-pill" transition={spring} className="liquid-active absolute inset-0 rounded-lg" />}
            <span className="relative">{translate(t.label)}</span>
          </button>
        ))}
      </div>

      {tab === "pins" && pins.some(isQuizPin) && (
        <Button variant="ghost" size="sm" asChild className="mx-4 mb-2">
          <Link to={`/s/${subject.id}/review`}>
            <GraduationCap /> {translate("Викторина")}
          </Link>
        </Button>
      )}
      <motion.ul
        key={`${subject.id}-${tab}`}
        variants={listParent}
        initial="hidden"
        animate="show"
        className="thin-scrollbar stable-scrollbar flex-1 space-y-0.5 overflow-y-auto px-2 pb-4"
      >
        {tab === "notes" && (
          <NoteTree
            notes={notes}
            activeId={noteId}
            renderRow={(n) => (
              <>
                <Link
                  data-ui-hover="sidebar-row"
                  to={`/s/${subject.id}/n/${n.id}`}
                  draggable
                  viewTransition
                  onClick={onNavigate}
                  data-active={noteId === n.id || undefined}
                  className="min-w-0 flex-1 rounded-lg px-3 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring data-active:bg-accent"
                >
                  <div className={cn("truncate text-[14px] font-semibold", !n.title && "text-muted-foreground")}>
                    {n.title || translate("Без названия")}
                  </div>
                  <div className="mt-0.5 flex gap-2 text-[13px] text-muted-foreground">
                    <span className="shrink-0 tabular-nums">{relativeTime(n.updated)}</span>
                    <span className="truncate">{n.excerpt || translate("Нет текста")}</span>
                  </div>
                </Link>
                <ExportMarkdownButton note={n} />
              </>
            )}
          />
        )}

        {tab === "pins" &&
          pins.map((p) => {
            const floating = windows.some((w) => w.id === `pin:${p.id}`)
            const folder = p.subjectId !== subject.id ? subjects.find((s) => s.id === p.subjectId)?.name : undefined
            return (
              <motion.li key={p.id} variants={listItem} className="group relative">
                {p.kind === "link" ? (
                  <div className="rounded-lg py-2.5 pr-10 pl-3">
                    {folder && <div className="mb-0.5 text-[11px] text-muted-foreground">{folder}</div>}
                    <PinBody pin={p} />
                  </div>
                ) : (
                  <div
                    data-ui-hover="sidebar-row"
                    role="button"
                    tabIndex={0}
                    onClick={() => openWindow("pin", p.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault()
                        openWindow("pin", p.id)
                      }
                    }}
                    className="w-full cursor-pointer rounded-lg py-2.5 pr-10 pl-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {folder && <div className="text-[11px] text-muted-foreground">{folder}</div>}
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <PinBody pin={p} compact />
                      </div>
                      {floating && <Maximize2 aria-label={translate("Открыто в окне")} className="size-3.5 text-highlight" />}
                    </div>
                  </div>
                )}
                <PinActions
                  pin={p}
                  siblings={pins.filter((x) => x.subjectId === p.subjectId)}
                  className="absolute top-2 right-2 opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                />
              </motion.li>
            )
          })}

        {tab === "tools" &&
          tools.map((t) => {
            const Icon = toolIcon(t)
            return (
              <motion.li key={t.id} variants={listItem} className="group relative">
                <Link
                  data-ui-hover="sidebar-row"
                  to={`/s/${subject.id}/t/${t.id}`}
                  viewTransition
                  onClick={onNavigate}
                  draggable
                  onDragStart={(e) => writeToolDrag(e.dataTransfer, t)}
                  title={translate("Перетащи на доску")}
                  data-active={toolId === t.id || undefined}
                  className="flex items-center gap-3 rounded-lg py-2.5 pr-10 pl-3 outline-none focus-visible:ring-2 focus-visible:ring-ring data-active:bg-accent"
                >
                  <span className="flex size-8 items-center justify-center rounded-lg bg-card shadow-card">
                    <Icon className="size-4 text-highlight" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{t.name}</span>
                  {t.kind !== "html" && t.ext && (
                    <span className="shrink-0 text-[11px] font-medium text-muted-foreground uppercase">{t.ext}</span>
                  )}
                </Link>
                <ToolActions
                  tool={t}
                  className="absolute top-2.5 right-2 opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                />
              </motion.li>
            )
          })}

        {tab === "boards" &&
          boards.map((b) => (
            <motion.li key={b.id} variants={listItem} className="group relative">
              <Link
                data-ui-hover="sidebar-row"
                to={`/s/${subject.id}/b/${b.id}`}
                viewTransition
                onClick={onNavigate}
                data-active={boardId === b.id || undefined}
                className="flex items-center gap-3 rounded-lg py-2.5 pr-10 pl-3 outline-none focus-visible:ring-2 focus-visible:ring-ring data-active:bg-accent"
              >
                <span className="flex size-8 items-center justify-center rounded-lg bg-card shadow-card">
                  <LayoutDashboard className="size-4 text-highlight" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium">{b.name}</span>
                  <span className="block truncate text-[12px] text-muted-foreground">
                    {b.data.nodes.length ? plural(b.data.nodes.length, ["элемент", "элемента", "элементов"]) : translate("Пустая")}
                    {boardText(b.data) && <span className="ml-2">{boardText(b.data).split("\n")[0]}</span>}
                  </span>
                </span>
              </Link>
              <BoardActions
                board={b}
                className="absolute top-2.5 right-2 opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
              />
            </motion.li>
          ))}

        {((tab === "notes" && !notes.length) ||
          (tab === "pins" && !pins.length) ||
          (tab === "tools" && !tools.length) ||
          (tab === "boards" && !boards.length)) && <EmptyList tab={tab} subjectId={subject.id} />}
      </motion.ul>

      {drop.over && (
        <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl bg-primary px-3 py-2 text-center text-[13px] font-medium text-primary-foreground shadow-float">
          {translate("Импорт файлов")}
        </div>
      )}
    </div>
  )
}

export function ListColumn() {
  useLanguage()
  return (
    <aside aria-label={translate("Содержимое предмета")} className="hidden w-[300px] shrink-0 border-r md:flex">
      <SubjectList className="w-full" />
    </aside>
  )
}

export function SubjectListSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  useLanguage()
  const { pathname } = useLocation()

  // Список закрывается после перехода к конспекту, но остаётся открытым при смене вкладки.
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => onOpenChange(false), [pathname])

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" aria-describedby={undefined} className="w-[88vw] max-w-[340px] gap-0 p-0 pt-8 md:hidden">
        <SheetHeader className="sr-only">
          <SheetTitle>{translate("Содержание предмета")}</SheetTitle>
          <SheetDescription>{translate("Конспекты, закреп, проекты и доски")}</SheetDescription>
        </SheetHeader>
        <SubjectList className="h-full" onNavigate={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  )
}

function EmptyList({ tab, subjectId }: { tab: SubjectTab; subjectId: string }) {
  useLanguage()
  const createNote = useCreateNote()
  const createBoard = useCreateBoard()
  const content = {
    notes: {
      title: translate("Нет конспектов"),
      action: translate("Новый конспект"),
      run: () => createNote(subjectId),
    },
    pins: {
      title: translate("Нет закрепов"),
      action: translate("Закреп"),
      run: () => openPinEditor({ subjectId }),
    },
    tools: {
      title: translate("Нет проектов"),
      action: translate("Добавить файл"),
      run: () => openToolDialog({ subjectId }),
    },
    boards: {
      title: translate("Нет досок"),
      action: translate("Новая доска"),
      run: () => void createBoard(subjectId),
    },
  }[tab]
  return (
    <li className="px-4 py-10 text-center">
      <p className="text-sm font-medium">{content.title}</p>
      <Button size="sm" variant="outline" className="mt-3" onClick={content.run}>
        <Plus /> {content.action}
      </Button>
    </li>
  )
}
