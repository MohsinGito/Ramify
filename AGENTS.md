# AGENTS.md

Ramify is a Git & GitHub desktop client: an Electron app whose Git and GitHub work happens in a Rust
core loaded as a Node-API addon.

## Layout

- `native/` (`ramify-core`): the Rust core, built with napi-rs into `native/ramify-core.node`. One async
  entry point, `invoke(cmd, args)` in `src/lib.rs`: `github.*` commands run on Tokio, everything else on
  the blocking pool.
  - `src/git/mod.rs`: the command table (one line per command). `repo.rs` (repo info, init, abort/continue,
    identity), `status.rs` (status, staging for a commit, discard, ignore, the folders to watch), `diff.rs` (file and commit diffs),
    `log.rs` (history and the commit-graph lanes), `branch.rs`, `stash.rs`.
  - `src/git/cli.rs`: everything that runs the system `git` (commit, fetch/pull/push, clone, merge, rebase,
    PR checkout). It never prompts (`GIT_TERMINAL_PROMPT=0`); a signed-in GitHub token is offered only as
    a fallback credential helper through an env var.
  - `src/github.rs`: GitHub REST and the OAuth device flow (reqwest).
  - `src/args.rs` / `src/error.rs`: argument parsing and the single error type the UI sees as a message.
- `src/main` (Electron main): `index.ts` (window, IPC handlers), `native.ts` (loads the addon),
  `settings.ts` (settings JSON and the GitHub token, encrypted with `safeStorage`), `watcher.ts`
  (file watching → `repo:changed`: on Linux one watch per folder Git cares about, from `watch.folders`;
  elsewhere one recursive watch; if watching fails, a log line and a check every 3 s), `updater.ts`
  (electron-updater), `branding.ts` (app id, menu,
  About panel, icons).
- `src/preload/index.ts`: the `window.ramify` bridge. Its type is `RamifyBridge` in `src/shared/types.ts`.
- `src/shared/types.ts`: TypeScript mirrors of the Rust core's output and the bridge type. Keep them in
  step with the `#[derive(Serialize)]` structs (camelCase).
- `src/renderer/src`: React UI. `store.ts` (Zustand app state, `run()` for git operations with toasts),
  `api.ts` (typed wrappers for every core command), `components/` (one file per view or area; shared
  primitives in `ui.tsx`).
- `branding/`: master artwork. `scripts/build-icons.sh` regenerates `resources/` from it.

## Commands

```sh
npm run dev          # Rust core (debug) + electron-vite with HMR
npm run lint         # cargo fmt --check, clippy -D warnings
npm run format       # cargo fmt
npm run typecheck    # tsc
npm test             # cargo test
npm run build        # release Rust core + bundle into out/
npm run dist         # build + installers for the current OS into dist/
```

Run `npm run lint && npm run typecheck && npm test` before you consider a change done.

`RAMIFY_SCREENSHOT=out.png` (with `RAMIFY_USER_DATA=<dir>` for a throwaway profile and optionally
`RAMIFY_SCREENSHOT_JS`) renders the app offscreen, saves a PNG and quits: use it to see a UI change.

## Conventions

- **A new core command** is a function in the right `native/src/git/*.rs` module, one line in the table in
  `native/src/git/mod.rs`, a type in `src/shared/types.ts` if it returns data, and a wrapper in
  `src/renderer/src/api.ts`.
- **libgit2 vs git CLI:** read with libgit2; write through the CLI when hooks, signing, credentials or
  merge machinery matter.
- **Rust:** edition 2021, no `unsafe`, clippy clean, errors become `AppError` with a message a user can
  act on.
- **TypeScript:** strict. Use the `@/` alias for `src/renderer/src` and `@shared/` for `src/shared`.
- **UI:** theme tokens only (`bg-bg`, `bg-panel`, `bg-raised`, `text-fg`, `text-muted`, `text-faint`,
  `border-line`, `text-accent`, `text-add`, `text-del`…), never raw hex. Every empty state says what to
  do next. Anything destructive confirms first.
- **Electron security:** keep `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. The
  preload may only import values from `electron`; types from elsewhere are fine.
- **Releases:** bump `version` in `package.json`, add a `## x.y.z` entry to `CHANGELOG.md` written for
  people who use the app, then merge `dev` into `main`.
