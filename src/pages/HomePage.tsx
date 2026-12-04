import { ArrowLeft, FolderPlus, Pencil } from "lucide-react"
import { motion } from "motion/react"
import { useState } from "react"
import { Link, useSearchParams } from "react-router"
import { translate, useLanguage } from "@/app/i18n"
import { Button } from "@/components/ui/Button"
import { LensBox } from "@/components/ui/LiquidLens"
import { CARD_LENS } from "@/components/ui/liquidLensOptions"
import { FolderGrid } from "@/features/subjects/FolderGrid"
import { HomeFolderDialog } from "@/features/subjects/HomeFolder"
import { SubjectBadge } from "@/features/subjects/visuals"
import { relativeTime } from "@/lib/format"
import { listItem, listParent, pageEnter } from "@/lib/motion"
import type { HomeFolder } from "@/vault/homeFolders"
import { useRecentNotes, useSubjects } from "@/vault/hooks"
import { useVault } from "@/vault/store"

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
  const subjectOf = (id: string) => subjects.find((s) => s.id === id)
  return (
    <motion.div
      {...pageEnter}
      className="mx-auto w-full max-w-[1184px] py-8 pr-[max(1rem,var(--safe-right))] pl-[max(1rem,var(--safe-left))] md:px-8 md:py-10"
    >
      {folder && (
        <Button asChild variant="ghost" className="mb-4 -ml-3">
          <Link to="/">
            <ArrowLeft />
            {translate("Папки")}
          </Link>
        </Button>
      )}
      <header className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-[28px] leading-tight font-bold tracking-tight wrap-anywhere md:text-[32px]">
            {folder?.name ?? translate("Папки")}
          </h1>
        </div>
        {folder && (
          <Button variant="outline" onClick={() => setEditing(folder)}>
            <Pencil /> {translate("Изменить папку")}
          </Button>
        )}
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

      <FolderGrid
        key={folder?.id ?? "root"}
        subjects={folder ? visibleSubjects : roots}
        folders={folder ? [] : (homeFolders ?? [])}
        canGroup={!folder}
        parentGroupId={folder?.id}
        onEditGroup={setEditing}
      />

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
