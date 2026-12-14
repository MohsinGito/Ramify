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
}

export type ChangeKind = 'added' | 'modified' | 'deleted' | 'renamed' | 'typechange' | 'untracked' | 'copied'

export interface FileStatus {
  path: string
  oldPath: string | null
  staged: ChangeKind | null
  unstaged: ChangeKind | null
  conflicted: boolean
}

export interface DiffLine { kind: 'add' | 'del' | 'ctx' | 'meta'; oldNo: number | null; newNo: number | null; text: string }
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

export interface Stash { index: number; message: string; sha: string; time: number }
export interface Remote { name: string; url: string | null }
export interface Identity { name: string | null; email: string | null }

// GitHub (subset of REST API fields we use)
export interface GhUser { login: string; name: string | null; avatar_url: string; html_url: string }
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
  head: { ref: string; sha: string; label: string }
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

/** Everything the renderer persists between sessions. */
export interface Settings {
  repos: string[]
  activeRepo: string | null
  theme: 'dark' | 'light' | 'system'
  githubClientId: string
  cloneDir: string
  showAllBranches: boolean
  diffMode: 'unified' | 'split'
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
