import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { errorText } from "@/lib/errors"
import { SUBJECT_COLOR_IDS, SUBJECT_ICON_IDS } from "@/lib/subjectPalette"
import type { VaultAdapter } from "@/storage/VaultAdapter"
import type { SubjectColor, SubjectIcon } from "@/types"
import type { PinInput } from "@/vault/repo"
import type { BoardEdit } from "./boards"
import { LocalFiles } from "./localFiles"
import type { ProjectReadOptions } from "./projectText"
import { StudyVault, type PinDraft } from "./vault"

const INSTRUCTIONS = `Хранилище учебных конспектов пользователя (приложение TYPOS, как Apple Notes). Предмет = папка; в нём конспекты (Markdown), закреп (текст, необязательный LaTeX и полезные ссылки; quiz — участие в викторине), «Проекты» (HTML-тулзы, PDF, презентации, документы, картинки) и «Доски» (полотна как в Miro: стикеры, карточки, рамки и стрелки).

Подпапку можно указать по id или пути из list_subjects (например, «Математика/Семинары»). get_subject с recursive: true показывает содержимое всей ветки. search в предмете включает его подпапки и ищет проекты по названию и имени файла. Для текста PDF и DOCX вызови read_project с id проекта.

Формат конспекта — Markdown, который понимает редактор приложения:
- первая строка — заголовок «# …» (по нему называется файл); дальше ## / ### для разделов;
- формулы только $…$ (в строке) и $$…$$ (блок, на отдельных строках). Не используй \\( \\), \\[ \\] и блоки кода с LaTeX;
- внутри $…$ не бывает знака $; обычный доллар — \\$;
- таблицы — GFM (| a | b |), объединённых ячеек нет: повтори значение;
- ==выделение==, **жирный**, *курсив*, > цитата для определений, списки;
- картинки — ![подпись](https://…): сервер сам скачает их в assets/. Для локального файла или data: — сначала add_image.
- матрицы — pmatrix/vmatrix в $$-блоках; расширенная матрица — \\left(\\begin{array}{cc|c}…\\end{array}\\right).

Доска — узлы и стрелки. Узлы: text (карточка; Markdown: #, -, **жирный**, формулы $…$; с color — стикер), group (рамка с label; children — id узлов внутри), link (url), file (картинка: path из add_image). Стрелки: from → to (id узлов), label. Свои id узлов задавай сам — на них ссылаются стрелки. Координаты можно не писать: узлы без x/y расставятся схемой по стрелкам (direction LR или TB) под тем, что уже есть на доске. Цвета: 1 красный, 2 оранжевый, 3 жёлтый, 4 зелёный, 5 голубой, 6 фиолетовый.

HTML-презентация: оберни слайды в <div data-typos-slides>, каждый слайд — прямой дочерний <section>. Тогда в приложении работает режим презентации послайдово.

Перед записью нескольких конспектов покажи пользователю план (предмет → конспекты). Ответ create/update содержит warnings — если они есть, исправь и обнови конспект.
Закрепы: карточка с заголовком, rich-Markdown объяснением (таблицы, формулы, HTML-блоки) и необязательными подсказками hints: [{title, text}]. Если пользователь просит сделать закрепы из вопросов конспекта 1в1 — прочитай конспект через read_note с blocks:true и вызови create_pins один раз, передавая в каждой карточке fromBlocks: {noteId, fromBlock, toBlock} вместо перепечатки текста (сервер сам возьмёт Markdown блоков). Поле text используй только для нового или изменённого текста. Перед созданием при необходимости посмотри уже существующие карточки через list_pins.
При переносе из документов передавай source (ссылка на оригинал): повторный перенос обновит тот же конспект, а не создаст дубль.
Удалять насовсем нельзя — trash кладёт в корзину приложения (30 дней).`

const IMAGES_LINE =
  "- картинки — ![подпись](https://…): сервер сам скачает их в assets/. Для локального файла или data: — сначала add_image."

