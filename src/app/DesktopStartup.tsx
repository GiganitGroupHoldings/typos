import { Channel, invoke } from "@tauri-apps/api/core"
import { useEffect, useState, type ReactNode } from "react"
import { toast } from "sonner"
import { translate } from "./i18n"

type UpdateProgress = { phase: "downloading"; version: string; percent: number | null } | { phase: "installing"; version: string }
type StartupStatus = "checking" | "ready" | "failed" | UpdateProgress

export function DesktopStartup({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<StartupStatus>("checking")

  useEffect(() => {
    let active = true
    let updateFound = false
    const progress = new Channel<UpdateProgress>((event) => {
      updateFound = true
      if (active) setStatus(event)
    })
    void invoke("desktop_update", { progress }).then(
      () => {
        if (active) setStatus("ready")
      },
      () => {
        if (active) setStatus(updateFound ? "failed" : "ready")
      },
    )
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (status === "failed") toast.error(translate("Не удалось обновить TYPOS. Попробуем при следующем запуске."))
  }, [status])

  if (status === "ready" || status === "failed") return children

  const label =
    status === "checking"
      ? translate("Проверяем обновления")
      : status.phase === "downloading"
        ? translate("Скачиваем TYPOS {0}", status.version)
        : translate("Устанавливаем TYPOS {0}", status.version)
  const percent = typeof status === "object" && status.phase === "downloading" ? status.percent : null

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-sidebar p-6">
      <p role="status">{label}</p>
      <progress aria-label={label} max={100} value={percent ?? undefined} className="w-full max-w-56 accent-primary" />
    </main>
  )
}
