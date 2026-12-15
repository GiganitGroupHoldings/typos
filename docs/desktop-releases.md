# Desktop releases

## Preview builds

Open [Desktop installers](https://github.com/DrNonsense44/typos/actions/workflows/windows.yml)
in GitHub Actions, select **Run workflow**, and choose `windows`, `macos`, or
`both`. Download the installers from the run's **Artifacts**. Previews have
automatic updates disabled. They can use an ad hoc signature, which macOS may
block at first launch.

## Signed releases

Use a public GitHub repository. Generate a dedicated Tauri signing key with
`npm run tauri -- signer generate -w ~/.tauri/typos.key`. Set the repository
variable `TAURI_UPDATER_PUBLIC_KEY` to the contents of the `.pub` file. Put the
private key and its password in the GitHub Actions secrets
`TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Back up the
key and password offline. Installed copies use the same public key to verify
each update.

Tagged releases always include Windows automatic updates. If any Apple signing
secret is missing, the Mac DMG uses an ad hoc signature and users update it
manually. macOS may block that build at first launch. To enable automatic
updates on Mac, configure all five signing and notarization secrets.

- `APPLE_CERTIFICATE` contains the base64-encoded Developer ID Application
  certificate and private key in a `.p12`.
- `APPLE_CERTIFICATE_PASSWORD` unlocks the `.p12`.
- `APPLE_ID`, `APPLE_PASSWORD` (app-specific password), and `APPLE_TEAM_ID` let
  the build submit the app for notarization. [Tauri's macOS signing guide](https://v2.tauri.app/distribute/sign/macos/)

Push a `vX.Y.Z` tag matching the version in `package.json`. The workflow builds
both platforms and publishes the installers and signed update packages in one
release.

## Staging checklist

Before the first updater-enabled production release, use a separate public
staging repository and updater key to publish two successive tagged builds.
Install the first build with NSIS and MSI on separate Windows x64 test systems.
For builds configured for Mac automatic updates, also install from the DMG on
Apple Silicon and Intel Macs. For manual Mac builds, check that the DMG is
attached to the release and that `latest.json` lists only Windows.

After publishing the second build, open each installation and check that it
updates before the editor opens, relaunches on the new version, keeps existing
notes and settings accessible, and skips installation on the next launch. Verify
that the app opens offline, rejects a tampered package, and focuses the existing
window when launched again during an editing session.
