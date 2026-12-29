import { ArrowLeft, ArrowRight, Check, Flag, RotateCcw, Shuffle, X } from "lucide-react"
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from "motion/react"
import { useEffect, useState } from "react"
import { Link, Navigate, useParams } from "react-router"
import { translate, useLanguage } from "@/app/i18n"
import { Button } from "@/components/ui/Button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/Dialog"
import { Kbd } from "@/components/ui/Kbd"
import { openPinEditor } from "@/features/pins/PinEditorDialog"
import { PinMarkdown } from "@/features/pins/PinRichText"
import { SubjectBadge, subjectStyle } from "@/features/subjects/visuals"
import { dur, easeIn, easeOut, pageEnter, spring, springSoft } from "@/lib/motion"
import { isQuizPin } from "@/lib/pins"
import { Tex } from "@/lib/Tex"
import { cn } from "@/lib/utils"
import type { Pin } from "@/types"
import { usePinsOfTree, useSubject } from "@/vault/hooks"
import "./review.css"

export function ReviewPage() {
  useLanguage()
  const { subjectId } = useParams()
  const subject = useSubject(subjectId)
  const pins = usePinsOfTree(subjectId).filter(isQuizPin)
  const [round, setRound] = useState(0)
  const [shuffled, setShuffled] = useState(false)
  const [visibleCount, setVisibleCount] = useState(1)

  if (!subject) return <Navigate to="/" replace />
  if (!pins.length)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-10 text-center">
        <p className="text-[17px] font-semibold">{translate("Повторять пока нечего")}</p>
        <p className="text-sm text-muted-foreground">
          {translate("Включи «Включать в викторину» у нужных закрепов предмета «{0}».", subject.name)}
        </p>
        <Button variant="outline" asChild>
          <Link to={`/s/${subject.id}?tab=pins`}>{translate("К закрепу")}</Link>
        </Button>
      </div>
    )

  return (
    <motion.div
      {...pageEnter}
      style={subjectStyle(subject)}
      className={`mx-auto flex min-h-full w-full flex-col px-4 py-8 md:px-6 ${visibleCount === 1 ? "max-w-2xl" : "max-w-6xl"}`}
    >
      <header className="mb-6 flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon-sm" asChild aria-label={translate("Назад к предмету")}>
          <Link to={`/s/${subject.id}`} viewTransition>
            <ArrowLeft />
          </Link>
        </Button>
        <SubjectBadge subject={subject} size="sm" />
        <h1 className="flex-1 truncate text-[17px] font-semibold">{translate("Повторение")}</h1>
        <label className="flex items-center gap-2 text-[13px]">
          {translate("На экране")}
          <select
            aria-label={translate("Карточек на экране")}
            value={visibleCount}
            onChange={(event) => setVisibleCount(Number(event.target.value))}
            className="h-9 rounded-lg border bg-background px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {[1, 2, 3, 5].map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </select>
        </label>
        <Button
          variant={shuffled ? "secondary" : "ghost"}
          size="sm"
          aria-pressed={shuffled}
          onClick={() => {
            setShuffled((v) => !v)
            setRound((r) => r + 1)
          }}
        >
          <Shuffle /> {translate("Перемешать")}
        </Button>
      </header>
      <Session
        key={`${round}-${pins.map((p) => p.id).join()}`}
        pins={pins}
        shuffle={shuffled}
        visibleCount={visibleCount}
        onRestart={() => setRound((r) => r + 1)}
      />
    </motion.div>
  )
}

function shuffleArr<T>(a: T[]): T[] {
  const r = [...a]
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[r[i], r[j]] = [r[j], r[i]]
  }
  return r
}

