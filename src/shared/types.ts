// Types mirroring the Rust core's serialized output (native/src/**).

export interface GithubSlug { owner: string; repo: string }

export interface RepoInfo {
  path: string
  name: string
  branch: string | null
  detached: boolean
  headSha: string | null
  unborn: boolean
  upstream: string | null
  ahead: number
  behind: number
  state: 'clean' | 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'bisect' | 'am'
  remoteUrl: string | null
  github: GithubSlug | null
  /** The remote Ramify syncs with (usually "origin"). */
  remote: string | null
  /** The original repository, when this one is a fork with an "upstream" remote. */
  upstreamGithub: GithubSlug | null
  defaultBranch: string | null
  /** Changes whenever a branch, tag or stash does. */
  refs: string
}

/** What opening a repository gives: its info, and when the remote was last checked (seconds). */
export interface OpenedRepo extends RepoInfo { lastFetched: number | null }

/** What an unfinished merge, rebase or cherry-pick is doing. */
export interface Operation {
  kind: RepoInfo['state']
  ours: string | null
  theirs: string | null
  interactive: boolean
}

export interface MergeCheck { conflicts: string[] | null; commits: number }
export interface RepoSummary { path: string; github: GithubSlug | null }

export type ChangeKind = 'added' | 'modified' | 'deleted' | 'renamed' | 'typechange' | 'untracked' | 'copied'

export interface FileStatus {
  path: string
  oldPath: string | null
  staged: ChangeKind | null
  unstaged: ChangeKind | null
  conflicted: boolean
  /** Conflict blocks left in a conflicted file. */
  conflicts: number
}

export interface DiffLine {
  kind: 'add' | 'del' | 'ctx' | 'meta'
  oldNo: number | null
  newNo: number | null
  text: string
}
export interface ImagePair { old: string | null; new: string | null }
export interface Hunk { header: string; lines: DiffLine[] }
export interface FileDiff {
  path: string
  oldPath: string | null
  status: ChangeKind
  binary: boolean
  tooLarge: boolean
  additions: number
  deletions: number
  hunks: Hunk[]
}

export interface RefLabel { name: string; kind: 'head' | 'local' | 'remote' | 'tag' }
export interface GraphRow { lane: number; top: [number, number][]; bottom: [number, number][] }
export interface Commit {
  sha: string
  summary: string
  body: string
  author: string
  email: string
  time: number
  parents: string[]
  refs: RefLabel[]
  graph: GraphRow
}
export interface Log { commits: Commit[]; lanes: number; hasMore: boolean }

export interface Branch {
  name: string
  remote: boolean
  head: boolean
  upstream: string | null
  ahead: number
  behind: number
  sha: string
  summary: string
  time: number
}

export interface Stash { index: number; message: string; sha: string; time: number; branch: string | null }
export interface Remote { name: string; url: string | null }
export interface Identity { name: string | null; email: string | null; local: boolean }

// GitHub (subset of REST API fields we use)
export interface GhUser { login: string; id: number; name: string | null; avatar_url: string; html_url: string }
export interface GhCheckRun {
  id: number
  name: string
  status: 'queued' | 'in_progress' | 'completed' | 'waiting' | 'requested' | 'pending'
  conclusion: 'success' | 'failure' | 'neutral' | 'cancelled' | 'skipped' | 'timed_out' | 'action_required' | 'stale' | null
  html_url: string
  details_url: string
  started_at: string | null
  completed_at: string | null
  app: { name: string } | null
}
export interface GhRun { id: number; name: string }
export interface GhJob { id: number; run_id: number; steps: { name: string; status: string; conclusion: string | null; number: number; started_at: string | null; completed_at: string | null }[] }
export interface GhReview { id: number; user: { login: string }; state: string; submitted_at: string }
export interface GhRepo {
  id: number
  full_name: string
  name: string
  owner: { login: string; avatar_url: string }
  private: boolean
  fork: boolean
  description: string | null
  clone_url: string
  ssh_url: string
  html_url: string
  stargazers_count: number
  language: string | null
  updated_at: string
}
export interface GhLabel { name: string; color: string }
export interface GhPull {
  number: number
  title: string
  html_url: string
  state: string
  draft: boolean
  user: { login: string; avatar_url: string }
  head: { ref: string; sha: string; label: string; repo: { clone_url: string; full_name: string } | null }
  base: { ref: string }
  created_at: string
  updated_at: string
  labels: GhLabel[]
}
export interface GhIssue {
  number: number
  title: string
  html_url: string
  state: string
  user: { login: string; avatar_url: string }
  comments: number
  created_at: string
  labels: GhLabel[]
}
export interface DeviceCode {
  device_code: string
  user_code: string
  verification_uri: string
  expires_in: number
  interval: number
}

