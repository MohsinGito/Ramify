import type {
  Branch, Commit, DeviceCode, FileDiff, FileStatus, GhIssue, GhPull, GhRepo, GhUser, Identity, Log, RepoInfo, Stash
} from '@shared/types'

const call = <T>(cmd: string, args: Record<string, unknown> = {}) => window.ramify.invoke<T>(cmd, args)

/** Typed wrapper over the Rust core's commands. */
export const git = {
  open: (path: string) => call<RepoInfo>('repo.open', { path }),
  init: (path: string) => call<RepoInfo>('repo.init', { path }),
  clone: (url: string, path: string, token?: string | null) => call<RepoInfo>('repo.clone', { url, path, token }),
  abort: (path: string) => call<string>('repo.abort', { path }),
  continueOp: (path: string) => call<string>('repo.continue', { path }),
  addRemote: (path: string, name: string, url: string) => call<string>('repo.addRemote', { path, name, url }),
  identity: (path: string) => call<Identity>('config.identity', { path }),
  setIdentity: (path: string, name: string, email: string) => call<Identity>('config.setIdentity', { path, name, email }),

  status: (path: string) => call<FileStatus[]>('status', { path }),
  stage: (path: string, files: string[]) => call('index.stage', { path, files }),
  unstage: (path: string, files: string[]) => call('index.unstage', { path, files }),
  stageAll: (path: string) => call('index.stageAll', { path }),
  unstageAll: (path: string) => call('index.unstageAll', { path }),
  discard: (path: string, files: string[]) => call('index.discard', { path, files }),
  ignore: (path: string, pattern: string) => call('index.ignore', { path, pattern }),

  fileDiff: (path: string, file: string, staged: boolean) => call<FileDiff | null>('diff.file', { path, file, staged }),
  commitDiff: (path: string, sha: string) => call<FileDiff[]>('diff.commit', { path, sha }),

  commit: (path: string, message: string, amend = false) => call<string>('commit.create', { path, message, amend }),
  lastMessage: (path: string) => call<string | null>('commit.lastMessage', { path }),
  undo: (path: string) => call<string>('commit.undo', { path }),
  revert: (path: string, sha: string) => call<string>('commit.revert', { path, sha }),
  cherryPick: (path: string, sha: string) => call<string>('commit.cherryPick', { path, sha }),
  reset: (path: string, sha: string, mode: 'soft' | 'mixed' | 'hard') => call<string>('commit.reset', { path, sha, mode }),
  log: (path: string, limit: number, allBranches: boolean) => call<Log>('log', { path, limit, allBranches }),

  branches: (path: string) => call<Branch[]>('branch.list', { path }),
  checkout: (path: string, name: string, remote = false) => call<string>('branch.checkout', { path, name, remote }),
  createBranch: (path: string, name: string, from?: string, checkout = true) =>
    call<string>('branch.create', { path, name, from, checkout }),
  deleteBranch: (path: string, name: string, force = false) => call<string>('branch.delete', { path, name, force }),
  renameBranch: (path: string, from: string, to: string) => call<string>('branch.rename', { path, from, to }),
  merge: (path: string, name: string) => call<string>('branch.merge', { path, name }),
  rebase: (path: string, name: string) => call<string>('branch.rebase', { path, name }),
  checkoutPr: (path: string, number: number, token?: string | null) => call<string>('remote.checkoutPr', { path, number, token }),

  fetch: (path: string, token?: string | null) => call<string>('remote.fetch', { path, token }),
  pull: (path: string, token?: string | null) => call<string>('remote.pull', { path, token }),
  push: (path: string, token?: string | null, force = false) => call<string>('remote.push', { path, token, force }),

  stashes: (path: string) => call<Stash[]>('stash.list', { path }),
  stash: (path: string, message?: string) => call<string>('stash.save', { path, message }),
  stashApply: (path: string, index: number) => call<string>('stash.apply', { path, index }),
  stashPop: (path: string, index: number) => call<string>('stash.pop', { path, index }),
  stashDrop: (path: string, index: number) => call<string>('stash.drop', { path, index })
}

export const github = {
  deviceStart: (clientId: string) => call<DeviceCode>('github.deviceStart', { clientId }),
  devicePoll: (clientId: string, deviceCode: string) =>
    call<{ status: 'ok' | 'pending' | 'slow_down' | 'error'; token?: string; error?: string; interval?: number }>(
      'github.devicePoll',
      { clientId, deviceCode }
    ),
  user: (token: string) => call<GhUser>('github.user', { token }),
  repos: (token: string) => call<GhRepo[]>('github.repos', { token }),
  repo: (token: string, owner: string, repo: string) => call<GhRepo & { default_branch: string }>('github.repo', { token, owner, repo }),
  pulls: (token: string, owner: string, repo: string, state: string) => call<GhPull[]>('github.pulls', { token, owner, repo, state }),
  issues: (token: string, owner: string, repo: string, state: string) => call<GhIssue[]>('github.issues', { token, owner, repo, state }),
  createPull: (token: string, owner: string, repo: string, p: { title: string; body: string; head: string; base: string; draft: boolean }) =>
    call<GhPull>('github.createPull', { token, owner, repo, ...p }),
  createIssue: (token: string, owner: string, repo: string, p: { title: string; body: string }) =>
    call<GhIssue>('github.createIssue', { token, owner, repo, ...p }),
  createRepo: (token: string, p: { name: string; description: string; private: boolean }) =>
    call<GhRepo>('github.createRepo', { token, ...p })
}

export type { Commit }
