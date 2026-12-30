import { Loader2, SendHorizontal, Sparkles } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Link } from "react-router"
import { translate, useLanguage } from "@/app/i18n"
import { Button } from "@/components/ui/Button"
import { cn } from "@/lib/utils"
import type { AssistantChat } from "./assistantView"
import { ChatMarkdown } from "./ChatMarkdown"

/** Чат как в Notion: лента сообщений и поле ввода, Enter отправляет, Shift+Enter — новая строка. */
export function AssistantChat({ chat, onSend }: { chat: AssistantChat; onSend: (text: string) => void }) {
  useLanguage()
  const [draft, setDraft] = useState("")
  const list = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    field.current?.focus({ preventScroll: true })
  }, [])

  const follow = useRef(true)
  useLayoutEffect(() => {
    const node = list.current
    if (!node || !follow.current) return
    const last = node.lastElementChild
    node.scrollTop = last
      ? Math.min(
          node.scrollHeight - node.clientHeight,
          last.getBoundingClientRect().top - node.getBoundingClientRect().top + node.scrollTop,
        )
      : 0
  }, [chat.messages.length, chat.error])

  const submit = () => {
    const text = draft.trim()
    if (!text || chat.busy) return
    follow.current = true
    setDraft("")
    onSend(text)
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 pb-1">
      <div
        ref={list}
        onScroll={({ currentTarget: n }) => {
          follow.current = n.scrollHeight - n.clientHeight - n.scrollTop < 32
        }}
        className="thin-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pr-1 [overflow-anchor:none] [scrollbar-gutter:stable]"
        aria-live="polite"
      >
        {chat.messages.map((turn, index) => (
          <div key={index} className={cn("flex gap-2 text-[13px] leading-relaxed", turn.role === "user" && "justify-end")}>
            {turn.role === "assistant" && (
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-highlight/15">
                <Sparkles className="size-3 text-highlight" />
              </span>
            )}
            <div
              className={cn("min-w-0 break-words text-sm", turn.role === "user" ? "max-w-[85%] rounded-xl bg-accent px-3 py-2" : "flex-1")}
            >
              {turn.role === "user" ? <p className="whitespace-pre-wrap">{turn.text}</p> : <ChatMarkdown text={turn.text} />}
              {turn.boardHref && (
                <Link to={turn.boardHref} className="mt-1 inline-block text-primary underline underline-offset-2">
                  {translate("Открыть доску")}
                </Link>
              )}
            </div>
          </div>
        ))}
        {chat.busy && (
          <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <Loader2 className="size-4 motion-safe:animate-spin" /> {translate("Помощник печатает…")}
          </p>
        )}
        {chat.error && <p className="text-[12.5px] text-destructive">{chat.error}</p>}
      </div>
      <form
        className="flex items-end gap-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <textarea
          ref={field}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault()
              submit()
            }
          }}
          rows={1}
          placeholder={translate("Спроси или попроси изменить…")}
          aria-label={translate("Сообщение помощнику")}
          className="thin-scrollbar max-h-28 min-h-9 flex-1 resize-none rounded-xl border bg-background/70 px-2.5 py-1.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button type="submit" size="icon-sm" variant="ghost" aria-label={translate("Отправить")} disabled={!draft.trim() || chat.busy}>
          <SendHorizontal className="size-4" />
        </Button>
      </form>
    </div>
  )
}
