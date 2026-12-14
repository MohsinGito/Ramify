# Contributing to Ramify

Thanks for wanting to help. This page says how changes get in and what we look for.

## How a change gets in

1. For anything bigger than a small fix, open an issue first and say what you want to do. It saves you
   from building something that won't be accepted.
2. Fork the repo, make a branch, and open a pull request against `dev`.
3. The checks run on Linux, macOS and Windows. All three must be green.
4. The maintainer reviews and merges. Nobody pushes to `dev` or `main` directly.

`dev` is where work collects. `main` only changes when a release goes out (see
[Releasing](README.md#releasing)).

Keep a pull request to one thing. Small ones get reviewed fast.

## Get it running

You need Node 22+, Rust (the version in `native/rust-toolchain.toml` installs itself), `git`, and
`cmake` plus a C compiler for the bundled libgit2.

```sh
npm install
npm run dev     # builds the Rust core and starts the app with hot reload
```

Before you push, run what the checks run:

```sh
npm run lint && npm run typecheck && npm test
```

`npm run format` fixes most Rust formatting complaints.

## What we look for

- **Keep it simple.** The smallest change that works. No extra layers, options or "just in case" code.
- **Fix the real cause**, once, in the place it lives.
- **Git work happens in Rust.** Reads go through libgit2 (`native/src/git`); anything that should honour
  the user's own setup (commit, push/pull/fetch, merge, rebase, clone) runs the system `git` through
  `native/src/git/cli.rs`. A new command is one line in `native/src/git/mod.rs` plus a typed wrapper in
  `src/renderer/src/api.ts`.
- **Never surprise the user with destructive git.** Anything that throws work away asks first, and says
  what will happen in plain words.
- **Rust:** no `unsafe`, clippy must pass with `-D warnings`.
- **UI:** use the components in `src/renderer/src/components/ui.tsx` and the theme token classes
  (`bg-panel`, `text-muted`, `border-line`, `text-accent`…), never raw hex colors. Dark is the default;
  light mirrors it.
- **Electron security stays on** (`contextIsolation`, `sandbox`, no `nodeIntegration`).

[AGENTS.md](AGENTS.md) describes the layout of the code in more detail.

## Bugs, ideas and security

- Found a bug or have an idea? [Open an issue](https://github.com/MohsinGito/Ramify/issues/new/choose).
- Found a security problem? Please don't open a public issue. See [SECURITY.md](SECURITY.md).

## License

Ramify is MIT licensed. By sending a pull request you agree your change is under the same license.