/** The "are you sure?" questions a person can switch off. */
export interface Prompts {
  discard: boolean
  forcePush: boolean
  removeRepo: boolean
  abort: boolean
}

/** Everything the renderer persists between sessions. */
export interface Settings {
  repos: string[]
  activeRepo: string | null
  theme: 'dark' | 'light' | 'system'
  githubClientId: string
  cloneDir: string
  showAllBranches: boolean
  diffMode: 'unified' | 'split'
  hideWhitespace: boolean
  tabSize: number
  /** What to do with uncommitted changes when switching branch. */
  switchBehavior: 'ask' | 'leave' | 'bring'
  /** Per repository: branches recently switched to, newest first. */
  recentBranches: Record<string, { name: string; time: number }[]>
  /** Per repository: tags made in Ramify that aren't on the remote yet. */
  unpushedTags: Record<string, string[]>
  /** Per repository: whether a fork is for contributing back or for own use. */
  forkBehavior: Record<string, 'contribute' | 'own'>
  notifications: boolean
  backgroundFetch: boolean
  /** The person signed out, so Ramify doesn't sign back in with the GitHub CLI login on its own. */
  signedOut: boolean
  prompts: Prompts
  /** A program chosen for "Open in editor" / "Open in terminal"; null finds one. */
  editor: string | null
  terminal: string | null
}

/** Where the app update is. Nothing downloads until the user picks Update. */
export type UpdateState =
  | { kind: 'none' }
  | { kind: 'available'; version: string }
  | { kind: 'downloading'; version: string; percent: number }
  | { kind: 'ready'; version: string }
  | { kind: 'error'; version: string; message: string }

/** The API the preload script exposes as `window.ramify`. */
export interface RamifyBridge {
  invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T>
  coreVersion(): Promise<string>
  /** The latest progress line of a running fetch, pull, push or clone. */
  progress(): Promise<string>
  pickFolder(title?: string): Promise<string | null>
  openExternal(url: string): Promise<void>
  openPath(path: string): Promise<void>
  showInFolder(path: string): Promise<void>
  openInEditor(path: string): Promise<string | null>
  openTerminal(path: string): Promise<string | null>
  /** Editors and terminals found on this computer. */
  findApps(): Promise<{ editors: string[]; terminals: string[] }>
  pickProgram(): Promise<string | null>
  /** Copy files into a dated folder and move it to the Trash, so discarded work can be got back. */
  trashCopies(repo: string, files: string[]): Promise<void>
  /** The folder path of a file dropped on the window. */
  pathForFile(file: File): string
  notify(title: string, body: string): void
  log(line: string): void
  showLogs(): Promise<void>
  onFocus(cb: () => void): () => void
  /** Tell the menu what applies right now, so items that don't are greyed out. */
  menuState(state: MenuState): void
  onMenu(cb: (action: string) => void): () => void
  checkForUpdates(): Promise<UpdateState>
  homeDir(): Promise<string>
  settings: {
    get(): Promise<Settings>
    set(patch: Partial<Settings>): Promise<Settings>
  }
  auth: {
    getToken(): Promise<string | null>
    setToken(token: string | null): Promise<void>
    ghCliToken(): Promise<string | null>
  }
  update: {
    get(): Promise<UpdateState>
    download(): Promise<void>
    install(): Promise<void>
    on(listener: (state: UpdateState) => void): () => void
  }
  appVersion: string
  watch(path: string | null): Promise<void>
  onRepoChanged(cb: () => void): () => void
  platform: string
}

/** What the app menu needs to know to grey out items. */
export interface MenuState {
  repo: boolean
  github: boolean
  branch: boolean
  changes: boolean
  remote: boolean
}
