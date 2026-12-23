import { ArrowLeft, Check, RotateCcw, Shuffle, X } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { Link, Navigate, useParams } from "react-router"
import { translate, useLanguage } from "@/app/i18n"
import { Button } from "@/components/ui/Button"
import { Kbd } from "@/components/ui/Kbd"
import { PinMarkdown } from "@/features/pins/PinRichText"
import { SubjectBadge, subjectStyle } from "@/features/subjects/visuals"
import { plural } from "@/lib/format"
import { dur, easeIn, easeOut, pageEnter, spring } from "@/lib/motion"
import { isQuizPin } from "@/lib/pins"
import { Tex } from "@/lib/Tex"
import type { Pin } from "@/types"
import { usePinsOfTree, useSubject } from "@/vault/hooks"

export function ReviewPage() {
  useLanguage()
  const { subjectId } = useParams()
  const subject = useSubject(subjectId)
  const pins = usePinsOfTree(subjectId).filter(isQuizPin)
  const [round, setRound] = useState(0)
  const [shuffled, setShuffled] = useState(false)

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
    <motion.div {...pageEnter} style={subjectStyle(subject)} className="mx-auto flex min-h-full w-full max-w-2xl flex-col px-6 py-8">
      <header className="mb-6 flex items-center gap-3">
        <Button variant="ghost" size="icon-sm" asChild aria-label={translate("Назад к предмету")}>
          <Link to={`/s/${subject.id}`} viewTransition>
            <ArrowLeft />
          </Link>
        </Button>
        <SubjectBadge subject={subject} size="sm" />
        <h1 className="flex-1 truncate text-[17px] font-semibold">{translate("Повторение")}</h1>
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
      <Session key={`${round}-${pins.map((p) => p.id).join()}`} pins={pins} shuffle={shuffled} onRestart={() => setRound((r) => r + 1)} />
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

function Session({ pins, shuffle, onRestart }: { pins: Pin[]; shuffle: boolean; onRestart: () => void }) {
  useLanguage()
  const initial = useMemo(() => (shuffle ? shuffleArr(pins) : pins), [pins, shuffle])
  const [queue, setQueue] = useState(initial)
  const [flipped, setFlipped] = useState(false)
  const [shownHints, setShownHints] = useState(0)
  const [firstTry, setFirstTry] = useState(new Set<string>())
  const [missed, setMissed] = useState(new Set<string>())
  const total = pins.length
  const done = total - new Set(queue.map((p) => p.id)).size
  const card = queue[0]

  const answer = useCallback(
    (knew: boolean) => {
      if (!card) return
      setFlipped(false)
      setShownHints(0)
      if (knew) {
        if (!missed.has(card.id)) setFirstTry((s) => new Set(s).add(card.id))
        setQueue((q) => q.slice(1))
      } else {
        setMissed((s) => new Set(s).add(card.id))
        setQueue((q) => [...q.slice(1), q[0]])
      }
    },
    [card, missed],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) return
      if (e.code === "Space" || e.code === "Enter") {
        e.preventDefault()
        if (!flipped) setFlipped(true)
        else answer(true)
      } else if (flipped && (e.code === "ArrowRight" || e.code === "KeyJ")) answer(true)
      else if (flipped && (e.code === "ArrowLeft" || e.code === "KeyF")) answer(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [flipped, answer])

  if (!card)
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1, transition: spring }}
        className="flex flex-1 flex-col items-center justify-center gap-3 text-center"
      >
        <div className="flex size-16 items-center justify-center rounded-full bg-(--subject)/15 text-(--subject)">
          <Check className="size-8" />
        </div>
        <h2 className="text-[24px] font-bold tracking-tight">{translate("Круг пройден")}</h2>
        <p className="text-[15px] text-muted-foreground">
          {translate("С первого раза: {0} из {1}", firstTry.size, plural(total, ["карточки", "карточек", "карточек"]))}
        </p>
        <Button className="mt-2" onClick={onRestart}>
          <RotateCcw /> {translate("Ещё раз")}
        </Button>
      </motion.div>
    )

  return (
    <div className="flex flex-1 flex-col">
      <div className="mb-4 flex items-center gap-3 text-[13px] text-muted-foreground tabular-nums">
        <div
          className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
        >
          <motion.div className="h-full origin-left rounded-full bg-(--subject)" animate={{ scaleX: done / total }} transition={spring} />
        </div>
        {done} / {total}
      </div>

      <div className="relative flex-1 [perspective:1200px]">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={card.id + (missed.has(card.id) ? "-again" : "")}
            role="button"
            tabIndex={0}
            onClick={() => setFlipped((f) => !f)}
            onKeyDown={(event) => {
              if (event.key === "Enter") setFlipped((f) => !f)
            }}
            aria-label={flipped ? translate("Показать вопрос") : translate("Показать ответ")}
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0, transition: { duration: dur.slow, ease: easeOut } }}
            exit={{ opacity: 0, x: -40, transition: { duration: dur.base * 0.65, ease: easeIn } }}
            className="block h-full min-h-72 w-full rounded-3xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <motion.div
              animate={{ rotateY: flipped ? 180 : 0 }}
              transition={spring}
              className="relative size-full min-h-72 [transform-style:preserve-3d]"
            >
              <Face>
                <span className="text-[13px] font-semibold tracking-wide text-(--subject) uppercase">{translate("Вспомни")}</span>
                <span className="mt-3 text-[28px] leading-tight font-bold tracking-tight">{card.title}</span>
                {!!card.hints?.length && (
                  <div className="mt-4 w-full max-w-md space-y-2" onClick={(event) => event.stopPropagation()}>
                    {card.hints.slice(0, shownHints).map((hint, index) => (
                      <div key={index} className="rounded-xl border bg-background/60 px-3 py-2 text-left">
                        <div className="text-[12px] font-semibold">{hint.title}</div>
                        <PinMarkdown text={hint.text} className="text-[12px] text-muted-foreground" />
                      </div>
                    ))}
                    {shownHints < card.hints.length && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={(event) => {
                          event.stopPropagation()
                          setShownHints((n) => n + 1)
                        }}
                      >
                        {shownHints ? translate("Ещё подсказка") : translate("Подсказка")}
                      </Button>
                    )}
                  </div>
                )}
                <span className="mt-6 text-[13px] text-muted-foreground">
                  {translate("Перевернуть")} <Kbd>{translate("Пробел")}</Kbd>
                </span>
              </Face>
              <Face back>
                <span className="text-[15px] font-semibold">{card.title}</span>
                {card.tex && (
                  <div className="thin-scrollbar mt-4 max-w-full overflow-x-auto text-[22px]">
                    <Tex tex={card.tex} block />
                  </div>
                )}
                {card.text && <PinMarkdown text={card.text} className="mt-3 w-full text-[15px] text-muted-foreground" />}
              </Face>
            </motion.div>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3" aria-hidden={!flipped}>
        <Button size="lg" variant="outline" disabled={!flipped} onClick={() => answer(false)}>
          <X /> {translate("Не помню")} <Kbd className="ml-1">←</Kbd>
        </Button>
        <Button size="lg" disabled={!flipped} onClick={() => answer(true)}>
          <Check /> {translate("Помню")} <Kbd className="ml-1">→</Kbd>
        </Button>
      </div>
    </div>
  )
}

function Face({ back, children }: { back?: boolean; children: ReactNode }) {
  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center rounded-3xl border bg-card p-8 text-center shadow-float [backface-visibility:hidden]"
      style={back ? { transform: "rotateY(180deg)" } : undefined}
    >
      {children}
    </div>
  )
}
