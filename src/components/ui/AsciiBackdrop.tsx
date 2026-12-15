import { BackdropCanvas } from "@/features/ascii/BackdropCanvas"
import { backdropPosition } from "@/features/ascii/backdropLayout"
import { useBackdropMedia } from "@/features/ascii/backdropMedia"
import { useAsciiBackdrop, type AsciiBackground } from "@/features/ascii/backdropStore"
import { DEFAULT_CONTRAST } from "@/features/ascii/photo"

function BackdropItem({ item }: { item: AsciiBackground }) {
  const resource = useBackdropMedia(item.source)
  return (
    <div className="absolute overflow-hidden" style={backdropPosition(item.rect)}>
      <BackdropCanvas
        media={resource?.media ?? null}
        rect={null}
        local
        cover={item.fullscreen}
        detail={item.detail}
        contrast={item.contrastEnabled ? item.contrast : DEFAULT_CONTRAST}
        removeBackground={item.removeBackground}
      />
    </div>
  )
}

export default function AsciiBackdrop() {
  const items = useAsciiBackdrop((s) => s.items)
  const fullscreen = items.findLast((item) => item.fullscreen)
  return (
    <div className="absolute inset-0">
      {fullscreen && <BackdropItem key={fullscreen.id} item={fullscreen} />}
      {items
        .filter((item) => !item.fullscreen)
        .map((item) => (
          <BackdropItem key={item.id} item={item} />
        ))}
    </div>
  )
}
