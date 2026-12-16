import { invoke, isTauri } from "@tauri-apps/api/core"

/** Открывает внешнюю ссылку: в desktop — системным браузером, в браузере — новой вкладкой. */
export async function openExternalLink(raw: string): Promise<boolean> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (!["http:", "https:", "mailto:", "tel:"].includes(url.protocol)) return false
  if (isTauri() && (url.protocol === "http:" || url.protocol === "https:")) {
    await invoke("open_web_link", { url: url.href })
    return true
  }
  window.open(url.href, "_blank", "noopener,noreferrer")
  return true
}

let installed = false

/** В desktop перехватывает внешние ссылки до обработчика редактора: window.open там не уводит в браузер. */
export function installDesktopExternalLinks(): void {
  if (installed || !isTauri()) return
  installed = true
  document.addEventListener(
    "click",
    (event) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return
      const link = event.target.closest<HTMLAnchorElement>("a[href]")
      if (!link) return
      // Относительные ссылки тоже имеют HTTP(S)-адрес, но должны оставаться в маршрутизаторе приложения.
      if (link.origin === window.location.origin || !/^(https?:|mailto:|tel:)/i.test(link.href)) return
      event.preventDefault()
      event.stopPropagation()
      void openExternalLink(link.href).catch((e: unknown) => console.warn("Не удалось открыть ссылку", e))
    },
    true,
  )
}
