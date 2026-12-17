import { create } from 'zustand'
import type { FileStatus, GhUser, Operation, Prompts, RepoInfo, Settings, UpdateState } from '@shared/types'
import { git, github } from './api'
import { errMsg, same } from './util'

export type View = 'changes' | 'history' | 'branches' | 'stashes' | 'pulls' | 'issues'

interface ConfirmModal {
  kind: 'confirm'
  title: string
  message: React.ReactNode
  confirmLabel: string
  danger?: boolean
  onConfirm: () => unknown
  /** A second choice next to the main one, e.g. "Delete anyway". */
  alt?: { label: string; onClick: () => unknown }
}

export type Modal =
  | { kind: 'clone'; url?: string }
  | { kind: 'create'; path?: string }
  | { kind: 'account' }
  | { kind: 'settings'; section?: string }
  | { kind: 'repoSettings' }
  | { kind: 'about' }
  | { kind: 'shortcuts' }
  | { kind: 'newBranch'; from?: string }
  | { kind: 'renameBranch'; name: string }
  | { kind: 'deleteBranch'; name: string }
  | { kind: 'switchBranch'; name: string; remote: boolean }
  | { kind: 'merge'; mode: 'merge' | 'squash' | 'rebase'; branch?: string }
  | { kind: 'createPr' }
  | { kind: 'newIssue' }
  | { kind: 'publish' }
  | { kind: 'fork' }
  | { kind: 'checks' }
  | { kind: 'conflicts' }
  | { kind: 'createTag'; sha: string }
  | { kind: 'squash'; shas: string[]; target: string }
  | { kind: 'cherryPick'; shas: string[] }
  | { kind: 'stash'; index: number }
  | { kind: 'palette' }
  | ConfirmModal

export interface Toast {
  id: number
  kind: 'ok' | 'error' | 'info'
  title: string
  detail?: string
}

interface State {
  ready: boolean
  settings: Settings
  repo: RepoInfo | null
  /** When the remote was last checked (seconds). Not part of `repo`, so a check alone doesn't make it look changed. */
  lastFetched: number | null
  /** The repository being opened, until it has loaded. */
  opening: string | null
  repoError: string | null
  status: FileStatus[]
  /**
   * What's unticked, by file: `true` for the whole file, or the names of single lines. Every other
   * change is ticked. Kept in Ramify only: Git hears of it when Commit is pressed.
   */
  leftOut: LeftOut
  /** Files highlighted in the Changes list; the diff shows `focus`. */
  selected: string[]
  focus: string | null
  /** What an unfinished merge/rebase/cherry-pick is doing, while one is. */
  operation: Operation | null
  view: View
  /** Bumped when HEAD, a branch, a tag or a stash changes, so history and branch lists reload. */
  rev: number
  /** Bumped by every refresh, so the Changes diff re-reads its file. */
  tick: number
  /** Bumped when Ramify creates a pull request or issue, so their lists reload. */
  githubRev: number
  token: string | null
  user: GhUser | null
  /** The fetch, pull, push or branch switch that's running, shown on the sync button. */
  busy: string | null
  /** The quiet background check with the remote: running now, and whether the last one failed. */
  checking: boolean
  checkFailed: boolean
  update: UpdateState
  /** The version whose "restart now?" question was answered with Later. */
  updateLater: string | null
  /** Git's progress line for the running operation, e.g. "Receiving objects: 45% (…)". */
  progress: string
  toasts: Toast[]
  modal: Modal | null
  sidebarOpen: boolean
  branchListOpen: boolean
  /** Changes screen: start the next commit as an amend (set from History). */
  amendNext: boolean
  /** Bumped to move the cursor to the commit summary. */
  focusSummary: number
  /** Bumped to open History's "compare to branch" box. */
  compareRequest: number
  /** Branches ("repo::branch") whose history Ramify rewrote, so pushing them needs a force push. */
  rewritten: string[]

