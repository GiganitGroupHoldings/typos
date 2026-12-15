// @vitest-environment node
import { once } from "node:events"
import { mkdtemp, rm } from "node:fs/promises"
import { createServer, request, type Server } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { exportJWK, generateKeyPair, SignJWT } from "jose"
import sharp from "sharp"
import { afterEach, beforeEach, expect, it } from "vitest"
import { DavAdapter } from "@/storage/davAdapter"
import { projectDocx, projectPdf } from "@/test/projectDocuments"
import { PROJECTS_DIR, SUBFOLDERS_DIR } from "@/vault/format"
import { createHttpMcpServer, createTokenVerifier, httpConfig, type HttpConfig } from "../mcp/http"
import { deviceKey, startServer } from "./typos-server.mjs"

const keys = await generateKeyPair("ES256")
const jwk = { ...(await exportJWK(keys.publicKey)), kid: "test", alg: "ES256", use: "sig" }
let dir: string
let storage: Awaited<ReturnType<typeof startServer>>
let http: Server
let jwks: Server
let config: HttpConfig
let adapter: DavAdapter
let client: Client | undefined
let jwksRequests: number

async function listen(server: Server) {
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("Нет порта тестового сервера")
  return `http://127.0.0.1:${address.port}`
}

const close = (server: Server) =>
  new Promise<void>((resolve, reject) => {
    server.close((e) => (e ? reject(e) : resolve()))
    server.closeAllConnections()
  })

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "typos-http-"))
  storage = await startServer({ dir, port: 0, host: "127.0.0.1" })
  adapter = new DavAdapter({
    url: `http://127.0.0.1:${storage.port}`,
    token: (await deviceKey(dir, "mcp")).token,
    name: "Тест",
    vaultId: storage.state.vaultId,
  })
  jwksRequests = 0
  jwks = createServer((_req, res) => {
    jwksRequests++
    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ keys: [jwk] }))
  })
  const jwksUrl = new URL(await listen(jwks))
  config = { resource: new URL("http://127.0.0.1/mcp"), issuer: "https://auth.example.com/", jwksUrl, subject: "owner" }
  http = createHttpMcpServer(adapter, config, createTokenVerifier(config))
  config.resource = new URL(`${await listen(http)}/mcp`)
})

afterEach(async () => {
  await client?.close()
  client = undefined
  await close(http)
  await close(jwks)
  await storage.close()
  await rm(dir, { recursive: true, force: true })
})

function token(claims: Record<string, unknown> = {}) {
  return new SignJWT({ scope: "typos", ...claims })
    .setProtectedHeader({ alg: "ES256", kid: "test" })
    .setIssuer(config.issuer)
    .setAudience(config.resource.href)
    .setSubject("owner")
    .setIssuedAt()
    .setExpirationTime("5m")
}

async function connect() {
  client = new Client({ name: "http-test", version: "1.0.0" })
  await client.connect(
    new StreamableHTTPClientTransport(config.resource, {
      requestInit: { headers: { Authorization: `Bearer ${await token().sign(keys.privateKey)}` } },
    }),
  )
  return client
}

function data(result: Awaited<ReturnType<Client["callTool"]>>) {
  return JSON.parse((result.content as { text: string }[])[0].text)
}

it("публикует OAuth-метаданные и healthcheck, но не пускает к инструментам без авторизации", async () => {
  expect((await fetch(new URL("/healthz", config.resource))).status).toBe(200)
  const metadata = await fetch(new URL("/.well-known/oauth-protected-resource/mcp", config.resource))
  expect(await metadata.json()).toMatchObject({ resource: config.resource.href, authorization_servers: [config.issuer] })
  const denied = await fetch(config.resource, { method: "POST" })
  expect(denied.status).toBe(401)
  expect(denied.headers.get("www-authenticate")).toContain("resource_metadata=")
})

it("проверяет подпись, срок, issuer, audience, владельца и scope каждого запроса", async () => {
  const other = await generateKeyPair("ES256")
  const invalid = [
    await token().sign(other.privateKey),
    await token().setExpirationTime("0s").sign(keys.privateKey),
    await token().setIssuer("https://other.example.com/").sign(keys.privateKey),
    await token().setAudience("https://other.example.com/mcp").sign(keys.privateKey),
    await token().setSubject("stranger").sign(keys.privateKey),
    await token({ scope: "other" }).sign(keys.privateKey),
  ]
  for (const value of invalid) {
    const response = await fetch(config.resource, { method: "POST", headers: { Authorization: `Bearer ${value}` } })
    expect(response.status).toBe(401)
  }
  await connect()
  expect((await client!.listTools()).tools).toHaveLength(16)
})

