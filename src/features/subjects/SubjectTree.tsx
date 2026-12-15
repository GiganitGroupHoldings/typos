import { ChevronRight, FileText, Folder, FolderOpen, LayoutDashboard, Pin } from "lucide-react"
import { AnimatePresence, LayoutGroup, motion } from "motion/react"
import { useState } from "react"
import { Link, useLocation, useParams, useSearchParams } from "react-router"
import { translate, useLanguage } from "@/app/i18n"
import { SidebarMenu, SidebarMenuButton } from "@/components/ui/Sidebar"
import { useNoteDrop } from "@/features/notes/noteDrag"
import { dur, easeOut, spring } from "@/lib/motion"
import { cn } from "@/lib/utils"
import type { Subject, SubjectTab } from "@/types"
import type { HomeFolder } from "@/vault/homeFolders"
import { useBoardsOf, useNotesOf, usePinsOf, useSubjects, useToolsOf } from "@/vault/hooks"
import { useVault } from "@/vault/store"
import { tabOfPath } from "./tabs"
import { SubjectBadge } from "./visuals"

const ROW = 44

function TraceLine({ index, last }: { index: number; last: boolean }) {
  const mid = ROW / 2
  const d = last ? `M7 0 V${mid - 5} Q7 ${mid} 12 ${mid} H17` : `M7 0 V${ROW} M7 ${mid} H17`
  return (
    <svg aria-hidden width="18" height={ROW} viewBox={`0 0 18 ${ROW}`} className="absolute top-0 left-3 text-sidebar-foreground/35">
      <motion.path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.25}
        strokeLinecap="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: dur.slow, ease: easeOut, delay: index * 0.05 }}
      />
    </svg>
  )
}

const sections: { tab: SubjectTab; label: string; icon: typeof FileText }[] = [
  { tab: "notes", label: "Конспекты", icon: FileText },
  { tab: "pins", label: "Закреп", icon: Pin },
  { tab: "tools", label: "Проекты", icon: FolderOpen },
  { tab: "boards", label: "Доски", icon: LayoutDashboard },
]

