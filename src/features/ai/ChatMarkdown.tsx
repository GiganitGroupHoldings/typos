import "katex/dist/katex.min.css"
import { Copy } from "lucide-react"
import { memo, useRef, type ReactNode } from "react"
import Markdown from "react-markdown"
import highlight from "rehype-highlight"
import katex from "rehype-katex"
import gfm from "remark-gfm"
import math from "remark-math"
import { toast } from "sonner"
import { translate } from "@/app/i18n"
import { normalizeMarkdownMath } from "@/editor/texImport"

function CodeBlock({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null)
  async function copy() {
    try {
      await navigator.clipboard.writeText(ref.current?.textContent ?? "")
      toast.success(translate("Код скопирован"))
    } catch {
      toast.error(translate("Не удалось скопировать код. Выдели его и скопируй вручную."))
    }
  }
  return (
    <div className="overflow-hidden rounded-xl bg-zinc-900 text-zinc-100">
      <button type="button" onClick={copy} className="ml-auto flex items-center gap-1.5 px-3 py-2 text-xs hover:underline">
        <Copy size={14} />
        {translate("Копировать код")}
      </button>
      <pre ref={ref} className="overflow-x-auto border-t border-white/15 p-3 text-[13px]">
        {children}
      </pre>
    </div>
  )
}

export const ChatMarkdown = memo(function ChatMarkdown({ text }: { text: string }) {
  return (
    <div className="chat-prose">
      <Markdown
        remarkPlugins={[gfm, math]}
        rehypePlugins={[katex, highlight]}
        skipHtml
        components={{
          pre: CodeBlock,
          table: ({ children }) => (
            <div className="overflow-x-auto">
              <table>{children}</table>
            </div>
          ),
          a: ({ href, children }) =>
            href && /^https?:\/\//i.test(href) ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            ) : (
              <>{children}</>
            ),
          img: ({ alt }) => <span>{alt}</span>,
        }}
      >
        {normalizeMarkdownMath(text)}
      </Markdown>
    </div>
  )
})
