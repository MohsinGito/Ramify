import type {
  Branch, Commit, DeviceCode, FileDiff, FileStatus, GhCheckRun, GhIssue, GhJob, GhPull, GhRepo, GhReview, GhRun, GhUser, Identity,
  ImagePair, Log, MergeCheck, OpenedRepo, Operation, RepoInfo, RepoSummary, Stash
} from '@shared/types'

const call = <T>(cmd: string, args: Record<string, unknown> = {}) => window.ramify.invoke<T>(cmd, args)

/** How a diff is shown. */
export interface DiffView { ignoreWhitespace?: boolean; context?: number }

/** Typed wrapper over the Rust core's commands. */
export const git = {
  open: (path: string) => call<OpenedRepo>('repo.open', { path }),
  init: (path: string) => call<RepoInfo>('repo.init', { path }),
  clone: (url: string, path: string, token?: string | null) => call<RepoInfo>('repo.clone', { url, path, token }),
  abort: (path: string) => call<string>('repo.abort', { path }),
  continueOp: (path: string) => call<string>('repo.continue', { path }),
  operation: (path: string) => call<Operation>('repo.operation', { path }),
  summaries: (paths: string[]) => call<RepoSummary[]>('repo.summaries', { paths }),
  readFile: (path: string, file: string) => call<string>('repo.readFile', { path, file }),
  writeFile: (path: string, file: string, content: string) => call('repo.writeFile', { path, file, content }),
  remotes: (path: string) => call<{ name: string; url: string | null }[]>('repo.remotes', { path }),
  addRemote: (path: string, name: string, url: string) => call<string>('repo.addRemote', { path, name, url }),
  setRemoteUrl: (path: string, name: string, url: string) => call<string>('repo.setRemoteUrl', { path, name, url }),
  renameRemote: (path: string, from: string, to: string) => call<string>('repo.renameRemote', { path, from, to }),
  identity: (path: string) => call<Identity>('config.identity', { path }),
  setIdentity: (path: string, name: string, email: string, local = false) => call<Identity>('config.setIdentity', { path, name, email, local }),
  useGlobalIdentity: (path: string) => call<Identity>('config.useGlobalIdentity', { path }),
  getGlobal: (key: string) => call<string | null>('config.getGlobal', { key }),
  setGlobal: (key: string, value: string) => call('config.setGlobal', { key, value }),

  status: (path: string) => call<FileStatus[]>('status', { path }),
  stage: (path: string, files: string[]) => call('index.stage', { path, files }),

  stageAll: (path: string) => call('index.stageAll', { path }),
  unstageAll: (path: string) => call('index.unstageAll', { path }),
  /** Make exactly these lines (`-old` / `+new` keys) the ones in the next commit. */
  setLines: (path: string, file: string, lines: string[]) => call('index.setLines', { path, file, lines }),
  discard: (path: string, files: string[]) => call('index.discard', { path, files }),
  discardLines: (path: string, file: string, lines: string[]) => call('index.discardLines', { path, file, lines }),
  ignore: (path: string, pattern: string) => call('index.ignore', { path, pattern }),
  resolve: (path: string, file: string, side: 'ours' | 'theirs') => call<string>('conflict.resolve', { path, file, side }),

  fileDiff: (path: string, file: string, view: DiffView = {}) => call<FileDiff | null>('diff.file', { path, file, ...view }),
  commitDiff: (path: string, sha: string, view: DiffView = {}, from?: string) => call<FileDiff[]>('diff.commit', { path, sha, from, ...view }),
  compareDiff: (path: string, base: string, head: string, view: DiffView = {}) => call<FileDiff[]>('diff.compare', { path, base, head, ...view }),
  stashDiff: (path: string, index: number, view: DiffView = {}) => call<FileDiff[]>('diff.stash', { path, index, ...view }),
  image: (path: string, file: string, oldFile: string | null, oldRev: string, newRev: string | null) =>
    call<ImagePair>('diff.image', { path, file, oldFile, oldRev, newRev }),

  commit: (path: string, message: string, amend = false, noVerify = false) => call<string>('commit.create', { path, message, amend, noVerify }),
  /** Whether the repository runs its own checks (hooks) on a commit. */
  hasCommitHooks: (path: string) => call<boolean>('commit.hasHooks', { path }),
  lastMessage: (path: string) => call<string | null>('commit.lastMessage', { path }),
  undo: (path: string) => call<string>('commit.undo', { path }),
  revert: (path: string, sha: string) => call<string>('commit.revert', { path, sha }),
  /** Copy commits (oldest first) onto the current branch, or onto `branch` after switching to it. */
  cherryPick: (path: string, shas: string[], branch?: string) => call<string>('commit.cherryPick', { path, shas, branch }),
  reset: (path: string, sha: string, mode: 'soft' | 'mixed' | 'hard') => call<string>('commit.reset', { path, sha, mode }),
  squash: (path: string, shas: string[], target: string, message: string, autostash: boolean) =>
    call<string>('commit.squash', { path, shas, target, message, autostash }),
  reorder: (path: string, sha: string, after: string, autostash: boolean) => call<string>('commit.reorder', { path, sha, after, autostash }),
  log: (path: string, limit: number, allBranches: boolean, range?: string) => call<Log>('log', { path, limit, allBranches, range }),

  createTag: (path: string, name: string, sha: string) => call<string>('tag.create', { path, name, sha }),
  deleteTag: (path: string, name: string) => call<string>('tag.delete', { path, name }),

  branches: (path: string) => call<Branch[]>('branch.list', { path }),
  checkout: (path: string, name: string, remote = false) => call<string>('branch.checkout', { path, name, remote }),
  checkoutCommit: (path: string, sha: string) => call<string>('branch.checkoutCommit', { path, sha }),
  createBranch: (path: string, name: string, from?: string, checkout = true) =>
    call<string>('branch.create', { path, name, from, checkout }),
  deleteBranch: (path: string, name: string, force = false) => call<string>('branch.delete', { path, name, force }),
  renameBranch: (path: string, from: string, to: string) => call<string>('branch.rename', { path, from, to }),
  unsetUpstream: (path: string) => call<string>('branch.unsetUpstream', { path }),
  merge: (path: string, name: string) => call<string>('branch.merge', { path, name }),
  squashMerge: (path: string, name: string) => call<string>('branch.squashMerge', { path, name }),
  rebase: (path: string, name: string) => call<string>('branch.rebase', { path, name }),
  mergeCheck: (path: string, theirs: string, ours?: string) => call<MergeCheck>('branch.mergeCheck', { path, theirs, ours }),
  checkoutPr: (path: string, number: number, token?: string | null) => call<string>('remote.checkoutPr', { path, number, token }),

  fetch: (path: string, token?: string | null) => call<string>('remote.fetch', { path, token }),
  pull: (path: string, token?: string | null) => call<string>('remote.pull', { path, token }),
  push: (path: string, token?: string | null, force = false, tags: string[] = []) => call<string>('remote.push', { path, token, force, tags }),
  deleteRemoteBranch: (path: string, remote: string, name: string, token?: string | null) =>
    call<string>('remote.deleteBranch', { path, remote, name, token }),

  stashes: (path: string) => call<Stash[]>('stash.list', { path }),
  stash: (path: string, message?: string) => call<string>('stash.save', { path, message }),
  stashApply: (path: string, index: number) => call<string>('stash.apply', { path, index }),
  stashPop: (path: string, index: number) => call<string>('stash.pop', { path, index }),
  stashDrop: (path: string, index: number) => call<string>('stash.drop', { path, index })
}