export function createMcpServer(adapter: VaultAdapter, remote = false, files = new LocalFiles([])) {
  const vault = new StudyVault(adapter, { remote, files })
  const readsFiles = !remote && files.enabled
  const instructions = remote
    ? INSTRUCTIONS.replace(
        IMAGES_LINE,
        "- картинки — передавай в add_image как data:image/…;base64, затем используй возвращённую Markdown-ссылку. Удалённый MCP не читает файлы сервера и не скачивает внешние картинки.",
      )
    : readsFiles
      ? INSTRUCTIONS.replace(
          IMAGES_LINE,
          `- картинки — ![подпись](https://…): сервер сам скачает их в assets/ (только из интернета, не из локальной сети). Для data: или файла из разрешённых папок (${files.roots.join(", ")}) — сначала add_image.`,
        )
      : INSTRUCTIONS.replace(
          IMAGES_LINE,
          "- картинки — ![подпись](https://…): сервер сам скачает их в assets/ (только из интернета, не из локальной сети). Для data: — сначала add_image. Файлы с компьютера MCP не читает: пользователь может разрешить папку флагом --files.",
        )
  const server = new McpServer({ name: "studynotes", version: "1.1.0" }, { instructions })

  const json = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] })

  const run =
    <A>(fn: (args: A) => Promise<unknown>) =>
    async (args: A) => {
      try {
        return json(await fn(args))
      } catch (e) {
        return { ...json({ error: errorText(e) }), isError: true }
      }
    }

  async function textArg(inline: string | undefined, file: string | undefined, what: string): Promise<string> {
    if (remote && file !== undefined) throw new Error("Удалённый MCP не читает файлы сервера — передай текст напрямую")
    if (inline) return inline
    if (!readsFiles) throw new Error(`Нужен ${what} — передай текст напрямую`)
    if (!file) throw new Error(`Нужен ${what} или file — путь к файлу в разрешённой папке`)
    return (await files.read(file, 10 * 1024 * 1024)).toString("utf8")
  }
  const fileArg = z
    .string()
    .optional()
    .describe(`Вместо текста: полный путь к файлу в разрешённых папках (${files.roots.join(", ")}) — для больших лекций и страниц`)

  const subject = z.string().describe("Предмет или подпапка: id, название или путь из list_subjects, например «Математика/Семинары»")
  const colors = z.enum(SUBJECT_COLOR_IDS as [SubjectColor, ...SubjectColor[]])
  const icons = z.enum(SUBJECT_ICON_IDS as [SubjectIcon, ...SubjectIcon[]])
  const read = { readOnlyHint: true, openWorldHint: false }
  const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }

  server.registerTool(
    "list_subjects",
    {
      title: "Предметы",
      description: "Предметы и подпапки с путями, id и количеством конспектов, закрепов, файлов проектов и досок.",
      annotations: read,
    },
    run(() => vault.listSubjects()),
  )

  server.registerTool(
    "get_subject",
    {
      title: "Содержимое предмета",
      description:
        "Конспекты, карточки закрепа, файлы проектов, доски и подпапки. recursive: true включает всю ветку. Для чтения используй id в read_note, read_project или read_board.",
      inputSchema: { subject, recursive: z.boolean().optional().describe("Включить содержимое всех вложенных подпапок") },
      annotations: read,
    },
    run(({ subject, recursive }: { subject: string; recursive?: boolean }) => vault.getSubject(subject, recursive)),
  )

  server.registerTool(
    "create_subject",
    {
      title: "Новый предмет",
      description: "Создаёт предмет (папку). Если такой уже есть — возвращает его.",
      inputSchema: {
        name: z.string().min(1).describe("Название: «Микроэкономика»"),
        color: colors.optional().describe("Цвет иконки предмета"),
        icon: icons.optional().describe("Иконка: sigma — математика, trending — экономика, code — программирование, book — другое…"),
      },
      annotations: write,
    },
    run((a: { name: string; color?: SubjectColor; icon?: SubjectIcon }) => vault.createSubject(a)),
  )

  server.registerTool(
    "read_note",
    {
      title: "Прочитать конспект",
      description:
        "Markdown конспекта целиком. blocks: true возвращает блоки с id (для fromBlocks в create_pins) вместо одного markdown — удобно для больших конспектов и копирования 1в1.",
      inputSchema: { id: z.string(), blocks: z.boolean().optional().describe("Вернуть блоки с id вместо общего markdown") },
      annotations: read,
    },
    run(({ id, blocks }: { id: string; blocks?: boolean }) => (blocks ? vault.readNote(id, { blocks: true }) : vault.readNote(id))),
  )

  server.registerTool(
    "read_project",
    {
      title: "Прочитать файл проекта",
      description:
        "Извлекает текст DOCX или текстовый слой PDF из «Проектов» по id, полученному через get_subject или search. Если в ответе есть next, передай его поля вместе с id для продолжения. Для сканов PDF требуется OCR.",
      inputSchema: {
        id: z.string().min(1).describe("Id файла из «Проектов»"),
        startPage: z.number().int().min(1).optional().describe("Начальная страница PDF (по умолчанию 1)"),
        pageCount: z.number().int().min(1).max(20).optional().describe("Сколько страниц PDF прочитать (по умолчанию 5)"),
        offset: z.number().int().min(0).optional().describe("Смещение в тексте DOCX или на начальной странице PDF"),
        maxChars: z.number().int().min(1).max(100_000).optional().describe("Предельное число символов текста (по умолчанию 32000)"),
      },
      annotations: read,
    },
    run(({ id, ...options }: { id: string } & ProjectReadOptions) => vault.readProject(id, options)),
  )

  server.registerTool(
    "create_note",
    {
      title: "Новый конспект",
      description: "Создаёт конспект в предмете. Если source уже есть в этом предмете, обновляет соответствующий конспект.",
      inputSchema: {
        subject,
        title: z.string().min(1).describe("Заголовок (первая строка и имя файла)"),
        markdown: z.string().optional().describe("Текст в формате из инструкций сервера; заголовок «# …» в начале можно не писать"),
        ...(readsFiles ? { file: fileArg } : {}),
        source: z.string().optional().describe("Ссылка или id оригинала — для повторного переноса без дублей"),
      },
      annotations: write,
    },
    run(async (a: { subject: string; title: string; markdown?: string; file?: string; source?: string }) =>
      vault.createNote({ ...a, markdown: await textArg(a.markdown, a.file, "markdown") }),
    ),
  )

  server.registerTool(
    "update_note",
    {
      title: "Изменить конспект",
      description:
        "replace — заменить весь текст; append — дописать в конец; replace_section — заменить содержимое раздела под заголовком section (если markdown начинается с заголовка — заменится и он). Если конспект открыт в приложении, оно подгрузит новую версию или спросит, какую оставить.",
      inputSchema: {
        id: z.string(),
        mode: z.enum(["replace", "append", "replace_section"]),
        markdown: z.string().optional(),
        ...(readsFiles ? { file: fileArg } : {}),
        section: z.string().optional().describe("Текст заголовка раздела для replace_section, без #"),
      },
      annotations: { ...write, idempotentHint: false },
    },
    run(async (a: { id: string; mode: "replace" | "append" | "replace_section"; markdown?: string; file?: string; section?: string }) =>
      vault.updateNote({ ...a, markdown: await textArg(a.markdown, a.file, "markdown") }),
    ),
  )

  server.registerTool(
    "add_image",
    {
      title: "Загрузить картинку",
      description: remote
        ? "Сохраняет картинку из data:image/…;base64 и возвращает Markdown-ссылку. URL и пути файлов недоступны."
        : `Сохраняет картинку в предмет (webp) и возвращает Markdown-ссылку ![](assets/…). Источник: https-ссылка (только интернет), data:image/…;base64${readsFiles ? ` или полный путь к файлу в разрешённых папках (${files.roots.join(", ")})` : ""}.`,
      inputSchema: { subject, source: z.string(), alt: z.string().optional().describe("Подпись") },
      annotations: { ...write, openWorldHint: !remote },
    },
    run((a: { subject: string; source: string; alt?: string }) => vault.addImage(a)),
  )

  const pinHint = z.object({ title: z.string().min(1), text: z.string().describe("Markdown подсказки") })
  const pinFields = {
    title: z.string().min(1),
    tex: z.string().optional().describe("LaTeX без $: «\\det A = ad - bc»"),
    text: z.string().optional().describe("Rich-Markdown объяснения: таблицы, формулы, HTML-блоки"),
    hints: z.array(pinHint).optional().describe("Подсказки карточки: название + Markdown"),
    kind: z.enum(["content", "formula", "link"]).optional(),
    quiz: z.boolean().optional().describe("Включать в викторину; по умолчанию да, кроме ссылок"),
    url: z.string().optional().describe("Адрес сайта для ссылки"),
    icon: z.enum(["favicon", ...SUBJECT_ICON_IDS]).optional(),
  }

  server.registerTool(
    "list_pins",
    {
      title: "Закрепы предмета",
      description: "Краткий список закрепов (id, название, вид, порядок, папка) без текста — чтобы проверить, что уже есть.",
      inputSchema: {
        subject,
        recursive: z.boolean().optional().describe("Включить вложенные подпапки"),
      },
      annotations: read,
    },
    run((a: { subject: string; recursive?: boolean }) => vault.listPins(a)),
  )

  server.registerTool(
    "create_pin",
    {
      title: "Карточка в закреп",
      description:
        "Закреп предмета: rich-Markdown текст, необязательный LaTeX, подсказки или ссылка (kind: link, url). quiz включает карточку в викторину, ссылки не участвуют.",
      inputSchema: { subject, ...pinFields },
      annotations: write,
    },
    run((a: { subject: string } & PinInput) => vault.createPin(a)),
  )

  server.registerTool(
    "create_pins",
    {
      title: "Создать закрепы пачкой",
      description:
        "Создаёт несколько закрепов в предмете за один вызов. Для копирования фрагмента конспекта 1в1 не перепечатывай текст: укажи fromBlocks: {noteId, fromBlock, toBlock} (блоки из read_note с blocks:true) — сервер сам возьмёт Markdown с таблицами и HTML. text — только для нового текста; hints — подсказки. Возвращает количество, id и warnings.",
      inputSchema: {
        subject,
        pins: z
          .array(
            z.object({
              ...pinFields,
              title: z.string().min(1),
              fromBlocks: z
                .object({ noteId: z.string().min(1), fromBlock: z.number().int().min(1), toBlock: z.number().int().min(1).optional() })
                .optional()
                .describe("Скопировать текст из блоков конспекта вместо перепечатки"),
            }),
          )
          .min(1)
          .max(100),
      },
      annotations: write,
    },
    run((a: { subject: string; pins: PinDraft[] }) => vault.createPins(a)),
  )

  server.registerTool(
    "update_pin",
    {
      title: "Изменить карточку",
      description:
        "Меняет содержимое, подсказки, ссылку, иконку или участие закрепа в викторине. Поля, которые не переданы, остаются без изменений.",
      inputSchema: {
        id: z.string(),
        title: z.string().optional(),
        tex: z.string().optional(),
        text: z.string().optional(),
        hints: z.array(pinHint).optional(),
        kind: z.enum(["content", "formula", "link"]).optional(),
        quiz: z.boolean().optional(),
        url: z.string().optional(),
        icon: z.enum(["favicon", ...SUBJECT_ICON_IDS]).optional(),
      },
      annotations: write,
    },
    run((a: { id: string } & Partial<PinInput>) => vault.updatePin(a)),
  )

  server.registerTool(
    "import_tool",
    {
      title: "Добавить тулзу",
      description:
        "Сохраняет самодостаточный HTML (калькулятор, решатель, тренажёр) в «Проекты» предмета. В приложении он работает в песочнице без доступа к данным.",
      inputSchema: {
        subject,
        name: z.string().min(1),
        html: z.string().optional().describe("Полный HTML-документ"),
        ...(readsFiles ? { file: fileArg } : {}),
        icon: z.enum(["grid", "chart", "ruler", "binary", "calculator", "function", "timer", "table"]).optional(),
      },
      annotations: write,
    },
    run(
      async (a: {
        subject: string
        name: string
        html?: string
        file?: string
        icon?: "grid" | "chart" | "ruler" | "binary" | "calculator" | "function" | "timer" | "table"
      }) => vault.importTool({ ...a, html: await textArg(a.html, a.file, "html") }),
    ),
  )

  if (readsFiles)
    server.registerTool(
      "add_project_file",
      {
        title: "Добавить файл в проекты",
        description:
          "Копирует файл из разрешённых папок компьютера (PDF, PPTX, DOCX, картинка, HTML…) в «Проекты» предмета как есть. Файл можно открыть в приложении.",
        inputSchema: {
          subject,
          file: z.string().describe(`Полный путь к файлу в разрешённых папках (${files.roots.join(", ")})`),
          name: z.string().optional().describe("Название в приложении; по умолчанию — имя файла"),
        },
        annotations: write,
      },
      run(async (a: { subject: string; file: string; name?: string }) =>
        vault.addProjectFile({ subject: a.subject, fileName: a.file, data: await files.read(a.file, 100 * 1024 * 1024), title: a.name }),
      ),
    )

  const boardNode = z.object({
    id: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe("Свой id: на него ссылаются стрелки и children. Если узел с таким id уже есть, меняются только переданные поля"),
    type: z
      .enum(["text", "group", "link", "file"])
      .optional()
      .describe("text — карточка (по умолчанию), group — рамка, link — ссылка, file — картинка"),
    text: z.string().optional().describe("Для text: Markdown (#, -, **жирный**, формулы $…$ и $$…$$)"),
    label: z.string().optional().describe("Для group: подпись рамки"),
    children: z.array(z.string()).optional().describe("Для group без координат: id узлов, вокруг которых встанет рамка"),
    url: z.string().optional().describe("Для link: https://…"),
    file: z.string().optional().describe("Для file: path картинки из ответа add_image"),
    color: z.string().optional().describe('1…6 (красный, оранжевый, жёлтый, зелёный, голубой, фиолетовый) или #rrggbb; "" — убрать'),
    x: z.number().optional(),
    y: z.number().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
  })
  const boardEdge = z.object({
    id: z.string().min(1).max(64).optional().describe("Если стрелка с таким id уже есть, меняются только переданные поля"),
    from: z.string().optional().describe("id узла, откуда стрелка (для новой — обязательно)"),
    to: z.string().optional().describe("id узла, куда стрелка (для новой — обязательно)"),
    label: z.string().optional(),
    color: z.string().optional(),
    arrow: z.enum(["end", "both", "none"]).optional().describe("Наконечники: end — у to (по умолчанию), both, none"),
  })
  const boardShape = {
    nodes: z.array(boardNode).max(500).optional(),
    edges: z.array(boardEdge).max(1000).optional(),
    direction: z
      .enum(["LR", "TB"])
      .optional()
      .describe("Как расставлять узлы без координат: LR — слева направо (по умолчанию), TB — сверху вниз"),
  }

  server.registerTool(
    "read_board",
    { title: "Прочитать доску", description: "Узлы (с координатами) и стрелки доски.", inputSchema: { id: z.string() }, annotations: read },
    run(({ id }: { id: string }) => vault.readBoard(id)),
  )

  server.registerTool(
    "create_board",
    {
      title: "Новая доска",
      description:
        "Создаёт доску в предмете: майнд-карта, схема темы, сравнение в рамках. Узлы без x/y расставятся схемой по стрелкам. Ответ — id доски и id узлов по порядку.",
      inputSchema: { subject, name: z.string().min(1).describe("Название (имя файла)"), ...boardShape },
      annotations: write,
    },
    run((a: { subject: string; name: string } & BoardEdit) => vault.createBoard(a)),
  )

  server.registerTool(
    "update_board",
    {
      title: "Изменить доску",
      description:
        "Добавляет и правит узлы и стрелки (по id), удаляет по id (remove — узлы вместе с их стрелками), переименовывает. Новые узлы без x/y встанут под тем, что уже есть. Если доска открыта в приложении, оно объединит эти правки с локальными.",
      inputSchema: {
        id: z.string(),
        name: z.string().optional().describe("Новое название"),
        ...boardShape,
        remove: z.array(z.string()).optional().describe("id узлов и стрелок для удаления"),
      },
      annotations: { ...write, idempotentHint: false },
    },
    run((a: { id: string; name?: string } & BoardEdit) => vault.updateBoard(a)),
  )

  server.registerTool(
    "search",
    {
      title: "Поиск",
      description: "Ищет по конспектам, закрепу, доскам и названиям файлов проектов. Поиск по предмету включает подпапки.",
      inputSchema: { query: z.string().min(1), subject: subject.optional(), limit: z.number().int().min(1).max(100).optional() },
      annotations: read,
    },
    run((a: { query: string; subject?: string; limit?: number }) => vault.search(a)),
  )

  server.registerTool(
    "trash",
    {
      title: "В корзину",
      description: "Переносит конспект, карточку, тулзу или доску в корзину приложения. Восстановить можно там же в течение 30 дней.",
      inputSchema: { kind: z.enum(["note", "pin", "tool", "board"]), id: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    run((a: { kind: "note" | "pin" | "tool" | "board"; id: string }) => vault.trash(a)),
  )

  return server
}
