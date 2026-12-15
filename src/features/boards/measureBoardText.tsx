import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { BoardText } from "./BoardText"
import type { BoardNode } from "./model"

/** Измеряем карточки тем же компонентом и с теми же отступами, что на доске. */
export async function measureBoardText(nodes: BoardNode[]): Promise<void> {
  const cards = nodes.filter((node) => node.type === "text")
  if (!cards.length || typeof document === "undefined") return
  const container = document.createElement("div")
  container.className = "pointer-events-none invisible fixed top-0 left-0 font-sans"
  container.setAttribute("aria-hidden", "true")
  document.body.append(container)
  const root = createRoot(container)
  try {
    flushSync(() =>
      root.render(
        cards.map((node) => (
          <div key={node.id} className="border border-transparent" style={{ width: node.width }}>
            <div className={`px-3.5 py-3 text-[15px] leading-[1.45] break-words${node.note ? " pb-10" : ""}`}>
              <BoardText text={node.text ?? ""} />
            </div>
          </div>
        )),
      ),
    )
    if (document.fonts) {
      // Чтение размеров запускает загрузку шрифтов, которые нужны этому тексту.
      container.getBoundingClientRect()
      await document.fonts.ready
    }
    for (const [index, card] of cards.entries()) {
      const height = container.children[index]?.getBoundingClientRect().height
      if (height) card.height = Math.max(64, Math.ceil(height) + 4)
    }
  } finally {
    root.unmount()
    container.remove()
  }
}
