import { Placeholder } from "@tiptap/extensions"
import { EditorContent, useEditor } from "@tiptap/react"
import { Code, Table } from "lucide-react"
import { useMemo } from "react"
import { translate, useLanguage } from "@/app/i18n"
import { BubbleToolbar } from "@/editor/BubbleToolbar"
import { buildExtensions } from "@/editor/extensions"
import { TableMenu } from "@/editor/TableMenu"
import { normalizeMarkdownMath } from "@/editor/texImport"
import { cn } from "@/lib/utils"

function pinExtensions(placeholder?: string) {
  const extensions = buildExtensions({ diagrams: true, ascii: true, widgets: true })
  return placeholder ? [...extensions, Placeholder.configure({ placeholder })] : extensions
}

/** Редактор объяснения и подсказок закрепа на тех же расширениях, что и конспект. */
export function PinRichTextField({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className,
}: {
  value: string
  onChange: (markdown: string) => void
  placeholder?: string
  ariaLabel?: string
  className?: string
}) {
  useLanguage()
  const extensions = useMemo(() => pinExtensions(placeholder), [placeholder])
  const editor = useEditor({
    extensions,
    content: normalizeMarkdownMath(value || ""),
    contentType: "markdown",
    editorProps: { attributes: { "aria-label": ariaLabel ?? placeholder ?? translate("Текст закрепа") } },
    onUpdate: ({ editor }) => onChange(editor.getMarkdown()),
  })

  return (
    <div className={cn("rounded-lg border bg-background focus-within:ring-2 focus-within:ring-ring", className)}>
      {editor && (
        <div className="flex items-center gap-1 border-b px-2 py-1">
          <button
            type="button"
            title={translate("Таблица")}
            aria-label={translate("Таблица")}
            onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
            className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Table className="size-3.5" /> {translate("Таблица")}
          </button>
          <button
            type="button"
            title="HTML"
            aria-label="HTML"
            onClick={() => editor.chain().focus().toggleCodeBlock({ language: "html" }).run()}
            className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Code className="size-3.5" /> HTML
          </button>
        </div>
      )}
      <div className="thin-scrollbar max-h-72 overflow-y-auto px-3 py-2">
        <EditorContent editor={editor} className="note-prose pin-prose" />
      </div>
      {editor && <BubbleToolbar editor={editor} linkRequest={0} />}
      {editor && <TableMenu editor={editor} />}
    </div>
  )
}

/** Read-only Markdown-рендер объяснения и подсказок закрепа. */
export function PinMarkdown({ text, className }: { text: string; className?: string }) {
  const extensions = useMemo(() => pinExtensions(), [])
  const editor = useEditor(
    {
      extensions,
      content: normalizeMarkdownMath(text),
      contentType: "markdown",
      editable: false,
    },
    [text, extensions],
  )
  return (
    <div className={cn("note-prose pin-prose", className)}>
      <EditorContent editor={editor} />
    </div>
  )
}