function SubjectNode({
  subject,
  childrenByParent,
  activeFolders,
}: {
  subject: Subject
  childrenByParent: Map<string, Subject[]>
  activeFolders: Set<string>
}) {
  useLanguage()
  const { subjectId } = useParams()
  const [params] = useSearchParams()
  const { pathname } = useLocation()
  const active = subjectId === subject.id
  const [override, setOverride] = useState<{ subjectId?: string; open: boolean }>()
  const open = override?.open || (activeFolders.has(subject.id) && override?.subjectId !== subjectId)
  const setOpen = (value: boolean) => setOverride({ subjectId, open: value })
  const children = childrenByParent.get(subject.id) ?? []
  const drop = useNoteDrop(subject)
  const visibleSections = subject.parentId ? [] : sections
  const canExpand = visibleSections.length > 0 || children.length > 0
  const counts: Record<SubjectTab, number> = {
    notes: useNotesOf(subject.id).length,
    pins: usePinsOf(subject.id).length,
    tools: useToolsOf(subject.id).length,
    boards: useBoardsOf(subject.id).length,
  }
  const currentTab: SubjectTab = (params.get("tab") as SubjectTab) ?? tabOfPath(pathname)

  return (
    <motion.li layout="position" transition={spring} className="relative list-none">
      <div className="group/row flex items-center">
        <SidebarMenuButton asChild isActive={active && pathname === `/s/${subject.id}`} className={cn(canExpand && "pr-12")}>
          <Link
            {...drop}
            to={`/s/${subject.id}`}
            title={subject.name}
            onClick={() => setOpen(true)}
            className="data-note-drop:bg-sidebar-accent data-note-drop:ring-2 data-note-drop:ring-sidebar-ring data-note-drop:ring-inset"
          >
            {!subject.parentId && <SubjectBadge subject={subject} size="sm" />}
            <span className="font-medium">{subject.name}</span>
          </Link>
        </SidebarMenuButton>
        {canExpand && (
          <button
            type="button"
            aria-label={open ? translate("Свернуть «{0}»", subject.name) : translate("Развернуть «{0}»", subject.name)}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-lg text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none"
          >
            <motion.span animate={{ rotate: open ? 90 : 0 }} transition={spring} className="flex">
              <ChevronRight className="size-5" />
            </motion.span>
          </button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {open && canExpand && (
          <motion.ul
            key="children"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0, transition: { duration: dur.base, ease: easeOut } }}
            exit={{ opacity: 0, transition: { duration: dur.base * 0.65 } }}
            className="relative"
          >
            {visibleSections.map((s, i) => {
              const isCurrent = active && currentTab === s.tab && !pathname.endsWith(subject.id)
              const Icon = s.icon
              return (
                <li key={s.tab} className="relative" style={{ height: ROW }}>
                  <TraceLine index={i} last={i === visibleSections.length - 1 && children.length === 0} />
                  <Link
                    to={`/s/${subject.id}?tab=${s.tab}`}
                    data-active={isCurrent || undefined}
                    className={cn(
                      "ml-8 flex h-full items-center gap-2.5 rounded-lg px-2 text-[15px] text-sidebar-foreground outline-none",
                      "hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                      "data-active:bg-sidebar-accent data-active:font-medium data-active:text-sidebar-foreground",
                    )}
                  >
                    <Icon className="size-[18px] shrink-0 opacity-70" />
                    <span className="flex-1 truncate">{translate(s.label)}</span>
                    <span className="shrink-0 text-[13px] text-sidebar-foreground tabular-nums">{counts[s.tab]}</span>
                  </Link>
                </li>
              )
            })}
            {children.map((child, index) => (
              <li key={child.id} className="relative pl-8">
                <TraceLine index={visibleSections.length + index} last={index === children.length - 1} />
                {index < children.length - 1 && (
                  <span aria-hidden className="absolute top-11 bottom-0 left-[19px] w-px bg-sidebar-foreground/35" />
                )}
                <ul>
                  <SubjectNode subject={child} childrenByParent={childrenByParent} activeFolders={activeFolders} />
                </ul>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </motion.li>
  )
}

function HomeFolderNode({ folder, children, active }: { folder: HomeFolder; children: React.ReactNode; active: boolean }) {
  const [expanded, setExpanded] = useState<boolean>()
  const [params] = useSearchParams()
  const { pathname } = useLocation()
  const selected = pathname === "/" && params.get("folder") === folder.id
  const open = expanded ?? (active || selected)
  return (
    <li className="relative list-none">
      <div className="relative flex items-center">
        <SidebarMenuButton asChild isActive={selected} className="pr-12">
          <Link to={`/?folder=${encodeURIComponent(folder.id)}`} onClick={() => setExpanded(true)} title={folder.name}>
            <Folder className="size-5 shrink-0 text-muted-foreground" />
            <span className="truncate font-medium">{folder.name}</span>
          </Link>
        </SidebarMenuButton>
        <button
          type="button"
          aria-label={translate(open ? "Свернуть «{0}»" : "Развернуть «{0}»", folder.name)}
          aria-expanded={open}
          onClick={() => setExpanded(!open)}
          className="absolute right-0 flex size-11 items-center justify-center rounded-lg hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none"
        >
          <ChevronRight className={cn("size-5 transition-transform", open && "rotate-90")} />
        </button>
      </div>
      {open && <ul className="ml-4 border-l border-sidebar-foreground/15 pl-2">{children}</ul>}
    </li>
  )
}

export function SubjectTree() {
  const subjects = useSubjects()
  const homeFolders = useVault((s) => s.homeFolders)
  const { subjectId } = useParams()
  const byId = new Map(subjects.map((s) => [s.id, s]))
  const childrenByParent = new Map<string, Subject[]>()
  const activeFolders = new Set<string>()
  for (const subject of subjects) {
    if (!subject.parentId) continue
    const children = childrenByParent.get(subject.parentId) ?? []
    children.push(subject)
    childrenByParent.set(subject.parentId, children)
  }
  for (let folder = subjectId; folder && !activeFolders.has(folder); folder = byId.get(folder)?.parentId) activeFolders.add(folder)
  return (
    <LayoutGroup>
      <SidebarMenu className="gap-0.5">
        {homeFolders?.map((folder) => (
          <HomeFolderNode key={folder.id} folder={folder} active={folder.subjectIds.some((id) => activeFolders.has(id))}>
            {subjects
              .filter((s) => !s.parentId && folder.subjectIds.includes(s.id))
              .map((s) => (
                <SubjectNode key={s.id} subject={s} childrenByParent={childrenByParent} activeFolders={activeFolders} />
              ))}
          </HomeFolderNode>
        ))}
        {subjects
          .filter((s) => !s.parentId && !homeFolders?.some((folder) => folder.subjectIds.includes(s.id)))
          .map((s) => (
            <SubjectNode key={s.id} subject={s} childrenByParent={childrenByParent} activeFolders={activeFolders} />
          ))}
      </SidebarMenu>
    </LayoutGroup>
  )
}
