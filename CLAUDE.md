# CLAUDE.md

Ramify is a Git & GitHub desktop client: Electron + React UI, with the Git and GitHub work in a Rust
core (`native/`). [AGENTS.md](AGENTS.md) has the layout and conventions.

## How to talk to the user (always)

- The user is **not technical**. Talk like you would to a friend who doesn't code.
- Use **very few lines**: 1–3 short sentences is the normal reply.
- Use **easy everyday words**. No jargon, no file paths, no code, no error dumps unless asked.
- Say what you did and what it means for them. Skip how it works inside.
- If you need a choice from them, ask one simple question.

## Commands

```sh
npm run dev          # run the desktop app
npm run dist         # make installers for this computer
```

Before calling a change done: `npm run lint && npm run typecheck && npm test`.

## Keep Ramify simple

- **Smallest change that works.** No extra layers, options, fallbacks or "just in case" code. Delete
  before you add. If a fix needs a new system, ask first.
- **Fix the real cause once**, in the place it lives. No patches on top of patches.
- **Never lose the user's work.** Anything that discards changes, rewrites history or force pushes asks
  first and says plainly what happens.

## Core rules

- Git and GitHub work lives in Rust (`native/`). New command = function + one line in
  `native/src/git/mod.rs` + a wrapper in `src/renderer/src/api.ts`.
- Use the user's own `git` for commits, sync, merge and rebase so their hooks, signing and keys work.
- UI: only the shared components and theme token classes, never raw hex colors. Dark mode is default.
- Rust: no `unsafe`, clippy must pass.
- Keep Electron security on (`contextIsolation`, `sandbox`, no `nodeIntegration`).
- A user-facing change gets a line in `CHANGELOG.md` under the next version, in plain words.
