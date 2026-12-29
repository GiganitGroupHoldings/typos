import { ArrowLeft, FileDown, FileUp, FolderOpen, GraduationCap, LayoutDashboard, Pin, Plus, SquarePen } from "lucide-react"
import { motion } from "motion/react"
import type { ComponentProps, CSSProperties, ReactNode } from "react"
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router"
import { translate, useLanguage } from "@/app/i18n"
import { useUi } from "@/app/store"
import { Button } from "@/components/ui/Button"
import { useLiquidLens } from "@/components/ui/LiquidLens"
import { BoardPreview } from "@/features/boards/BoardPreview"
import { pickAndImportNotes } from "@/features/import/importFiles"
import { useFileDrop } from "@/features/import/useFileDrop"
import { ExportMarkdownButton } from "@/features/notes/ExportMarkdownButton"
import { useNoteDrop } from "@/features/notes/noteDrag"
import { NoteTree } from "@/features/notes/NoteTree"
import { PinBody } from "@/features/pins/PinCard"
import { openPinEditor } from "@/features/pins/PinEditorDialog"
import { SubjectActions } from "@/features/subjects/SubjectActions"
import { SubjectBadge, subjectStyle } from "@/features/subjects/visuals"
import { openToolDialog } from "@/features/tools/ToolDialog"
import { ToolDock } from "@/features/tools/ToolDock"
import { plural, relativeTime } from "@/lib/format"
import { listItem, listParent, pageEnter } from "@/lib/motion"
import { isQuizPin } from "@/lib/pins"
import { cn } from "@/lib/utils"
import type { Note, Subject } from "@/types"
import {
  useBoardsOf,
  useCreateBoard,
  useCreateNote,
  useNotesOf,
  usePinsOfTree,
  useRootSubject,
  useSubject,
  useSubjects,
  useToolsOf,
} from "@/vault/hooks"
import { useVault } from "@/vault/store"

const PINS_PREVIEW = 4
const pageClass = "mx-auto w-full max-w-5xl py-8 pr-[max(1rem,var(--safe-right))] pl-[max(1rem,var(--safe-left))] md:px-10 md:py-10"

