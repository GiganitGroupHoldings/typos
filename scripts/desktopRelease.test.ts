// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, it } from "vitest"
import { collectRelease, releaseVersion, updaterConfig } from "./desktopRelease.ts"

const repo = "example/typos"
const version = "1.2.3"
const encode = (text: string) => Buffer.from(text).toString("base64")

it("разрешает только тег стабильного выпуска с версией приложения", () => {
  expect(releaseVersion("v1.2.3", version)).toBe(version)
  expect(() => releaseVersion("v1.2.4", version)).toThrow()
  expect(() => releaseVersion("v1.2.3-beta.1", "1.2.3-beta.1")).toThrow()
})

it("встраивает публичный ключ и адрес выпуска того же репозитория", () => {
  const key = encode("untrusted comment: minisign public key\nRWTX5qZvdPSepDGWg2bz8n6ArQnBMwgQK1geVosorcbLzcunD+KJ+cYe")
  expect(updaterConfig(repo, key)).toEqual({
    bundle: { createUpdaterArtifacts: true },
    plugins: {
      updater: {
        pubkey: key,
        endpoints: ["https://github.com/example/typos/releases/latest/download/latest.json"],
        requireSignedVersion: true,
        windows: { installMode: "passive" },
      },
    },
  })
  expect(() => updaterConfig(repo, "")).toThrow()
})

function withArtifacts(names: string[], check: (dir: string, artifact: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "typos-release-test-"))
  try {
    const artifact = join(dir, "artifacts")
    mkdirSync(artifact)
    for (const name of names) {
      writeFileSync(join(artifact, name), "")
      if (name.endsWith(".dmg")) continue
      writeFileSync(join(artifact, `${name}.sig`), encode(`comment\nsignature\ntrusted comment: file:${name}\tversion:${version}\nglobal`))
    }
    check(dir, artifact)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const installers = ["TYPOS_x64-setup.exe", "TYPOS_x64.msi", "TYPOS_universal.dmg"]

it("назначает отдельные установщики Windows и один пакет обеим архитектурам Mac", () => {
  withArtifacts([...installers, "TYPOS.app.tar.gz"], (dir, artifact) => {
    const { manifest } = collectRelease(dir, repo, version, true)
    const prefix = "https://github.com/example/typos/releases/download/v1.2.3/"
    const platforms = manifest.platforms
    expect(platforms["windows-x86_64-nsis"].url).toBe(`${prefix}TYPOS_x64-setup.exe`)
    expect(platforms["windows-x86_64-msi"].url).toBe(`${prefix}TYPOS_x64.msi`)
    expect(platforms["darwin-x86_64"]?.url).toBe(`${prefix}TYPOS.app.tar.gz`)
    expect(platforms["darwin-aarch64"]).toEqual(platforms["darwin-x86_64"])
    expect(() => collectRelease(dir, repo, "1.2.4", true)).toThrow("должна содержать версию")
    rmSync(join(artifact, "TYPOS.app.tar.gz.sig"))
    expect(() => collectRelease(dir, repo, version, true)).toThrow()
  })
})

it("выпускает обновления Windows вместе с ручным установщиком Mac", () => {
  withArtifacts(installers, (dir, artifact) => {
    const { dmg, manifest, packages } = collectRelease(dir, repo, version, false)
    expect(dmg).toBe(join(artifact, "TYPOS_universal.dmg"))
    expect(packages).toHaveLength(2)
    expect(Object.keys(manifest.platforms)).toEqual(["windows-x86_64-nsis", "windows-x86_64-msi"])

    expect(() => collectRelease(dir, repo, version, true)).toThrow(".app.tar.gz")
    rmSync(join(artifact, "TYPOS_x64.msi.sig"))
    expect(() => collectRelease(dir, repo, version, false)).toThrow()
  })
})
