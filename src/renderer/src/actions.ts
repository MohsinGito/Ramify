import type { RepoInfo } from '@shared/types'
import { git, github } from './api'
import { useApp, type View } from './store'
import { errMsg } from './util'

/** Where pull requests and issues go: the original project when a fork is set up to contribute. */
export function ghTarget(repo: RepoInfo | null) {
  if (!repo?.github) return null
  const s = useApp.getState().settings
  const contribute = repo.upstreamGithub && (s.forkBehavior[repo.path] ?? 'contribute') === 'contribute'
  const target = contribute ? repo.upstreamGithub! : repo.github
  return { ...target, head: contribute && repo.branch ? `${repo.github.owner}:${repo.branch}` : repo.branch ?? '' }
}

export const ghUrl = (repo: RepoInfo, rest = '') => repo.github && `https://github.com/${repo.github.owner}/${repo.github.repo}${rest}`

/** The open pull request for the current branch, if there is one. Fails when GitHub can't be reached. */
export async function currentPull(repo: RepoInfo) {
  const { token } = useApp.getState()
  const t = ghTarget(repo)
  if (!token || !t || !repo.branch) return null
  return (await github.pulls(token, t.owner, t.repo, 'open', t.head))[0] ?? null
}

/** Everything the menu bar, shortcuts and command palette can do, by id. */
export const ACTIONS: { id: string; label: string; keys?: string; needs?: 'repo' | 'github' }[] = [
  { id: 'view-changes', label: 'Go to Changes', keys: 'Ctrl 1', needs: 'repo' },
  { id: 'view-history', label: 'Go to History', keys: 'Ctrl 2', needs: 'repo' },
  { id: 'view-branches', label: 'Go to Branches', keys: 'Ctrl 3', needs: 'repo' },
  { id: 'view-stashes', label: 'Go to Stashes', keys: 'Ctrl 4', needs: 'repo' },
  { id: 'view-pulls', label: 'Go to Pull requests', keys: 'Ctrl 5', needs: 'repo' },
  { id: 'view-issues', label: 'Go to Issues', keys: 'Ctrl 6', needs: 'repo' },
  { id: 'repo-list', label: 'Show repository list', keys: 'Ctrl T' },
  { id: 'branch-list', label: 'Show branch list', keys: 'Ctrl B', needs: 'repo' },
  { id: 'focus-summary', label: 'Go to commit summary', keys: 'Ctrl G', needs: 'repo' },
  { id: 'push', label: 'Push', keys: 'Ctrl P', needs: 'repo' },
  { id: 'pull', label: 'Pull', keys: 'Ctrl Shift P', needs: 'repo' },
  { id: 'fetch', label: 'Fetch', keys: 'Ctrl Shift T', needs: 'repo' },
  { id: 'new-repo', label: 'New repository…', keys: 'Ctrl N' },
  { id: 'add-local', label: 'Add local repository…', keys: 'Ctrl O' },
  { id: 'clone', label: 'Clone repository…', keys: 'Ctrl Shift O' },
  { id: 'new-branch', label: 'New branch…', keys: 'Ctrl Shift N', needs: 'repo' },
  { id: 'rename-branch', label: 'Rename branch…', keys: 'Ctrl Shift R', needs: 'repo' },
  { id: 'delete-branch', label: 'Delete branch…', keys: 'Ctrl Shift D', needs: 'repo' },
  { id: 'update-default', label: 'Update from default branch', keys: 'Ctrl Shift U', needs: 'repo' },
  { id: 'compare', label: 'Compare to branch', keys: 'Ctrl Shift B', needs: 'repo' },
  { id: 'merge', label: 'Merge into current branch…', keys: 'Ctrl Shift M', needs: 'repo' },
  { id: 'squash-merge', label: 'Squash and merge into current branch…', keys: 'Ctrl Shift H', needs: 'repo' },
  { id: 'rebase', label: 'Rebase current branch…', keys: 'Ctrl Shift E', needs: 'repo' },
  { id: 'stash-all', label: 'Stash all changes', keys: 'Ctrl Shift S', needs: 'repo' },
  { id: 'discard-all', label: 'Discard all changes…', keys: 'Ctrl Shift Backspace', needs: 'repo' },
  { id: 'view-github', label: 'View on GitHub', keys: 'Ctrl Shift G', needs: 'github' },
  { id: 'editor', label: 'Open in editor', keys: 'Ctrl Shift A', needs: 'repo' },
  { id: 'terminal', label: 'Open in terminal', keys: 'Ctrl `', needs: 'repo' },
  { id: 'folder', label: 'Show in folder', keys: 'Ctrl Shift F', needs: 'repo' },
  { id: 'new-issue', label: 'Create issue on GitHub…', keys: 'Ctrl I', needs: 'github' },
  { id: 'pull-request', label: 'Create or view pull request', keys: 'Ctrl R', needs: 'github' },
  { id: 'preview-pr', label: 'Preview pull request…', keys: 'Ctrl Alt P', needs: 'github' },
  { id: 'compare-github', label: 'Compare on GitHub', keys: 'Ctrl Shift C', needs: 'github' },
  { id: 'view-branch-github', label: 'View branch on GitHub', needs: 'github' },
  { id: 'checks', label: 'Show checks for this branch', needs: 'github' },
  { id: 'repo-settings', label: 'Repository settings…', needs: 'repo' },
  { id: 'remove-repo', label: 'Remove repository…', needs: 'repo' },
  { id: 'settings', label: 'Settings…', keys: 'Ctrl ,' },
  { id: 'shortcuts', label: 'Keyboard shortcuts', keys: 'Ctrl /' },
  { id: 'logs', label: 'Show logs' },
  { id: 'about', label: 'About Ramify' }
]