type Slug = { owner: string; repo: string }

export const github = {
  deviceStart: (clientId: string) => call<DeviceCode>('github.deviceStart', { clientId }),
  devicePoll: (clientId: string, deviceCode: string) =>
    call<{ status: 'ok' | 'pending' | 'slow_down' | 'error'; token?: string; error?: string; interval?: number }>(
      'github.devicePoll',
      { clientId, deviceCode }
    ),
  user: (token: string) => call<GhUser>('github.user', { token }),
  userByLogin: (token: string, login: string) => call<GhUser>('github.userByLogin', { token, login }),
  repos: (token: string) => call<GhRepo[]>('github.repos', { token }),
  repo: (token: string, owner: string, repo: string) => call<GhRepo & { default_branch: string; permissions?: { push: boolean } }>('github.repo', { token, owner, repo }),
  /** `pages` is how many pages of 100 to load. */
  pulls: (token: string, owner: string, repo: string, state: string, head?: string, pages?: number) =>
    call<GhPull[]>('github.pulls', { token, owner, repo, state, head, pages }),
  reviews: (token: string, s: Slug, number: number) => call<GhReview[]>('github.reviews', { token, ...s, number }),
  issues: (token: string, owner: string, repo: string, state: string, pages?: number) =>
    call<GhIssue[]>('github.issues', { token, owner, repo, state, pages }),
  contributors: (token: string, s: Slug) => call<{ login: string; id: number; avatar_url: string }[]>('github.contributors', { token, ...s }),
  branch: (token: string, s: Slug, branch: string) => call<{ protected: boolean }>('github.branch', { token, ...s, branch }),
  checks: (token: string, s: Slug, ref: string) => call<{ check_runs: GhCheckRun[] }>('github.checks', { token, ...s, ref }),
  runs: (token: string, s: Slug, sha: string) => call<{ workflow_runs: GhRun[] }>('github.runs', { token, ...s, sha }),
  job: (token: string, s: Slug, id: number) => call<GhJob>('github.job', { token, ...s, id }),
  rerunFailed: (token: string, s: Slug, runId: number) => call('github.rerunFailed', { token, ...s, runId }),
  rerunJob: (token: string, s: Slug, jobId: number) => call('github.rerunJob', { token, ...s, jobId }),
  fork: (token: string, s: Slug) => call<GhRepo>('github.fork', { token, ...s }),
  orgs: (token: string) => call<{ login: string; avatar_url: string }[]>('github.orgs', { token }),
  gitignoreTemplates: (token: string) => call<string[]>('github.gitignoreTemplates', { token }),
  gitignore: (token: string, name: string) => call<{ source: string }>('github.gitignore', { token, name }),
  licenses: (token: string) => call<{ key: string; name: string }[]>('github.licenses', { token }),
  license: (token: string, key: string) => call<{ body: string }>('github.license', { token, key }),
  createPull: (token: string, owner: string, repo: string, p: { title: string; body: string; head: string; base: string; draft: boolean }) =>
    call<GhPull>('github.createPull', { token, owner, repo, ...p }),
  createIssue: (token: string, owner: string, repo: string, p: { title: string; body: string }) =>
    call<GhIssue>('github.createIssue', { token, owner, repo, ...p }),
  createRepo: (token: string, p: { name: string; description: string; private: boolean; org?: string }) =>
    call<GhRepo>('github.createRepo', { token, ...p })
}

export type { Commit }