it("создаёт, читает, меняет и удаляет конспект через HTTP и настоящий сервер хранения", async () => {
  const c = await connect()
  await c.callTool({ name: "create_subject", arguments: { name: "Тест" } })
  const created = data(await c.callTool({ name: "create_note", arguments: { subject: "Тест", title: "HTTP", markdown: "Первая версия" } }))
  expect(created.action).toBe("created")
  expect(await adapter.readText(created.path)).toContain("Первая версия")
  await c.callTool({ name: "update_note", arguments: { id: created.id, mode: "append", markdown: "Вторая строка" } })
  expect(data(await c.callTool({ name: "read_note", arguments: { id: created.id } })).markdown).toContain("Вторая строка")
  expect(data(await c.callTool({ name: "search", arguments: { query: "Вторая" } }))).toHaveLength(1)
  await c.callTool({ name: "trash", arguments: { kind: "note", id: created.id } })
  expect(data(await c.callTool({ name: "search", arguments: { query: "Вторая" } }))).toHaveLength(0)
})

it("находит DOCX и PDF в ветке подпапок и читает их через HTTP MCP по id", async () => {
  const c = await connect()
  const nested = `Менеджмент/${SUBFOLDERS_DIR}/Материалы/${SUBFOLDERS_DIR}/Семинар/${PROJECTS_DIR}`
  await adapter.writeBlob(`${nested}/Семинар.docx`, new Blob([new Uint8Array(await projectDocx())]))
  await adapter.writeBlob(`${nested}/Презентация.pdf`, new Blob([new Uint8Array(projectPdf())]))
  await adapter.writeBlob(`Другой/${SUBFOLDERS_DIR}/Семинар/${PROJECTS_DIR}/Семинар.docx`, new Blob([new Uint8Array(await projectDocx())]))

  const folders = data(await c.callTool({ name: "list_subjects", arguments: {} }))
  expect(folders).toEqual(expect.arrayContaining([expect.objectContaining({ folderPath: "Менеджмент/Материалы/Семинар", tools: 2 })]))
  const direct = data(await c.callTool({ name: "get_subject", arguments: { subject: "Менеджмент" } }))
  expect(direct.tools).toHaveLength(0)
  const branch = data(await c.callTool({ name: "get_subject", arguments: { subject: "Менеджмент", recursive: true } }))
  expect(branch.tools).toHaveLength(2)
  const folder = data(await c.callTool({ name: "get_subject", arguments: { subject: "менеджмент / материалы / семинар" } }))
  expect(folder.tools).toEqual(branch.tools)
  expect((await c.callTool({ name: "get_subject", arguments: { subject: "Семинар" } })).isError).toBe(true)
  const [hit] = data(await c.callTool({ name: "search", arguments: { query: "семинар.docx", subject: "Менеджмент" } }))
  expect(hit).toMatchObject({ kind: "project", folderPath: "Менеджмент/Материалы/Семинар" })
  expect(data(await c.callTool({ name: "read_project", arguments: { id: hit.id } }))).toMatchObject({
    kind: "docx",
    text: "Конспект & документы\nТема\tПример",
  })
  const docxPart = data(await c.callTool({ name: "read_project", arguments: { id: hit.id, maxChars: 8 } }))
  expect(docxPart).toMatchObject({ text: "Конспект", next: { offset: 8 } })
  expect(data(await c.callTool({ name: "read_project", arguments: { id: hit.id, ...docxPart.next } }))).toMatchObject({
    text: " & документы\nТема\tПример",
  })

  const pdf = branch.tools.find((tool: { kind: string }) => tool.kind === "pdf")
  const first = data(await c.callTool({ name: "read_project", arguments: { id: pdf.id, pageCount: 1 } }))
  expect(first).toMatchObject({ kind: "pdf", pageCount: 2, pages: [{ page: 1, text: "Project first page" }], next: { startPage: 2 } })
  expect(data(await c.callTool({ name: "read_project", arguments: { id: pdf.id, ...first.next } }))).toMatchObject({
    pages: [{ page: 2, text: "Project second page" }],
  })
  const pdfPart = data(await c.callTool({ name: "read_project", arguments: { id: pdf.id, startPage: 2, maxChars: 7 } }))
  expect(pdfPart).toMatchObject({ pages: [{ page: 2, text: "Project" }], next: { startPage: 2, offset: 7 } })
  expect((await c.callTool({ name: "read_project", arguments: { id: "../private.pdf" } })).isError).toBe(true)
}, 20_000)

