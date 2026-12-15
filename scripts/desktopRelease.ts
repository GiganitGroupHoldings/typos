import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"

export function releaseVersion(tag: string, appVersion: string): string {
  if (!/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(tag) || tag !== `v${appVersion}`) {
    throw new Error("Тег стабильного выпуска должен иметь вид vX.Y.Z и совпадать с версией в package.json.")
  }
  return appVersion
}

function githubRepository(repo: string): string {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Укажи репозиторий GitHub в формате владелец/репозиторий.")
  return `https://github.com/${repo}`
}

function minisignPublicKey(encoded: string): string {
  const key = Buffer.from(encoded, "base64").toString("utf8").trim().split(/\r?\n/)[1]
  if (!key || !/^RW[A-Za-z0-9+/]{54}$/.test(key)) throw new Error("Укажи содержимое публичного ключа Tauri в TAURI_UPDATER_PUBLIC_KEY.")
  return key
}

export function updaterConfig(repo: string, publicKey: string) {
  const pubkey = publicKey.trim()
  minisignPublicKey(pubkey)
  return {
    bundle: { createUpdaterArtifacts: true },
    plugins: {
      updater: {
        pubkey,
        endpoints: [`${githubRepository(repo)}/releases/latest/download/latest.json`],
        requireSignedVersion: true,
        windows: { installMode: "passive" },
      },
    },
  }
}

function findAsset(files: string[], suffix: string): string {
  const matches = files.filter((file) => file.endsWith(suffix))
  if (matches.length !== 1) throw new Error(`Для выпуска нужен ровно один файл с окончанием ${suffix}.`)
  return matches[0]
}

function signedEntry(asset: string, signature: string, repo: string, version: string) {
  const trustedComment = Buffer.from(signature, "base64").toString("utf8").split(/\r?\n/)[2]
  if (!trustedComment?.startsWith("trusted comment: ") || !trustedComment.slice(17).split("\t").includes(`version:${version}`)) {
    throw new Error(`Подпись ${asset} должна содержать версию ${version}.`)
  }
  const name = basename(asset)
  if (!/^[A-Za-z0-9._-]+$/.test(name)) throw new Error(`GitHub может изменить имя артефакта ${name} при загрузке.`)
  return { url: `${githubRepository(repo)}/releases/download/v${version}/${name}`, signature }
}

export function collectRelease(artifacts: string, repo: string, version: string, macosUpdates: boolean) {
  const files = readdirSync(artifacts, { recursive: true, encoding: "utf8" })
    .map((file) => join(artifacts, file))
    .filter((file) => statSync(file).isFile())
  const dmg = findAsset(files, ".dmg")
  const signedPackage = (suffix: string) => {
    const file = findAsset(files, suffix)
    return { file, entry: signedEntry(file, readFileSync(`${file}.sig`, "utf8").trim(), repo, version) }
  }
  const nsis = signedPackage("-setup.exe")
  const msi = signedPackage(".msi")
  const macos = macosUpdates ? signedPackage(".app.tar.gz") : undefined
  return {
    dmg,
    packages: macos ? [nsis, msi, macos] : [nsis, msi],
    manifest: {
      version,
      platforms: {
        "windows-x86_64-nsis": nsis.entry,
        "windows-x86_64-msi": msi.entry,
        ...(macos && { "darwin-aarch64": macos.entry, "darwin-x86_64": macos.entry }),
      },
    },
  }
}

function stageRelease(artifacts: string, output: string, repo: string, version: string, publicKey: string, macosUpdates: boolean) {
  const { dmg, packages, manifest } = collectRelease(artifacts, repo, version, macosUpdates)
  const key = minisignPublicKey(publicKey)
  const temp = mkdtempSync(join(tmpdir(), "typos-updater-"))
  try {
    for (const {
      file,
      entry: { signature },
    } of packages) {
      const decoded = join(temp, "package.minisig")
      writeFileSync(decoded, Buffer.from(signature, "base64"))
      execFileSync("minisign", ["-Vq", "-m", file, "-P", key, "-x", decoded], { stdio: "inherit" })
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
  mkdirSync(output)
  for (const file of [dmg, ...packages.flatMap(({ file }) => [file, `${file}.sig`])]) {
    copyFileSync(file, join(output, basename(file)))
  }
  writeFileSync(join(output, "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`)
}

if (import.meta.main) {
  const [mode, first, second, macosUpdates] = process.argv.slice(2)
  const { GITHUB_REF_NAME = "", GITHUB_REPOSITORY = "", TAURI_UPDATER_PUBLIC_KEY = "" } = process.env
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }
  const validatedVersion = releaseVersion(GITHUB_REF_NAME, version)
  if (mode === "config" && first) {
    writeFileSync(first, JSON.stringify(updaterConfig(GITHUB_REPOSITORY, TAURI_UPDATER_PUBLIC_KEY)))
  } else if (mode === "stage" && first && second && (macosUpdates === "true" || macosUpdates === "false")) {
    stageRelease(first, second, GITHUB_REPOSITORY, validatedVersion, TAURI_UPDATER_PUBLIC_KEY, macosUpdates === "true")
  } else {
    throw new Error("Укажи config <файл> или stage <папка артефактов> <папка выпуска> <обновления macOS: true/false>.")
  }
}
