<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/wordmark-dark.png" />
    <img src="docs/media/wordmark-light.png" width="360" alt="Ramify" />
  </picture>
</p>

<p align="center">
  A fast, modern Git &amp; GitHub desktop client with a Rust core.<br/>
  Built Linux-first, also available for macOS and Windows.
</p>

<p align="center">
  <img src="docs/media/history.png" alt="Ramify history view with commit graph" />
</p>

## Features

- **Changes**: tick the files and lines to commit (nothing is staged in Git until you commit), discard changes, ignore files, unified and split diffs, commit with summary and description, amend, one-click undo
- **History**: commit graph (lanes computed in Rust), search, per-commit diffs, cherry-pick, revert, reset, branch from any commit
- **Branches**: switch, create, rename, delete, merge, rebase; check out remote branches with tracking
- **Sync**: fetch, pull, push, publish branch, force-push-with-lease; ahead/behind indicators
- **Stashes**: stash (including untracked files), apply, restore, drop
- **GitHub**: sign in, clone from your repo list, list and check out pull requests, open PRs, browse and create issues, publish a local repo to GitHub
- **Conflicts**: merge/rebase/cherry-pick banner with abort and continue
- **Updates itself**: an Update button appears when a new version is out
- **Power-user**: command palette (`Ctrl+K`), keyboard shortcuts, open in editor/terminal/file manager, dark/light/system themes
- Uses **your** git: hooks, commit signing, SSH keys and credential helpers just work

## Architecture

```
┌────────────────────────── Electron ──────────────────────────┐
│ Renderer (React 19 + Tailwind 4 + Zustand)   sandboxed, no Node │
│        │ window.ramify (typed contextBridge API)                │
│ Preload ┘                                                       │
│        │ ipc                                                    │
│ Main process ── process.dlopen ──► ramify-core.node (Rust)      │
└────────────────────────────────────────────────────────────────┘
                                         │
             ┌───────────────────────────┼─────────────────────────┐
             │ libgit2 (git2-rs)         │ system git CLI           │ reqwest
             │ status, diff, log/graph,  │ commit, push/pull/fetch, │ GitHub REST
             │ branches, staging, stash  │ merge/rebase, clone      │ + OAuth device flow
```

- `native/`: Rust crate exposed to Node with **napi-rs**. It has one async entry point, `invoke(cmd, args)`. Git work runs on a blocking thread pool and GitHub calls run on Tokio, so the UI never blocks.
- `src/main`: window, IPC, settings, and token storage (encrypted with the OS keyring via `safeStorage`). It also runs the file watcher.
- `src/preload`: the minimal typed bridge.
- `src/renderer`: the UI.

## Development

Requirements: **Node 22+**, **Rust (stable)**, **git**, and `cmake` + a C compiler (for the vendored libgit2).

```bash
npm install
npm run dev          # builds the Rust core (debug) and starts Electron with HMR
```

Other scripts:

| Script | What it does |
| --- | --- |
| `npm run native` / `native:release` | Build only the Rust core → `native/ramify-core.node` |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Release Rust core + bundle the app into `out/` |
| `npm run dist:linux` | AppImage, `.deb` and `.rpm` in `dist/` |
| `npm run dist:mac` / `dist:win` | `.dmg` / NSIS installer |

Rust: `npm run lint` (rustfmt + clippy) and `npm test`.

## Install

Grab the latest build from [Releases](https://github.com/MohsinGito/Ramify/releases):

| Platform | File |
| --- | --- |
| Fedora / RHEL / openSUSE | `Ramify-x.y.z-linux-x86_64.rpm`: `sudo dnf install ./Ramify-*.rpm` |
| Debian / Ubuntu | `Ramify-x.y.z-linux-amd64.deb`: `sudo apt install ./Ramify-*.deb` |
| Any Linux | `Ramify-x.y.z-linux-x86_64.AppImage`: `chmod +x` and run (needs FUSE 2, e.g. `sudo dnf install fuse-libs`) |
| Windows | `Ramify-x.y.z-win-x64.exe` |
| macOS (Apple Silicon) | `Ramify-x.y.z-mac-arm64.dmg` |

## Updates

Installed apps check for a new release on startup and every 4 hours. When one is out, an **Update** button
appears next to the Ramify logo. It downloads only when you click it, then offers a restart; a downloaded
update also installs the next time you quit. The AppImage updates in place; `.deb`/`.rpm` updates ask for
your password (pkexec). macOS updates need a signed build (see below).

`RAMIFY_DISABLE_UPDATES=1` turns checks off. `RAMIFY_UPDATE_URL=http://host/dir/` points the app at
another feed, e.g. a `dist/` folder from `npm run dist` served over HTTP, to test an update locally.

## Releasing

1. Bump `version` in `package.json` and add a `## x.y.z` entry at the top of `CHANGELOG.md`.
2. Merge into `main`.

The **Release** workflow builds the installers on Linux, macOS and Windows and publishes the GitHub
release `vx.y.z`. The release notes are the CHANGELOG entry followed by the merged PRs. That release is
the update feed installed apps read. A merge that doesn't change the version releases nothing. You can
also run it by hand: *Actions → Release → Run workflow* with a version (`0.2.0-beta.1` publishes a
prerelease).

macOS signing and notarization turn on when these repository secrets exist: `MAC_CERT_P12_BASE64`,
`MAC_CERT_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`. Without them the Mac
build is unsigned: it installs (right-click → Open), but can't update itself.

## Signing in to GitHub

Ramify offers three ways to sign in:

1. **GitHub CLI**: if `gh` is logged in, Ramify can reuse its login with one click.
2. **Personal access token** with `repo` scope.
3. **Browser (device flow)**: create an OAuth App at *GitHub → Settings → Developer settings → OAuth Apps*, enable **Device Flow**, and paste the client ID into Ramify's Settings (or set `RAMIFY_GITHUB_CLIENT_ID`).

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl+K` | Command palette |
| `Ctrl+1` … `Ctrl+6` | Changes / History / Branches / Stashes / Pull requests / Issues |
| `Ctrl+Enter` | Commit |
| `Ctrl+P` / `Ctrl+Shift+P` / `Ctrl+Shift+T` | Push / Pull / Fetch |
| `Ctrl+Shift+N` | New branch |
| `Ctrl+Shift+O` | Clone |
| `Ctrl+,` | Settings |
| `Ctrl+/` | The full list of shortcuts |

The shortcuts match GitHub Desktop's. Pick the editor and terminal Ramify opens in *Settings → Integrations*.

## License

MIT
