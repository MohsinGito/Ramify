import { create } from 'zustand'
import type { FileStatus, GhUser, Operation, Prompts, RepoInfo, Settings } from '@shared/types'
import { git, github } from './api'
import { errMsg } from './util'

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
  repoError: string | null
  status: FileStatus[]
  /** Files highlighted in the Changes list; the diff shows `focus`. */
  selected: string[]
  focus: string | null
  /** What an unfinished merge/rebase/cherry-pick is doing, while one is. */
  operation: Operation | null
  view: View
  /** Bumped whenever refs/HEAD change so history & branch views reload. */
  rev: number
  token: string | null
  user: GhUser | null
  busy: string | null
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
  refresh(force?: boolean): Promise<void>
  setView(v: View): void
  setSelection(selected: string[], focus: string | null): void
  setModal(m: Modal | null): void
  set(patch: Partial<State>): void
  toast(kind: Toast['kind'], title: string, detail?: string): void
  dismiss(id: number): void
  run<T>(label: string, fn: () => Promise<T>, okMsg?: string | ((r: T) => string)): Promise<T | undefined>
  /** Ask first (unless the person switched this question off in Settings → Prompts). */
  confirm(prompt: keyof Prompts | null, m: Omit<ConfirmModal, 'kind'>): void
  /** Copy files to the Trash, then throw their changes away. */
  discardFiles(files: string[]): void
  switchBranch(name: string, remote: boolean): void
  doSwitch(name: string, remote: boolean, leave: boolean): Promise<void>
  push(force?: boolean): Promise<void>
  markRewritten(): void
  signIn(token: string): Promise<void>
  signOut(): Promise<void>
}

let toastId = 0
let refreshing: Promise<void> | null = null
let refreshQueued = false
/** Paths seen in the last status, so files that newly change can start ticked. */
let known: Set<string> | null = null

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
  prompts: { discard: true, forcePush: true, removeRepo: true, abort: true },
  editor: null,
  terminal: null
}

export const branchKey = (repo: RepoInfo) => `${repo.path}::${repo.branch}`