  init(): Promise<void>
  saveSettings(patch: Partial<Settings>): Promise<void>
  openRepo(path: string): Promise<void>
  addRepo(path: string): Promise<void>
  removeRepo(path: string): Promise<void>
  refresh(): Promise<void>
  /** Fetch quietly in the background. */
  check(): Promise<void>
  setView(v: View): void
  setSelection(selected: string[], focus: string | null): void
  /** Untick these files (`true`), some of their lines, or tick them fully again (`null`). */
  setLeftOut(files: string[], value: true | string[] | null): void
  setModal(m: Modal | null): void
  set(patch: Partial<State>): void
  toast(kind: Toast['kind'], title: string, detail?: string): void
  dismiss(id: number): void
  /** Run a git job with toasts. Jobs wait in one line. `sync` shows it on the sync button. */
  run<T>(label: string, fn: () => Promise<T>, okMsg?: string | ((r: T) => string), sync?: boolean): Promise<T | undefined>
  /** Ask first (unless the person switched this question off in Settings → Prompts). */
  confirm(prompt: keyof Prompts | null, m: Omit<ConfirmModal, 'kind'>): void
  /** Copy files to the Trash, then throw their changes away. */
  discardFiles(files: string[]): void
  switchBranch(name: string, remote: boolean): void
  doSwitch(name: string, remote: boolean, leave: boolean): Promise<void>
  /** Resolves to whether the push went through. */
  push(force?: boolean): Promise<boolean>
  markRewritten(): void
  /** Find out who the saved token belongs to (tried again after starting offline). */
  loadUser(): void
  signIn(token: string): Promise<void>
  signOut(): Promise<void>
}

let toastId = 0
let refreshing: Promise<void> | null = null
let refreshQueued = false
/** Counts openRepo calls, so a slow one that was overtaken doesn't win. */
let openSeq = 0
let line: Promise<unknown> = Promise.resolve()

/** Git jobs wait in one line, so two never run in a repository at once. */
export function inLine<T>(job: () => Promise<T>): Promise<T> {
  const next = line.then(job, job)
  line = next.catch(() => {})
  return next
}

export type LeftOut = Record<string, true | string[]>
/** What's unticked in the repositories opened earlier, for as long as Ramify stays open. */
const leftOutIn = new Map<string, LeftOut>()

const defaults: Settings = {
  repos: [],
  activeRepo: null,
  theme: 'dark',
  githubClientId: '',
  cloneDir: '',
  showAllBranches: false,
  diffMode: 'unified',
  hideWhitespace: false,
  tabSize: 4,
  switchBehavior: 'ask',
  recentBranches: {},
  unpushedTags: {},
  forkBehavior: {},
  notifications: true,
  backgroundFetch: true,
  signedOut: false,
  prompts: { discard: true, forcePush: true, removeRepo: true, abort: true },
  editor: null,
  terminal: null
}

/** Forget the ticks of files that no longer have changes, so their next change starts ticked. */
function stillChanged(leftOut: LeftOut, status: FileStatus[]): LeftOut {
  const kept = Object.fromEntries(status.filter((f) => f.path in leftOut).map((f) => [f.path, leftOut[f.path]]))
  return Object.keys(kept).length === Object.keys(leftOut).length ? leftOut : kept
}

export const branchKey = (repo: RepoInfo) => `${repo.path}::${repo.branch}`

