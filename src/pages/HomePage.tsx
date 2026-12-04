import { ArrowLeft, FolderPlus, Pencil } from "lucide-react"
import { motion } from "motion/react"
import { useState, type ReactNode } from "react"
import { Link, useSearchParams } from "react-router"
import { translate, useLanguage } from "@/app/i18n"
import { Button } from "@/components/ui/Button"
import { LiquidButton } from "@/components/ui/LiquidButton"
import { LensBox, useLiquidLens } from "@/components/ui/LiquidLens"
import { CARD_LENS } from "@/components/ui/liquidLensOptions"
import { HomeFolderCard, HomeFolderDialog } from "@/features/subjects/HomeFolder"
import { openNewSubject } from "@/features/subjects/subjectDialog"
import { SubjectBadge, subjectStyle } from "@/features/subjects/visuals"
import { plural, relativeTime } from "@/lib/format"
import { listItem, listParent, pageEnter } from "@/lib/motion"
import { cn } from "@/lib/utils"
import type { Subject } from "@/types"
import type { HomeFolder } from "@/vault/homeFolders"
import { useRecentNotes, useSubjects } from "@/vault/hooks"
import { useVault } from "@/vault/store"

function SubjectCard({ subject: s, children }: { subject: Subject; children: ReactNode }) {
  const lens = useLiquidLens(CARD_LENS)
  return (
    <Link
      data-ui-hover="card"
      to={`/s/${s.id}`}
      style={{ ...subjectStyle(s) }}
      className={cn(
        lens.className,
        "group block h-full rounded-[var(--radius-surface)] p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98] md:p-5",
      )}
    >
      {children}
    </Link>
  )
}

export function HomePage() {
  useLanguage()
  const subjects = useSubjects()
  const roots = subjects.filter((s) => !s.parentId)
  const homeFolders = useVault((s) => s.homeFolders)
  const [params, setParams] = useSearchParams()
  const folder = homeFolders?.find((item) => item.id === params.get("folder"))
  const [editing, setEditing] = useState<HomeFolder | null | undefined>()
  const groupedIds = new Set(homeFolders?.flatMap((item) => item.subjectIds))
  const visibleSubjects = folder
    ? roots.filter((subject) => folder.subjectIds.includes(subject.id))
    : roots.filter((subject) => !groupedIds.has(subject.id))
  const recent = useRecentNotes(5)
  const notes = useVault((s) => s.notes)
  const count = (xs: { subjectId: string }[], id: string) => xs.filter((x) => x.subjectId === id).length
  const subjectOf = (id: string) => subjects.find((s) => s.id === id)
  return (
    <motion.div
      {...pageEnter}
      className="mx-auto w-full max-w-5xl py-8 pr-[max(1rem,var(--safe-right))] pl-[max(1rem,var(--safe-left))] md:px-10 md:py-10"
    >
      {folder && (
        <Button asChild variant="ghost" className="mb-4 -ml-3">
          <Link to="/">
            <ArrowLeft />
            {translate("Предметы")}
          </Link>
        </Button>
      )}
      <header className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-[28px] leading-tight font-bold tracking-tight wrap-anywhere md:text-[32px]">
            {folder?.name ?? translate("Предметы")}
          </h1>
          <p className="mt-1 text-[15px] text-muted-foreground">
            {plural(folder ? visibleSubjects.length : roots.length, ["предмет", "предмета", "предметов"])}
          </p>
        </div>
        <Button variant="outline" onClick={() => setEditing(folder ?? null)}>
          {folder ? <Pencil /> : <FolderPlus />}
          {translate(folder ? "Изменить папку" : "Большая папка")}
        </Button>
      </header>
      {editing !== undefined && (
        <HomeFolderDialog
          folder={editing}
          onClose={() => {
            setEditing(undefined)
            if (folder && !useVault.getState().homeFolders?.some((item) => item.id === folder.id)) setParams({})
          }}
        />
      )}
      {folder && !visibleSubjects.length && (
        <div className="mt-8 rounded-3xl border border-dashed px-6 py-14 text-center">
          <p className="text-[17px] font-semibold">{translate("Папка пуста")}</p>
          <Button variant="outline" className="mt-4" onClick={() => setEditing(folder)}>
            <FolderPlus />
            {translate("Добавить папки")}
          </Button>
        </div>
      )}

      {!folder && !roots.length && !homeFolders?.length && (
        <div className="mt-8 rounded-3xl border border-dashed px-6 py-14 text-center">
          <p className="text-[17px] font-semibold">{translate("Нет предметов")}</p>
          <LiquidButton size="xl" className="mt-6 rounded-full font-semibold" onClick={openNewSubject}>
            <FolderPlus /> {translate("Новый предмет")}
          </LiquidButton>
        </div>
      )}

      <motion.ul
        variants={listParent}
        initial="hidden"
        animate="show"
        className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        {!folder &&
          homeFolders?.map((item) => (
            <motion.li key={item.id} variants={listItem}>
              <HomeFolderCard folder={item} subjects={roots.filter((subject) => item.subjectIds.includes(subject.id))} />
            </motion.li>
          ))}
        {visibleSubjects.map((s) => (
          <motion.li key={s.id} variants={listItem}>
            <SubjectCard subject={s}>
              <SubjectBadge subject={s} size="lg" />
              <div className="mt-4 text-[17px] font-semibold tracking-tight">{s.name}</div>
              <div className="mt-1 text-[13px] text-muted-foreground">
                {plural(count(notes, s.id), ["конспект", "конспекта", "конспектов"])}
              </div>
              <div
                aria-hidden
                className="mt-4 h-1 w-10 origin-left rounded-full bg-(--subject) transition-transform duration-(--dur-slow) ease-(--ease-out) group-hover:scale-x-150"
              />
            </SubjectCard>
          </motion.li>
        ))}
      </motion.ul>

      {!folder && !!recent.length && <h2 className="mt-12 mb-3 text-[20px] font-semibold tracking-tight">{translate("Недавние")}</h2>}
      {!folder && !!recent.length && (
        <LensBox lens={CARD_LENS} className="rounded-[var(--radius-surface)]">
          <motion.ul
            variants={listParent}
            initial="hidden"
            animate="show"
            className="divide-y rounded-[inherit] [&>li:first-child>a]:rounded-t-[inherit] [&>li:last-child>a]:rounded-b-[inherit] [&>li]:rounded-[inherit]"
          >
            {recent.map((n) => {
              const s = subjectOf(n.subjectId)
              if (!s) return null
              return (
                <motion.li key={n.id} variants={listItem}>
                  <Link
                    to={`/s/${s.id}/n/${n.id}`}
                    className="flex items-center gap-3 px-4 py-3 outline-none hover:bg-accent focus-visible:bg-accent"
                  >
                    <SubjectBadge subject={s} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px] font-medium">{n.title || translate("Без названия")}</div>
                      <div className="truncate text-[13px] text-muted-foreground">{n.excerpt}</div>
                    </div>
                    <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">{relativeTime(n.updated)}</span>
                  </Link>
                </motion.li>
              )
            })}
          </motion.ul>
        </LensBox>
      )}
    </motion.div>
  )
}