export const useApp = create<State>((set, get) => ({
  ready: false,
  settings: defaults,
  repo: null,
  repoError: null,
  status: [],
  selected: [],
  focus: null,
  operation: null,
  view: 'changes',
  rev: 0,
  token: null,
  user: null,
  busy: null,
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
    if (token) {
      github.user(token).then((user) => set({ user })).catch(() => set({ user: null }))
    } else {
      // Not signed in yet: use the GitHub CLI login if there is one.
      window.ramify.auth.ghCliToken().then((t) => (t ? get().signIn(t) : undefined)).catch(() => {})
    }
    if (settings.activeRepo) await get().openRepo(settings.activeRepo)
    set({ ready: true })
  },

  async saveSettings(patch) {
    const settings = await window.ramify.settings.set(patch)
    set({ settings })
  },

  async openRepo(path) {
    try {
      const repo = await git.open(path)
      let status = await git.status(repo.path)
      // Every changed file starts ticked, unless some already are.
      if (repo.state === 'clean' && status.length && !status.some((f) => f.staged || f.conflicted)) {
        await git.stageAll(repo.path).catch(() => {})
        status = await git.status(repo.path)
      }
      known = new Set(status.map((f) => f.path))
      set((s) => ({ repo, status, repoError: null, selected: [], focus: null, operation: null, rev: s.rev + 1 }))
      await window.ramify.watch(repo.path)
      const repos = get().settings.repos.includes(repo.path) ? get().settings.repos : [repo.path, ...get().settings.repos]
      await get().saveSettings({ activeRepo: repo.path, repos })
      if (repo.state !== 'clean' || status.some((f) => f.conflicted)) set({ operation: await git.operation(repo.path).catch(() => null) })
    } catch (e) {
      set({ repo: null, status: [], repoError: errMsg(e) })
      await window.ramify.watch(null)
      await get().saveSettings({ activeRepo: path })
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

  async refresh(force = false) {
    // Coalesce bursts of filesystem events into one refresh at a time.
    if (refreshing) {
      refreshQueued = true
      return refreshing
    }
    const current = get().repo
    if (!current) return
    refreshing = (async () => {
      try {
        let [repo, status] = await Promise.all([git.open(current.path), git.status(current.path)])
        if (get().repo?.path !== current.path) return
        // Files that just started changing are ticked for the next commit.
        const fresh = known && repo.state === 'clean' ? status.filter((f) => !known!.has(f.path) && !f.staged && f.unstaged && !f.conflicted) : []
        known = new Set(status.map((f) => f.path))
        if (fresh.length) {
          await git.stage(current.path, fresh.flatMap((f) => [f.path, ...(f.oldPath ? [f.oldPath] : [])])).catch(() => {})
          status = await git.status(current.path)
        }
        const refsChanged =
          force ||
          repo.headSha !== current.headSha ||
          repo.branch !== current.branch ||
          repo.ahead !== current.ahead ||
          repo.behind !== current.behind ||
          repo.state !== current.state
        const paths = new Set(status.map((f) => f.path))
        const selected = get().selected.filter((p) => paths.has(p))
        const focus = get().focus && paths.has(get().focus!) ? get().focus : null
        const hadConflicts = get().status.some((f) => f.conflicted)
        const hasConflicts = status.some((f) => f.conflicted)
        const operation = repo.state !== 'clean' || hasConflicts ? await git.operation(current.path).catch(() => null) : null
        set((s) => ({ repo, status, selected, focus, operation, rev: refsChanged ? s.rev + 1 : s.rev }))
        if (repo.branch && repo.branch !== current.branch) rememberBranch(repo)
        // A merge, rebase or cherry-pick just stopped on conflicts: show what to do.
        if (hasConflicts && !hadConflicts && !get().modal) set({ modal: { kind: 'conflicts' } })
      } catch (e) {
        set({ repoError: errMsg(e) })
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
  setModal: (modal) => set({ modal }),
  set: (patch) => set(patch),

  toast(kind, title, detail) {
    const id = ++toastId
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, title, detail }] }))
    setTimeout(() => get().dismiss(id), kind === 'error' ? 9000 : 3500)
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  async run(label, fn, okMsg) {
    set({ busy: label, progress: '' })
    const poll = setInterval(() => window.ramify.progress().then((progress) => { if (get().busy) set({ progress }) }), 250)
    try {
      const r = await fn()
      if (r === 'conflicts') get().toast('info', `${label} stopped on conflicts`, 'Resolve them, then continue.')
      else if (okMsg) get().toast('ok', typeof okMsg === 'function' ? okMsg(r) : okMsg)
      return r
    } catch (e) {
      window.ramify.log(`${label} failed: ${errMsg(e)}`)
      get().toast('error', `${label} failed`, errMsg(e))
      return undefined
    } finally {
      clearInterval(poll)
      set({ busy: null, progress: '' })
      await get().refresh(true)
    }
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
    })
    if (done === undefined) return
    const stashes = await git.stashes(repo.path).catch(() => [])
    const waiting = stashes.filter((s) => s.branch === local).length
    if (waiting) get().toast('info', `Switched to ${local}`, `You have ${waiting === 1 ? 'stashed changes' : `${waiting} stashes`} on this branch. Find them above the commit box.`)
    else get().toast('ok', leave ? `Switched to ${local}. Your changes stayed on ${from}.` : `Switched to ${local}`)
  },

  async push(force = false) {
    const { repo, token, settings } = get()
    if (!repo) return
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
    })
    if (denied) return set({ modal: { kind: 'fork' } })
    if (r === undefined) return
    get().toast('ok', force ? 'Force pushed' : 'Pushed')
    if (tags.length) await get().saveSettings({ unpushedTags: { ...get().settings.unpushedTags, [repo.path]: [] } })
    set((s) => ({ rewritten: s.rewritten.filter((k) => k !== branchKey(repo)) }))
  },

  markRewritten() {
    const repo = get().repo
    if (repo?.branch && repo.upstream) set((s) => ({ rewritten: [...new Set([...s.rewritten, branchKey(repo)])] }))
  },

  async signIn(token) {
    const user = await github.user(token)
    await window.ramify.auth.setToken(token)
    set({ token, user })
  },

  async signOut() {
    await window.ramify.auth.setToken(null)
    set({ token: null, user: null })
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
