# Attraccess Companion

Desktop companion app for Attraccess. Runs on Windows, macOS, and Linux.

Built with [Electron](https://www.electronjs.org/).

## Dev setup

```bash
# Install dependencies (from repo root)
pnpm install

# Typecheck
pnpm nx run companion:typecheck

# Lint
pnpm nx run companion:lint

# Build (produces packaged binary in apps/companion/dist/)
pnpm nx run companion:build

# macOS ZIPs (x64 + arm64) on Linux, ad-hoc signed by tools/after-pack-macos-sign.cjs; needs rcodesign
nix shell nixpkgs#rcodesign -c pnpm nx run companion:build-macos
bash apps/companion/tools/verify-macos-zips.sh apps/companion/dist   # the checks CI runs before upload
```

## Updates and their signature

The server offers an update with `version`, `downloadUrl`, `sha256` and `signedRelease`. The
app installs it only when `signedRelease` verifies against a public key in `src/release-keys.ts` and names a newer
version with a file for this platform and architecture. Size and checksum of the download come from the signed data.

`signedRelease` is `<base64url payload>.<base64url signature>`. The payload is canonical JSON (sorted keys, no
whitespace) of `{format: "attraccess-companion-release", v: 1, version, buildId, files: [{platform, arch, filename,
size, sha256}]}`; the Ed25519 signature covers `attraccess-companion-release:v1\n` followed by that text. Code:
`src/update-signature.ts`, signer `tools/sign-release.mjs`.

A build without a signature (local, pull request) offers no update that an app accepts. To try an update locally, sign
with a throwaway key and never commit it. The server offers only a version newer than the installed one, so build and
install the app with the public key first, then raise `version` in `package.json`, build again and sign:

```bash
openssl genpkey -algorithm ed25519 -out /tmp/throwaway.pem
# The public key: put it into src/release-keys.ts as `active`, only in your working copy.
openssl pkey -in /tmp/throwaway.pem -pubout -outform DER | tail -c 32 | base64 | tr '+/' '-_' | tr -d '='
# All five installers must be in apps/companion/dist (stand-in files do for the platforms you do not try).
COMPANION_SIGNING_PRIVATE_KEY="$(cat /tmp/throwaway.pem)" node apps/companion/tools/sign-release.mjs
node apps/api/copy-companion-into-assets.js
```

Afterwards delete `apps/companion/dist/companion-release.sig` and restore `release-keys.ts` and `package.json`: the copy
step and the asset check refuse a signature that does not fit the installers or the keys.

Every change to what ships needs a higher `version` in `package.json` (CI: `scripts/release/check-companion-version.mjs`).

## Architecture

- `src/main.ts` — Electron main process (Node.js)
- `src/preload.ts` — Preload script (context bridge)
- `renderer/` — Setup, PIN and settings window (React)
- `src/translations/` — Texts in English and German; the app follows the language of the PC

## Platform lock mechanisms

| Platform | OS lock                                                     | Overlay                   |
| -------- | ----------------------------------------------------------- | ------------------------- |
| Windows  | `LockWorkStation()` via rundll32                            | Electron kiosk fullscreen |
| macOS    | `CGSession -suspend`                                        | Electron kiosk fullscreen |
| Linux    | `loginctl lock-session` → `xdg-screensaver lock` (fallback) | Electron kiosk fullscreen |

### Linux — known limitations

**Wayland:**
`loginctl lock-session` requires the compositor to implement `ext-session-lock-v1`.
This works on GNOME (mutter ≥ 43), KDE Plasma 5.27+, and sway with swaylock installed.
Compositors that do not implement the protocol (older GNOME, some tiling WMs) will not
respond to `loginctl lock-session`. In that case the Electron kiosk overlay is still
shown as the authoritative lock, but the desktop remains accessible until the user
switches back to the overlay.

**X11 VT switch blocking:**
The companion attempts to block virtual-terminal switching (`Ctrl+Alt+Fx`) by calling
`VT_LOCKSWITCH` (Linux kernel ioctl) via a short-lived `python3` helper that holds
the lock for the duration of the session and calls `VT_UNLOCKSWITCH` on exit.
This requires `CAP_SYS_TTY_CONFIG` on the process; without it the attempt fails
gracefully and the Electron kiosk overlay remains the authoritative lock.
On Wayland with `ext-session-lock-v1` (GNOME ≥ 43, KDE Plasma 5.27+, sway)
`loginctl lock-session` delegates to the compositor, which blocks VT switching at the
Wayland protocol level — no extra capability needed.
`Ctrl+Alt+F1`–`F12` are additionally registered as global shortcuts; this is effective
on Wayland compositors that surface them to the application layer.

**Autostart:**
Two entries are installed on first registration. They name the `.AppImage` file; on every start a registered PC repairs
an entry whose program is gone or lay inside an AppImage mount, and leaves deleted entries deleted:

- `~/.config/autostart/attraccess-companion.desktop` (XDG autostart — GNOME, KDE, XFCE, …)
- `~/.config/systemd/user/attraccess-companion.service` (systemd user session — requires `loginctl --user enable` or `systemctl --user enable attraccess-companion` on the first run)
