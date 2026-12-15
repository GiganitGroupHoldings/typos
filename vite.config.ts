import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { VitePWA } from "vite-plugin-pwa"

const local = (dir: string) => `${path.resolve(import.meta.dirname, dir)}/**`

const tauri = !!process.env.TAURI_ENV_PLATFORM

const retirePreviewWorker: Plugin = {
  name: "typos:retire-preview-worker",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url?.split("?", 1)[0] !== "/sw.js") return next()
      // Если dev запущен на порту preview, старый PWA иначе продолжает отдавать закэшированную сборку.
      res.setHeader("Content-Type", "application/javascript; charset=utf-8")
      res.setHeader("Cache-Control", "no-store")
      res.end(`self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim().then(() => self.registration.unregister()));
});`)
    })
  },
}

export default defineConfig({
  clearScreen: !tauri,
  plugins: [
    react(),
    tailwindcss(),
    retirePreviewWorker,

    VitePWA({
      registerType: "prompt",
      includeAssets: ["favicon.svg", "icons/apple-touch-icon.png"],
      manifest: {
        id: "/",
        name: "TYPOS — учебные конспекты",
        short_name: "TYPOS",
        description: "Конспекты, закреп формул и проекты по предметам. Работает без интернета и хранит данные в файлах на диске.",
        lang: "ru",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#f3f2ed",
        theme_color: "#f3f2ed",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        shortcuts: [{ name: "Поиск", short_name: "Поиск", url: "/?search=1" }],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],

        globIgnores: ["viewers/**"],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith("/viewers/"),
            handler: "StaleWhileRevalidate",
            options: { cacheName: "typos-viewers", expiration: { maxEntries: 4 } },
          },
        ],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: "/index.html",
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: {
    strictPort: tauri,

    watch: { ignored: [local("server"), local("mcp"), local("vault"), local("src-tauri"), "**/.typos-server/**"] },
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
})