const VIEWS: Record<string, View> = {
  'view-changes': 'changes',
  'view-history': 'history',
  'view-branches': 'branches',
  'view-stashes': 'stashes',
  'view-pulls': 'pulls',
  'view-issues': 'issues'
}

export async function addLocal() {
  const d = await window.ramify.pickFolder('Add a local repository')
  if (d) useApp.getState().addRepo(d)
}

export async function openInEditor(path: string) {
  const used = await window.ramify.openInEditor(path)
  if (!used) useApp.getState().toast('error', 'No editor found', 'Pick one in Settings → Integrations.')
}

/** Run an action by id. Actions that don't apply right now do nothing. */
export async function runAction(id: string) {
  const s = useApp.getState()
  // A shortcut never replaces an open window (and what's typed in it), or acts on a repository that's still opening.
  if (s.modal || s.opening) return
  const repo = s.repo
  if (VIEWS[id]) {
    if (repo) s.setView(VIEWS[id])
    return
  }
  switch (id) {
    case 'new-repo': return s.setModal({ kind: 'create' })
    case 'add-local': return addLocal()
    case 'clone': return s.setModal({ kind: 'clone' })
    case 'settings': return s.setModal({ kind: 'settings' })
    case 'about': return s.setModal({ kind: 'about' })
    case 'shortcuts': return s.setModal({ kind: 'shortcuts' })
    case 'logs': return window.ramify.showLogs()
    case 'palette': return s.setModal({ kind: 'palette' })
    case 'repo-list': return s.set({ sidebarOpen: !s.sidebarOpen })
  }
  if (!repo) return
  const path = repo.path
  const gh = repo.github
  const branch = repo.branch
  switch (id) {
    case 'branch-list': return s.set({ branchListOpen: !s.branchListOpen })
    case 'focus-summary':
      s.setView('changes')
      return s.set({ focusSummary: s.focusSummary + 1 })
    case 'push': return s.push()
    case 'pull': return s.run('Pull', () => git.pull(path, s.token), 'Pulled latest changes', true)
    case 'fetch': return s.run('Fetch', () => git.fetch(path, s.token), undefined, true)
    case 'new-branch': return s.setModal({ kind: 'newBranch' })
    case 'rename-branch': return branch && s.setModal({ kind: 'renameBranch', name: branch })
    case 'delete-branch': return branch && s.setModal({ kind: 'deleteBranch', name: branch })
    case 'stash-all':
      if (!s.status.length) return
      return s.run('Stash', () => git.stash(path), 'Changes stashed')
    case 'discard-all': return s.discardFiles(s.status.map((f) => f.path))
    case 'update-default': {
      const target = repo.remote && repo.defaultBranch ? `${repo.remote}/${repo.defaultBranch}` : null
      if (!target || repo.defaultBranch === branch) return s.toast('info', 'Already on the default branch')
      return s.run(`Update from ${repo.defaultBranch}`, async () => {
        await git.fetch(path, s.token)
        return git.merge(path, target)
      }, `Updated from ${repo.defaultBranch}`, true)
    }
    case 'compare':
      s.setView('history')
      return s.set({ compareRequest: s.compareRequest + 1 })
    case 'merge': return s.setModal({ kind: 'merge', mode: 'merge' })
    case 'squash-merge': return s.setModal({ kind: 'merge', mode: 'squash' })
    case 'rebase': return s.setModal({ kind: 'merge', mode: 'rebase' })
    case 'editor': return openInEditor(path)
    case 'terminal': return window.ramify.openTerminal(path)
    case 'folder': return window.ramify.openPath(path)
    case 'repo-settings': return s.setModal({ kind: 'repoSettings' })
    case 'remove-repo':
      return s.confirm('removeRepo', {
        title: `Remove ${repo.name} from Ramify?`,
        message: 'It leaves the list. The folder and everything in it stay on your computer.',
        confirmLabel: 'Remove',
        danger: true,
        onConfirm: () => s.removeRepo(path)
      })
  }
  if (!gh) return
  switch (id) {
    case 'view-github': return window.ramify.openExternal(ghUrl(repo)!)
    case 'new-issue': return s.token ? s.setModal({ kind: 'newIssue' }) : s.setModal({ kind: 'account' })
    case 'compare-github': return branch && window.ramify.openExternal(ghUrl(repo, `/compare/${encodeURIComponent(branch)}`)!)
    case 'view-branch-github': return branch && window.ramify.openExternal(ghUrl(repo, `/tree/${encodeURIComponent(branch)}`)!)
    case 'checks': return s.setModal({ kind: 'checks' })
    case 'preview-pr': return s.token ? s.setModal({ kind: 'createPr' }) : s.setModal({ kind: 'account' })
    case 'pull-request': {
      if (!s.token) return s.setModal({ kind: 'account' })
      try {
        const pr = await currentPull(repo)
        return pr ? window.ramify.openExternal(pr.html_url) : s.setModal({ kind: 'createPr' })
      } catch (e) {
        return s.toast('error', "Couldn't look up the pull request", errMsg(e))
      }
    }
  }
}