export function SubjectHome() {
  useLanguage()
  const { subjectId } = useParams()
  const [params] = useSearchParams()
  const subject = useSubject(subjectId)
  const parent = useSubject(subject?.parentId)
  const root = useRootSubject(subjectId)
  const homeFolder = useVault((s) => s.homeFolders?.find((folder) => folder.subjectIds.includes(root?.id ?? "")))
  const responsiveAccent = useUi((s) => s.responsiveAccent)
  const subjects = useSubjects()
  const folders = subjects.filter((folder) => folder.parentId === subjectId)
  const notes = useNotesOf(subjectId)
  const pins = usePinsOfTree(subjectId)
  const pinFolder = (id: string) => (id === subjectId ? undefined : subjects.find((s) => s.id === id)?.name)
  const tools = useToolsOf(subjectId)
  const boards = useBoardsOf(subjectId)
  const createNote = useCreateNote()
  const createBoard = useCreateBoard()
  const openWindow = useUi((s) => s.openWindow)
  const setPinsOpen = useUi((s) => s.setPinsOpen)
  const drop = useFileDrop(subjectId)
  const navigate = useNavigate()
  if (!subject) return <Navigate to="/" replace />
  const tab = params.get("tab")
  const contents = <SubjectContents subject={subject} folders={folders} notes={notes} accent={responsiveAccent ? root : undefined} />
  const importNotes = () => void pickAndImportNotes(subject.id, navigate)
  const newNote = () => void createNote(subject.id)

  if (parent) {
    return (
      <motion.div {...pageEnter} {...drop.handlers} className={pageClass}>
        <NoteDropLink
          folder={parent}
          title={translate("Перетащи конспект сюда, чтобы перенести его в «{0}»", parent.name)}
          viewTransition
          className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg px-2 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate">{parent.name}</span>
        </NoteDropLink>
        <header className="mb-5 flex flex-wrap items-center gap-2 border-b pb-4">
          <h1 className="min-w-0 flex-1 text-[26px] leading-tight font-bold tracking-tight wrap-anywhere md:text-[32px]">{subject.name}</h1>
          <div className="flex flex-wrap items-center gap-1">
            <Button variant="ghost" size="sm" onClick={importNotes}>
              <FileDown />
              {translate("Импорт")}
            </Button>
            <Button variant="ghost" size="sm" onClick={newNote}>
              <Plus />
              {translate("Новый")}
            </Button>
            <SubjectActions subject={subject} />
          </div>
        </header>
        <section className="mb-5 rounded-2xl border bg-background p-3">
          <header className="mb-2 flex items-center gap-2 text-[13px] font-semibold tracking-wide text-muted-foreground uppercase [&>svg]:size-4 [&>svg]:text-(--subject)">
            <Pin />
            <span className="flex-1">{translate("Закреп")}</span>
            {pins.some(isQuizPin) && (
              <Button size="sm" variant="ghost" asChild>
                <Link to={`/s/${subject.id}/review`} viewTransition>
                  <GraduationCap /> {translate("Викторина")}
                </Link>
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => openPinEditor({ subjectId: subject.id })}>
              <Plus /> {translate("Закреп")}
            </Button>
          </header>
          {pins.length ? (
            <>
              <ul className="space-y-2">
                {pins.slice(0, PINS_PREVIEW).map((p) => (
                  <li key={p.id}>
                    {pinFolder(p.subjectId) && <div className="mb-0.5 text-[11px] text-muted-foreground">{pinFolder(p.subjectId)}</div>}
                    {p.kind === "link" ? (
                      <div className="rounded-xl px-3 py-2">
                        <PinBody pin={p} size="sm" />
                      </div>
                    ) : (
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => openWindow("pin", p.id)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault()
                            openWindow("pin", p.id)
                          }
                        }}
                        className="w-full cursor-pointer rounded-xl px-3 py-3 text-left outline-none transition-colors duration-(--dur-fast) hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <PinBody pin={p} size="sm" compact />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                {pins.length > PINS_PREVIEW && (
                  <Button size="sm" variant="ghost" onClick={() => setPinsOpen(true)}>
                    {translate("Ещё")} {pins.length - PINS_PREVIEW}
                  </Button>
                )}
              </div>
            </>
          ) : (
            <p className="text-[13px] text-muted-foreground">{translate("Нет закрепов")}</p>
          )}
        </section>
        {contents}
      </motion.div>
    )
  }

  return (
    <motion.div {...pageEnter} {...drop.handlers} style={subjectStyle(subject)} className={pageClass}>
      {homeFolder && (
        <Button asChild variant="ghost" className="mb-4 -ml-3">
          <Link to={`/?folder=${encodeURIComponent(homeFolder.id)}`}>
            <ArrowLeft />
            {homeFolder.name}
          </Link>
        </Button>
      )}
      <header className="flex flex-wrap items-center gap-3 md:gap-4">
        <SubjectBadge subject={subject} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[26px] leading-tight font-bold tracking-tight md:text-[32px]">{subject.name}</h1>
          <p className="text-[15px] text-muted-foreground">{plural(notes.length, ["конспект", "конспекта", "конспектов"])}</p>
        </div>
        <SubjectActions subject={subject} />
      </header>

      <motion.div
        variants={listParent}
        initial="hidden"
        animate="show"
        className="mt-8 grid auto-rows-min grid-cols-1 gap-4 lg:grid-cols-3"
      >
        <Tile
          className="lg:col-span-2 lg:row-span-2"
          highlight={tab === "notes"}
          title={translate("Конспекты")}
          icon={<SquarePen />}
          actions={[
            { label: translate("Импорт"), icon: <FileDown />, onClick: importNotes },
            { label: translate("Новый"), icon: <Plus />, onClick: newNote },
          ]}
        >
          {contents}
        </Tile>

        <Tile
          highlight={tab === "pins"}
          title={translate("Закреп")}
          icon={<Pin />}
          actions={[
            ...(pins.some(isQuizPin)
              ? [{ label: translate("Викторина"), icon: <GraduationCap />, onClick: () => void navigate(`/s/${subject.id}/review`) }]
              : []),
            { label: translate("Закреп"), icon: <Plus />, onClick: () => openPinEditor({ subjectId: subject.id }) },
          ]}
        >
          {pins.length ? (
            <>
              <ul className="space-y-2">
                {pins.slice(0, PINS_PREVIEW).map((p) => (
                  <li key={p.id}>
                    {pinFolder(p.subjectId) && <div className="mb-0.5 text-[11px] text-muted-foreground">{pinFolder(p.subjectId)}</div>}
                    {p.kind === "link" ? (
                      <div className="rounded-xl px-3 py-2">
                        <PinBody pin={p} size="sm" />
                      </div>
                    ) : (
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => openWindow("pin", p.id)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault()
                            openWindow("pin", p.id)
                          }
                        }}
                        className="w-full cursor-pointer rounded-xl px-3 py-3 text-left outline-none transition-colors duration-(--dur-fast) hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <PinBody pin={p} size="sm" compact />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                {pins.length > PINS_PREVIEW && (
                  <Button size="sm" variant="ghost" onClick={() => setPinsOpen(true)}>
                    {translate("Ещё")} {pins.length - PINS_PREVIEW}
                  </Button>
                )}
              </div>
            </>
          ) : (
            <Empty text={translate("Нет закрепов")} />
          )}
        </Tile>

        <Tile
          highlight={tab === "tools" || drop.over}
          title={translate("Проекты")}
          icon={<FolderOpen />}
          actions={[{ label: translate("Добавить"), icon: <FileUp />, onClick: () => openToolDialog({ subjectId: subject.id }) }]}
        >
          {tools.length ? (
            <div className="flex min-w-0 flex-col items-start gap-3">
              <ToolDock tools={tools} />
            </div>
          ) : (
            <Empty text={drop.over ? translate("Импорт файлов") : translate("Нет проектов")} />
          )}
        </Tile>

        <Tile
          className="lg:col-span-3"
          highlight={tab === "boards"}
          title={translate("Доски")}
          icon={<LayoutDashboard />}
          actions={[{ label: translate("Новая"), icon: <Plus />, onClick: () => void createBoard(subject.id) }]}
        >
          {boards.length ? (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {boards.map((b) => (
                <li key={b.id}>
                  <Link
                    to={`/s/${subject.id}/b/${b.id}`}
                    viewTransition
                    className="group block rounded-xl border bg-background p-2 outline-none transition-colors duration-(--dur-fast) hover:border-(--subject)/40 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <BoardPreview data={b.data} className="aspect-[16/10] w-full rounded-lg bg-muted/40" />
                    <div className="mt-2 truncate px-1 text-[14px] font-semibold">{b.name}</div>
                    <div className="px-1 text-[12px] text-muted-foreground">
                      {b.data.nodes.length ? plural(b.data.nodes.length, ["элемент", "элемента", "элементов"]) : translate("Пустая")}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty text={translate("Нет досок")} />
          )}
        </Tile>
      </motion.div>
    </motion.div>
  )
}

function NoteDropLink({ folder, className, ...props }: Omit<ComponentProps<typeof Link>, "to"> & { folder: Subject }) {
  const drop = useNoteDrop(folder)
  return (
    <Link
      {...props}
      {...drop}
      to={`/s/${folder.id}`}
      className={cn(
        className,
        "data-note-drop:bg-accent data-note-drop:ring-2 data-note-drop:ring-highlight data-note-drop:ring-offset-2 [&>*]:pointer-events-none",
      )}
    />
  )
}

function SubjectContents({ subject, folders, notes, accent }: { subject: Subject; folders: Subject[]; notes: Note[]; accent?: Subject }) {
  const style = {
    ...(accent && subjectStyle(accent)),
    "--folder-color": accent ? "var(--subject)" : "var(--highlight)",
  } as CSSProperties

  return (
    <>
      {folders.length > 0 && (
        <ul style={style} className="mb-4 grid grid-cols-[repeat(auto-fill,minmax(min(100%,8.5rem),1fr))] gap-3">
          {folders.map((folder) => (
            <li key={folder.id} className="min-w-0">
              <NoteDropLink
                folder={folder}
                viewTransition
                title={folder.name}
                className="relative isolate block aspect-[13/10] max-w-48 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-safe:transition-transform motion-safe:duration-(--dur-fast) motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-[0.98]"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-0 text-[color-mix(in_srgb,var(--folder-color)_75%,black)] opacity-85 dark:text-[color-mix(in_srgb,var(--folder-color)_38%,black)]"
                >
                  <span className="absolute inset-x-0 top-[10%] bottom-0 rounded-lg bg-current" />
                  <span className="absolute top-0 left-0 h-[19%] w-[39%] rounded-tl-lg bg-current [clip-path:polygon(0_0,76%_0,100%_54%,100%_100%,0_100%)]" />
                  <span className="absolute inset-x-0 top-[16%] bottom-0 rounded-lg bg-[color-mix(in_srgb,var(--folder-color)_44%,var(--background))] dark:bg-[color-mix(in_srgb,var(--folder-color)_36%,var(--background))]" />
                </span>
                <span className="absolute inset-x-0 top-[16%] bottom-0 grid place-items-center px-3 text-center">
                  <span className="line-clamp-3 w-full text-[14px] leading-snug font-semibold wrap-anywhere text-foreground">
                    {folder.name}
                  </span>
                </span>
              </NoteDropLink>
            </li>
          ))}
        </ul>
      )}
      {notes.length > 0 && (
        <ul className="-mx-2">
          <NoteTree
            notes={notes}
            renderRow={(n) => (
              <>
                <Link
                  to={`/s/${subject.id}/n/${n.id}`}
                  draggable
                  viewTransition
                  className="group flex min-w-0 flex-1 items-start gap-3 rounded-xl px-2 py-2.5 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold">{n.title || translate("Без названия")}</div>
                    <div className="line-clamp-2 text-[13px] text-muted-foreground">{n.excerpt || translate("Нет текста")}</div>
                  </div>
                  <span className="shrink-0 pt-0.5 text-[12px] text-muted-foreground tabular-nums">{relativeTime(n.updated)}</span>
                </Link>
                <ExportMarkdownButton note={n} />
              </>
            )}
          />
        </ul>
      )}
      {notes.length === 0 && folders.length === 0 && <Empty text={translate("Нет конспектов")} />}
    </>
  )
}

function Tile({
  title,
  icon,
  actions = [],
  highlight,
  className,
  children,
}: {
  title: string
  icon: ReactNode
  actions?: { label: string; icon: ReactNode; onClick: () => void }[]
  highlight?: boolean
  className?: string
  children: ReactNode
}) {
  const lens = useLiquidLens({ fallback: "liquid liquid-lava" })
  return (
    <motion.section
      variants={listItem}

      className={cn(
        lens.className,
        "min-w-0 rounded-[var(--radius-surface)] p-4 outline-2 outline-transparent transition-[outline-color] duration-(--dur-slow) md:p-5",
        highlight && "outline-(--subject)/50",
        className,
      )}
    >
      <header className="mb-3 flex items-center gap-2 text-[13px] font-semibold tracking-wide text-muted-foreground uppercase [&>svg]:size-4 [&>svg]:text-(--subject)">
        {icon}
        <span className="flex-1">{title}</span>
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            onClick={action.onClick}
            className="flex min-h-9 items-center gap-1 rounded-md px-2 py-1 text-[13px] font-medium tracking-normal normal-case hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&_svg]:size-3.5"
          >
            {action.icon}
            {action.label}
          </button>
        ))}
      </header>
      {children}
    </motion.section>
  )
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-xl border border-dashed px-4 py-8 text-center text-[13px] text-muted-foreground">{text}</p>
}