it("публикует доски, создаёт и правит их через HTTP и сервер хранения", async () => {
  const c = await connect()
  expect((await c.listTools()).tools.map((tool) => tool.name)).toEqual(
    expect.arrayContaining(["create_board", "read_board", "update_board"]),
  )
  await c.callTool({ name: "create_subject", arguments: { name: "Схемы" } })
  const board = data(
    await c.callTool({ name: "create_board", arguments: { subject: "Схемы", name: "Тема", nodes: [{ id: "a", text: "До" }] } }),
  )
  expect(data(await c.callTool({ name: "read_board", arguments: { id: board.id } }))).toMatchObject({ nodes: [{ id: "a", text: "До" }] })
  expect(
    (
      await c.callTool({
        name: "update_board",
        arguments: {
          id: board.id,
          nodes: [
            { id: "a", text: "После" },
            { id: "b", text: "Пример" },
          ],
          edges: [{ from: "a", to: "b" }],
        },
      })
    ).isError,
  ).not.toBe(true)
  expect(data(await c.callTool({ name: "read_board", arguments: { id: board.id } }))).toMatchObject({
    nodes: [{ id: "a", text: "После" }, { id: "b" }],
    edges: [{ from: "a", to: "b" }],
  })
  expect(await adapter.readText(board.path)).toContain("После")
})

it("не раскрывает файловые инструменты и не читает файлы или сетевые адреса для картинок", async () => {
  const c = await connect()
  const { tools } = await c.listTools()
  expect(tools.some((t) => t.name === "add_project_file")).toBe(false)
  for (const name of ["create_note", "update_note", "import_tool"]) {
    expect(tools.find((t) => t.name === name)?.inputSchema.properties).not.toHaveProperty("file")
  }
  await c.callTool({ name: "create_subject", arguments: { name: "Тест" } })
  expect((await c.callTool({ name: "create_note", arguments: { subject: "Тест", title: "Файл", file: "/etc/passwd" } })).isError).toBe(true)
  const externalImage = new URL("/secret", config.jwksUrl).href
  const requestsBeforeImages = jwksRequests
  for (const source of ["/etc/passwd", externalImage]) {
    expect((await c.callTool({ name: "add_image", arguments: { subject: "Тест", source } })).isError).toBe(true)
  }
  const note = data(
    await c.callTool({ name: "create_note", arguments: { subject: "Тест", title: "Картинка", markdown: `![x](${externalImage})` } }),
  )
  expect(note.warnings).toHaveLength(1)
  expect(jwksRequests).toBe(requestsBeforeImages)
  const png = await sharp({ create: { width: 1, height: 1, channels: 3, background: "white" } })
    .png()
    .toBuffer()
  const image = data(
    await c.callTool({ name: "add_image", arguments: { subject: "Тест", source: `data:image/png;base64,${png.toString("base64")}` } }),
  )
  expect(image.path).toMatch(/\.webp$/)
  expect((await adapter.readBlob(image.path))?.size).toBeGreaterThan(0)
})

it("отклоняет чужие Host и Origin и ограничивает размер тела запроса", async () => {
  const headers = { Authorization: `Bearer ${await token().sign(keys.privateKey)}` }
  expect((await fetch(config.resource, { method: "POST", headers: { ...headers, Origin: "https://evil.example.com" } })).status).toBe(403)

  const hostStatus = await new Promise<number | undefined>((resolve, reject) => {
    const req = request(config.resource, { method: "POST", headers: { ...headers, Host: "evil.example.com" } }, (res) => {
      res.resume()
      resolve(res.statusCode)
    })
    req.on("error", reject)
    req.end()
  })
  expect(hostStatus).toBe(403)
  const response = await fetch(config.resource, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ padding: "a".repeat(4 * 1024 * 1024) }),
  })
  expect(response.status).toBe(413)
})

it("не запускается с неполной авторизацией или небезопасными публичными адресами", () => {
  expect(() => httpConfig({})).toThrow("MCP_PUBLIC_URL")
  const env = {
    MCP_PUBLIC_URL: "https://mcp.example.com/mcp",
    MCP_AUTH_ISSUER: "https://auth.example.com/",
    MCP_AUTH_JWKS_URL: "https://auth.example.com/jwks",
    MCP_AUTH_SUBJECT: "owner",
  }
  expect(httpConfig(env).subject).toBe("owner")
  expect(() => httpConfig({ ...env, MCP_PUBLIC_URL: "http://mcp.example.com/mcp" })).toThrow("HTTPS")
  expect(() => httpConfig({ ...env, MCP_AUTH_JWKS_URL: "https://user:password@auth.example.com/jwks" })).toThrow("HTTPS")
})