function Session({
  pins,
  shuffle,
  visibleCount,
  onRestart,
}: {
  pins: Pin[]
  shuffle: boolean
  visibleCount: number
  onRestart: () => void
}) {
  useLanguage()
  const [order] = useState(() => (shuffle ? shuffleArr(pins) : pins).map((pin) => pin.id))
  const [offset, setOffset] = useState(0)
  const [marks, setMarks] = useState<Record<string, boolean>>({})
  const [finished, setFinished] = useState(false)
  const [moving, setMoving] = useState(false)
  const reducedMotion = useReducedMotion()
  const total = pins.length
  const cards = order
    .slice(offset, offset + visibleCount)
    .map((id) => pins.find((pin) => pin.id === id))
    .filter((pin) => pin !== undefined)
  const hasNext = offset + cards.length < order.length
  const remembered = Object.values(marks).filter(Boolean).length
  const forgotten = Object.values(marks).filter((value) => !value).length

  return (
    <div className="flex flex-1 flex-col">
      <div className="mb-4 flex items-center gap-3 text-[13px] text-muted-foreground tabular-nums">
        <div
          className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={finished ? total : offset}
        >
          <motion.div
            className="h-full origin-left rounded-full bg-(--subject)"
            animate={{ scaleX: (finished ? total : offset) / total }}
            transition={spring}
          />
        </div>
        {finished ? total : offset} / {total}
      </div>

      <div inert={moving}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={finished ? "finished" : offset}
            variants={{
              enter: { opacity: 0, y: reducedMotion ? 0 : 24 },
              show: { opacity: 1, y: 0, transition: { duration: reducedMotion ? 0 : dur.slow, ease: easeOut } },
              exit: { opacity: 0, y: reducedMotion ? 0 : -16, transition: { duration: reducedMotion ? 0 : dur.fast, ease: easeIn } },
            }}
            initial="enter"
            animate="show"
            exit="exit"
            onAnimationComplete={(state) => {
              if (state === "show") setMoving(false)
            }}
          >
            {finished ? (
              <div className="flex flex-col items-center gap-5 py-12 text-center">
                <motion.div
                  initial={{ scale: reducedMotion ? 1 : 0.6 }}
                  animate={{ scale: 1 }}
                  transition={springSoft}
                  className="flex size-20 items-center justify-center rounded-full bg-(--subject)/15 text-(--subject)"
                >
                  <Flag className="size-9" />
                </motion.div>
                <h2 className="text-[26px] font-bold tracking-tight">{translate("Викторина завершена")}</h2>
                <dl className="grid grid-cols-3 gap-3">
                  {[
                    [translate("Помню"), remembered],
                    [translate("Не помню"), forgotten],
                    [translate("Не отмечено"), total - remembered - forgotten],
                  ].map(([label, count]) => (
                    <div key={label} className="rounded-2xl border bg-card px-4 py-4">
                      <dt className="text-[12px] text-muted-foreground">{label}</dt>
                      <dd className="text-[28px] font-bold tabular-nums">{count}</dd>
                    </div>
                  ))}
                </dl>
                <Button size="lg" onClick={onRestart}>
                  <RotateCcw /> {translate("Ещё раз")}
                </Button>
              </div>
            ) : (
              <div className={`grid items-start gap-5 ${visibleCount > 1 ? "md:grid-cols-2" : ""}`}>
                {cards.map((card, index) => (
                  <ReviewCard
                    key={card.id}
                    card={card}
                    index={index}
                    keyboard={visibleCount === 1}
                    mark={marks[card.id]}
                    onMark={(knew) => setMarks((previous) => ({ ...previous, [card.id]: knew }))}
                  />
                ))}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
      {!finished && (
        <div className="mt-7 flex flex-wrap items-center justify-end gap-3 border-t pt-5">
          <Button
            variant={hasNext ? "outline" : "default"}
            size="lg"
            disabled={moving}
            onClick={() => {
              setMoving(true)
              setFinished(true)
            }}
          >
            <Flag /> {translate("Завершить")}
          </Button>
          {hasNext && (
            <Button
              size="lg"
              disabled={moving}
              onClick={() => {
                setMoving(true)
                setOffset((previous) => previous + cards.length)
              }}
            >
              {translate("Следующие вопросы")} <ArrowRight />
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

function ReviewCard({
  card,
  index,
  keyboard,
  mark,
  onMark,
}: {
  card: Pin
  index: number
  keyboard: boolean
  mark?: boolean
  onMark: (knew: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const [shownHints, setShownHints] = useState(0)
  const reducedMotion = useReducedMotion()
  const tiltX = useMotionValue(0)
  const tiltY = useMotionValue(0)
  const rotateX = useSpring(tiltX, springSoft)
  const rotateY = useSpring(tiltY, springSoft)
  const resetTilt = () => {
    tiltX.set(0)
    tiltY.set(0)
  }

  useEffect(() => {
    if (!keyboard || open) return
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        (event.target as HTMLElement).closest('button, a, input, select, textarea, summary, [contenteditable="true"], [role="dialog"]')
      )
        return
      if (event.code === "Space" || event.code === "Enter") {
        event.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [keyboard, open])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <motion.article
        aria-label={card.title}
        initial={{ opacity: reducedMotion ? 1 : 0, y: reducedMotion ? 0 : 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reducedMotion ? 0 : dur.slow, delay: reducedMotion ? 0 : index * 0.045, ease: easeOut }}
        style={{ rotateX: reducedMotion ? 0 : rotateX, rotateY: reducedMotion ? 0 : rotateY, transformPerspective: 1000 }}
        onPointerMove={(event) => {
          if (reducedMotion || open || event.pointerType !== "mouse") return
          const rect = event.currentTarget.getBoundingClientRect()
          tiltX.set((-(event.clientY - rect.top - rect.height / 2) / rect.height) * 10)
          tiltY.set(((event.clientX - rect.left - rect.width / 2) / rect.width) * 12)
        }}
        onPointerLeave={resetTilt}
        onPointerDown={resetTilt}
        className={cn(
          "relative min-w-0 overflow-hidden rounded-3xl border bg-card text-card-foreground shadow-float transition-shadow hover:shadow-xl",
          mark === true && "border-emerald-500/60",
          mark === false && "border-destructive/60",
        )}
      >
        {mark !== undefined && (
          <motion.span
            key={String(mark)}
            role="status"
            aria-label={mark ? translate("Помню") : translate("Не помню")}
            initial={{ scale: reducedMotion ? 1 : 0.5 }}
            animate={{ scale: 1 }}
            transition={springSoft}
            className={cn(
              "absolute top-4 right-4 flex size-8 items-center justify-center rounded-full",
              mark ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-destructive/15 text-destructive",
            )}
          >
            {mark ? <Check className="size-4" /> : <X className="size-4" />}
          </motion.span>
        )}
        <div className="p-5 md:p-8">
          <DialogTrigger asChild>
            <button
              type="button"
              aria-label={translate("Показать ответ")}
              className="flex min-h-48 w-full flex-col items-center justify-center gap-4 rounded-xl text-center outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="text-[13px] font-semibold tracking-wide text-(--subject) uppercase">{translate("Вспомни")}</span>
              <span className="text-[26px] leading-tight font-bold tracking-tight">{card.title}</span>
              <span className="text-[13px] text-muted-foreground">
                {translate("Показать ответ")} {keyboard && <Kbd>{translate("Пробел")}</Kbd>}
              </span>
            </button>
          </DialogTrigger>
          <div className="mt-4 space-y-3 border-t pt-4">
            {card.hints?.length ? (
              <>
                {card.hints.slice(0, shownHints).map((hint, index) => (
                  <div key={index} className="rounded-xl border bg-muted px-3 py-2">
                    <div className="text-[13px] font-semibold">{hint.title}</div>
                    <PinMarkdown text={hint.text} className="text-[13px]" />
                  </div>
                ))}
                {shownHints < card.hints.length && (
                  <Button size="sm" variant="outline" onClick={() => setShownHints((count) => count + 1)}>
                    {shownHints ? translate("Ещё подсказка") : translate("Подсказка")}
                  </Button>
                )}
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted-foreground">
                <span>{translate("Подсказок пока нет")}</span>
                <Button size="sm" variant="ghost" onClick={() => openPinEditor({ subjectId: card.subjectId, pinId: card.id })}>
                  {translate("Добавить подсказки")}
                </Button>
              </div>
            )}
          </div>
        </div>
      </motion.article>
      <DialogContent
        surface="solid"
        aria-describedby={undefined}
        className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl"
        style={{
          animation: reducedMotion
            ? "none"
            : open
              ? "quiz-dialog-in 300ms cubic-bezier(0.22, 1, 0.36, 1)"
              : "quiz-dialog-out 160ms ease-in",
        }}
        onKeyDown={(event) => {
          if ((event.target as HTMLElement).closest('input, select, textarea, [contenteditable="true"]')) return
          if (event.code === "ArrowLeft" || event.code === "KeyF") {
            event.preventDefault()
            onMark(false)
          } else if (event.code === "ArrowRight" || event.code === "KeyJ") {
            event.preventDefault()
            onMark(true)
          }
        }}
      >
        <DialogHeader className="shrink-0 border-b px-5 py-5 pr-14 md:px-8 md:pr-14">
          <DialogTitle className="text-left text-[18px] leading-snug font-semibold">{card.title}</DialogTitle>
        </DialogHeader>
        <div className="thin-scrollbar min-h-0 overflow-y-auto px-5 py-5 md:px-8">
          {card.tex && (
            <div className="thin-scrollbar max-w-full overflow-x-auto py-2 text-[22px]">
              <Tex tex={card.tex} block />
            </div>
          )}
          {card.text && <PinMarkdown text={card.text} className="text-[15px]" />}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-3 border-t p-4">
          <Button
            variant={mark === false ? "destructive" : "outline"}
            size="icon-lg"
            aria-label={translate("Не помню")}
            aria-pressed={mark === false}
            title={translate("Не помню")}
            className="size-11"
            onClick={() => onMark(false)}
          >
            <X />
          </Button>
          <Button
            variant="outline"
            size="icon-lg"
            aria-label={translate("Помню")}
            aria-pressed={mark === true}
            title={translate("Помню")}
            className={cn("size-11", mark === true && "border-emerald-500/60 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400")}
            onClick={() => onMark(true)}
          >
            <Check />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