export const useApp = create<State>((set, get) => ({
  ready: false,
  settings: defaults,
  repo: null,
  lastFetched: null,
  opening: null,
  repoError: null,
  status: [],
  leftOut: {},
  selected: [],
  focus: null,
  operation: null,
  view: 'changes',
  rev: 0,
  tick: 0,
  githubRev: 0,
  token: null,
  user: null,
  busy: null,
  checking: false,
  checkFailed: false,
  update: { kind: 'none' },
  updateLater: null,
  progress: '',
  toasts: [],
  modal: null,
  sidebarOpen: false,
  branchListOpen: false,
  amendNext: false,
  focusSummary: 0,
  compareRequest: 0,
  rewritten: [],

  async init() {
    const [settings, token] = await Promise.all([window.ramify.settings.get(), window.ramify.auth.getToken()])
    set({ settings: { ...defaults, ...settings, prompts: { ...defaults.prompts, ...settings.prompts } }, token })
    if (token) get().loadUser()
    // Never signed in: use the GitHub CLI login if there is one.
    else if (!settings.signedOut) window.ramify.auth.ghCliToken().then((t) => (t ? get().signIn(t) : undefined)).catch(() => {})
    window.ramify.update.get().then((update) => set({ update })).catch(() => {})
    window.ramify.update.on((update) => set({ update }))
    if (settings.activeRepo) await get().openRepo(settings.activeRepo)
    set({ ready: true })
  },

  async saveSettings(patch) {
    const settings = await window.ramify.settings.set(patch)
    set({ settings })
  },

  async openRepo(path) {
    const mine = ++openSeq
    set({ opening: path })
    try {
      const { lastFetched, ...repo } = await git.open(path)
      const status = await git.status(repo.path)
      if (mine !== openSeq) return
      const operation = repo.state !== 'clean' || status.some((f) => f.conflicted) ? await git.operation(repo.path).catch(() => null) : null
      if (mine !== openSeq) return
      const left = get().repo
      if (left) leftOutIn.set(left.path, get().leftOut)
      set((s) => ({ repo, lastFetched, status, leftOut: stillChanged(leftOutIn.get(repo.path) ?? {}, status), repoError: null, selected: [], focus: null, operation, checkFailed: false, rev: s.rev + 1 }))
      await window.ramify.watch(repo.path)
      const repos = get().settings.repos.includes(repo.path) ? get().settings.repos : [repo.path, ...get().settings.repos]
      await get().saveSettings({ activeRepo: repo.path, repos })
    } catch (e) {
      if (mine !== openSeq) return
      set({ repo: null, status: [], repoError: errMsg(e) })
      await window.ramify.watch(null)
      await get().saveSettings({ activeRepo: path })
    } finally {
      if (mine === openSeq) set({ opening: null })
    }
  },

  async addRepo(path) {
    try {
      await git.open(path)
    } catch (e) {
      // Not a repository yet: offer to make one there.
      if (/not inside a Git repository|not a Git repository/.test(errMsg(e))) {
        get().confirm(null, {
          title: 'This folder isn\'t a repository yet',
          message: `${path} has no Git history. Make it a repository so Ramify can track its changes?`,
          confirmLabel: 'Create a repository here',
          onConfirm: async () => {
            await get().run('Create repository', () => git.init(path))
            await get().openRepo(path)
          }
        })
        return
      }
    }
    await get().openRepo(path)
    if (get().repoError) get().toast('error', "Couldn't add repository", get().repoError ?? undefined)
  },

  async removeRepo(path) {
    const repos = get().settings.repos.filter((r) => r !== path)
    const wasActive = get().settings.activeRepo === path
    await get().saveSettings({ repos, activeRepo: wasActive ? (repos[0] ?? null) : get().settings.activeRepo })
    if (wasActive) {
      if (repos[0]) await get().openRepo(repos[0])
      else {
        set({ repo: null, status: [], repoError: null })
        await window.ramify.watch(null)
      }
    }
  },

  async refresh() {
    // Coalesce bursts of filesystem events into one refresh at a time.
    if (refreshing) {
      refreshQueued = true
      return refreshing
    }
    const current = get().repo
    if (!current) return
    refreshing = (async () => {
      try {
        const [{ lastFetched, ...repo }, status] = await Promise.all([git.open(current.path), git.status(current.path)])
        if (get().repo?.path !== current.path) return
        const refsChanged =
          repo.headSha !== current.headSha ||
          repo.branch !== current.branch ||
          repo.upstream !== current.upstream ||
          repo.state !== current.state ||
          repo.refs !== current.refs
        const paths = new Set(status.map((f) => f.path))
        const selected = get().selected.filter((p) => paths.has(p))
        const focus = get().focus && paths.has(get().focus!) ? get().focus : null
        const hadConflicts = get().status.some((f) => f.conflicted)
        const hasConflicts = status.some((f) => f.conflicted)
        const operation = repo.state !== 'clean' || hasConflicts ? await git.operation(current.path).catch(() => null) : null
        const prev = get()
        if (prev.repo?.path !== current.path) return
        // Keep the same objects when nothing changed, so screens don't clear and reload (flash).
        set({
          repo: same(repo, prev.repo) ? prev.repo : repo,
          lastFetched,
          repoError: null,
          status: same(status, prev.status) ? prev.status : status,
          leftOut: stillChanged(prev.leftOut, status),
          selected: same(selected, prev.selected) ? prev.selected : selected,
          focus,
          operation: same(operation, prev.operation) ? prev.operation : operation,
          tick: prev.tick + 1,
          rev: refsChanged ? prev.rev + 1 : prev.rev
        })
        if (repo.branch && repo.branch !== current.branch) rememberBranch(repo)
        // A merge, rebase or cherry-pick just stopped on conflicts: show what to do.
        if (hasConflicts && !hadConflicts && !get().modal) set({ modal: { kind: 'conflicts' } })
      } catch (e) {
        // The folder is gone or no longer a repository: say so. Anything else is a passing hiccup.
        if (get().repo?.path === current.path && /is not (inside )?a Git repository/.test(errMsg(e))) {
          set({ repo: null, status: [], repoError: errMsg(e) })
          await window.ramify.watch(null)
        }
      }
    })()
    await refreshing
    refreshing = null
    if (refreshQueued) {
      refreshQueued = false
      await get().refresh()
    }
  },

  setView: (view) => set({ view }),
  setSelection: (selected, focus) => set({ selected, focus }),
  setLeftOut: (files, value) =>
    set((s) => {
      const leftOut = { ...s.leftOut }
      for (const f of files) {
        if (value === null) delete leftOut[f]
        else leftOut[f] = value
      }
      return { leftOut }
    }),
  setModal: (modal) => set({ modal }),
  set: (patch) => set(patch),

  toast(kind, title, detail) {
    const id = ++toastId
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, title, detail }] }))
    setTimeout(() => get().dismiss(id), kind === 'error' ? 9000 : 3500)
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  async check() {
    const { repo, token, checking } = get()
    if (!repo?.remoteUrl || checking) return
    set({ checking: true })
    const ok = await inLine(() => git.fetch(repo.path, token)).then(
      () => true,
      (e) => {
        window.ramify.log(`Background check failed: ${errMsg(e)}`)
        return false
      }
    )
    await get().refresh()
    set({ checking: false, checkFailed: !ok && get().repo?.path === repo.path })
  },

  run(label, fn, okMsg, sync = false) {
    return inLine(async () => {
      if (sync) set({ busy: label, progress: '' })
      const poll = sync ? setInterval(() => window.ramify.progress().then((progress) => { if (get().busy) set({ progress }) }), 250) : undefined
      try {
        const r = await fn()
        if (sync) set({ checkFailed: false })
        if (r === 'conflicts') get().toast('info', `${label} stopped on conflicts`, 'Resolve them, then continue.')
        else if (okMsg) get().toast('ok', typeof okMsg === 'function' ? okMsg(r) : okMsg)
        return r
      } catch (e) {
        window.ramify.log(`${label} failed: ${errMsg(e)}`)
        get().toast('error', `${label} failed`, errMsg(e))
        return undefined
      } finally {
        clearInterval(poll)
        if (sync) set({ busy: null, progress: '' })
        await get().refresh()
      }
    })
  },

  confirm(prompt, m) {
    if (prompt && !get().settings.prompts[prompt]) {
      m.onConfirm()
      return
    }
    set({ modal: { kind: 'confirm', ...m } })
  },

  discardFiles(files) {
    const repo = get().repo
    if (!repo || files.length === 0) return
    const names = files.slice(0, 6).map((f) => f.split('/').pop()).join(', ') + (files.length > 6 ? ` and ${files.length - 6} more` : '')
    get().confirm('discard', {
      title: files.length === 1 ? `Discard changes to ${files[0].split('/').pop()}?` : `Discard changes to ${files.length} files?`,
      message: `${names}: the changes are thrown away, and new files are deleted. A copy goes to the Trash first, so you can get them back from there.`,
      confirmLabel: files.length === 1 ? 'Discard changes' : `Discard ${files.length} changes`,
      danger: true,
      onConfirm: () =>
        get().run('Discard', async () => {
          await window.ramify.trashCopies(repo.path, files)
          await git.discard(repo.path, files)
        }, 'Changes discarded. A copy is in the Trash.')
    })
  },

  switchBranch(name, remote) {
    const { repo, status, settings } = get()
    if (!repo) return
    const dirty = status.some((f) => !f.conflicted)
    if (dirty && settings.switchBehavior === 'ask') set({ modal: { kind: 'switchBranch', name, remote } })
    else get().doSwitch(name, remote, dirty && settings.switchBehavior === 'leave')
  },

  async doSwitch(name, remote, leave) {
    const repo = get().repo
    if (!repo) return
    const from = repo.branch ?? 'HEAD'
    const local = remote ? name.replace(/^[^/]+\//, '') : name
    const done = await get().run(`Switch to ${local}`, async () => {
      if (leave) await git.stash(repo.path, `Left on ${from} while switching to ${local}`)
      return git.checkout(repo.path, name, remote)
    }, undefined, true)
    if (done === undefined) return
    const stashes = await git.stashes(repo.path).catch(() => [])
    const waiting = stashes.filter((s) => s.branch === local).length
    if (waiting) get().toast('info', `Switched to ${local}`, `You have ${waiting === 1 ? 'stashed changes' : `${waiting} stashes`} on this branch. Find them above the commit box.`)
    else get().toast('ok', leave ? `Switched to ${local}. Your changes stayed on ${from}.` : `Switched to ${local}`)
  },

  async push(force = false) {
    const { repo, token, settings } = get()
    if (!repo) return false
    const tags = settings.unpushedTags[repo.path] ?? []
    let denied = false
    const r = await get().run(force ? 'Force push' : repo.upstream ? 'Push' : 'Publish branch', async () => {
      try {
        return await git.push(repo.path, token, force, tags)
      } catch (e) {
        // No permission to push to someone else's GitHub repository: offer a fork instead.
        if (repo.github && token && /Permission to .* denied|denied to|returned error: 403/i.test(errMsg(e))) {
          denied = true
          return 'denied'
        }
        throw e
      }
    }, undefined, true)
    if (denied) set({ modal: { kind: 'fork' } })
    if (denied || r === undefined) return false
    get().toast('ok', force ? 'Force pushed' : 'Pushed')
    if (tags.length) await get().saveSettings({ unpushedTags: { ...get().settings.unpushedTags, [repo.path]: [] } })
    set((s) => ({ rewritten: s.rewritten.filter((k) => k !== branchKey(repo)) }))
    return true
  },

  markRewritten() {
    const repo = get().repo
    if (repo?.branch && repo.upstream) set((s) => ({ rewritten: [...new Set([...s.rewritten, branchKey(repo)])] }))
  },

  loadUser() {
    const { token, user } = get()
    if (token && !user) github.user(token).then((u) => get().token === token && set({ user: u })).catch(() => {})
  },

  async signIn(token) {
    const user = await github.user(token)
    await window.ramify.auth.setToken(token)
    set({ token, user })
    if (get().settings.signedOut) await get().saveSettings({ signedOut: false })
  },

  async signOut() {
    await window.ramify.auth.setToken(null)
    set({ token: null, user: null })
    await get().saveSettings({ signedOut: true })
  }
}))

/** Keep the branch list's "Recent" group: the last branches switched to in this repository. */
function rememberBranch(repo: RepoInfo) {
  const s = useApp.getState()
  const list = (s.settings.recentBranches[repo.path] ?? []).filter((b) => b.name !== repo.branch)
  const next = [{ name: repo.branch!, time: Math.floor(Date.now() / 1000) }, ...list].slice(0, 8)
  s.saveSettings({ recentBranches: { ...s.settings.recentBranches, [repo.path]: next } })
}

/** Apply the theme class to <html>. */
export function applyTheme(theme: Settings['theme']) {
  const light = theme === 'light' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches)
  document.documentElement.classList.toggle('light', light)
}
