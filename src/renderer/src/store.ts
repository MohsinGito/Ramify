import { create } from 'zustand'
import type { FileStatus, GhUser, RepoInfo, Settings } from '@shared/types'
import { git, github } from './api'
import { errMsg } from './util'

export type View = 'changes' | 'history' | 'branches' | 'stashes' | 'pulls' | 'issues'

export type Modal =
  | { kind: 'clone'; url?: string }
  | { kind: 'create' }
  | { kind: 'account' }
  | { kind: 'settings' }
  | { kind: 'newBranch'; from?: string }
  | { kind: 'renameBranch'; name: string }
  | { kind: 'createPr' }
  | { kind: 'newIssue' }
  | { kind: 'publish' }
  | { kind: 'palette' }
  | { kind: 'confirm'; title: string; message: string; confirmLabel: string; danger?: boolean; onConfirm: () => unknown }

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
  selected: { path: string; staged: boolean } | null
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

  init(): Promise<void>
  saveSettings(patch: Partial<Settings>): Promise<void>
  openRepo(path: string): Promise<void>
  addRepo(path: string): Promise<void>
  removeRepo(path: string): Promise<void>
  refresh(force?: boolean): Promise<void>
  setView(v: View): void
  select(sel: { path: string; staged: boolean } | null): void
  setModal(m: Modal | null): void
  toast(kind: Toast['kind'], title: string, detail?: string): void
  dismiss(id: number): void
  run<T>(label: string, fn: () => Promise<T>, okMsg?: string | ((r: T) => string)): Promise<T | undefined>
  signIn(token: string): Promise<void>
  signOut(): Promise<void>
}

let toastId = 0
let refreshing: Promise<void> | null = null
let refreshQueued = false

export const useApp = create<State>((set, get) => ({
  ready: false,
  settings: {
    repos: [],
    activeRepo: null,
    theme: 'dark',
    githubClientId: '',
    cloneDir: '',
    showAllBranches: false,
    diffMode: 'unified'
  },
  repo: null,
  repoError: null,
  status: [],
  selected: null,
  view: 'changes',
  rev: 0,
  token: null,
  user: null,
  busy: null,
  progress: '',
  toasts: [],
  modal: null,

  async init() {
    const [settings, token] = await Promise.all([window.ramify.settings.get(), window.ramify.auth.getToken()])
    set({ settings, token })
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
      const status = await git.status(repo.path)
      set((s) => ({ repo, status, repoError: null, selected: null, rev: s.rev + 1 }))
      await window.ramify.watch(repo.path)
      const repos = get().settings.repos.includes(repo.path) ? get().settings.repos : [repo.path, ...get().settings.repos]
      await get().saveSettings({ activeRepo: repo.path, repos })
    } catch (e) {
      set({ repo: null, status: [], repoError: errMsg(e) })
      await window.ramify.watch(null)
      await get().saveSettings({ activeRepo: path })
    }
  },

  async addRepo(path) {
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
        const [repo, status] = await Promise.all([git.open(current.path), git.status(current.path)])
        if (get().repo?.path !== current.path) return
        const refsChanged =
          force ||
          repo.headSha !== current.headSha ||
          repo.branch !== current.branch ||
          repo.ahead !== current.ahead ||
          repo.behind !== current.behind ||
          repo.state !== current.state
        const sel = get().selected
        const selectedStillThere = sel && status.some((f) => f.path === sel.path && (sel.staged ? f.staged : f.unstaged || f.conflicted))
        set((s) => ({
          repo,
          status,
          selected: selectedStillThere ? sel : null,
          rev: refsChanged ? s.rev + 1 : s.rev
        }))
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
  select: (selected) => set({ selected }),
  setModal: (modal) => set({ modal }),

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
      if (okMsg) get().toast('ok', typeof okMsg === 'function' ? okMsg(r) : okMsg)
      return r
    } catch (e) {
      get().toast('error', `${label} failed`, errMsg(e))
      return undefined
    } finally {
      clearInterval(poll)
      set({ busy: null, progress: '' })
      await get().refresh(true)
    }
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

/** Apply the theme class to <html>. */
export function applyTheme(theme: Settings['theme']) {
  const light = theme === 'light' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches)
  document.documentElement.classList.toggle('light', light)
}
