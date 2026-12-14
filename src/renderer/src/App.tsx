import { useEffect, useState } from 'react'
import { AlertTriangle, Archive, CircleDot, Download, FileDiff, FolderOpen, FolderPlus, GitBranch, GitPullRequest, History } from 'lucide-react'
import { git } from './api'
import { applyTheme, useApp, type View } from './store'
import { Sidebar } from './components/Sidebar'
import { StateBanner, Toolbar } from './components/Toolbar'
import { ChangesView } from './components/ChangesView'
import { HistoryView } from './components/HistoryView'
import { BranchesView, StashesView } from './components/BranchesView'
import { IssuesView, PullsView } from './components/GitHubViews'
import { Modals } from './components/Modals'
import { Palette } from './components/Palette'
import { Toasts } from './components/Toasts'
import { Logo } from './components/Logo'
import { Button, Kbd, Spinner } from './components/ui'
import { cx } from './util'

const TABS: { id: View; label: string; icon: React.ReactNode }[] = [
  { id: 'changes', label: 'Changes', icon: <FileDiff size={14} /> },
  { id: 'history', label: 'History', icon: <History size={14} /> },
  { id: 'branches', label: 'Branches', icon: <GitBranch size={14} /> },
  { id: 'stashes', label: 'Stashes', icon: <Archive size={14} /> },
  { id: 'pulls', label: 'Pull requests', icon: <GitPullRequest size={14} /> },
  { id: 'issues', label: 'Issues', icon: <CircleDot size={14} /> }
]

function Tabs() {
  const { view, setView, status } = useApp()
  return (
    <nav className="flex h-10 shrink-0 items-end gap-1 border-b border-line bg-panel px-3">
      {TABS.map((t, i) => (
        <button
          key={t.id}
          onClick={() => setView(t.id)}
          title={`Ctrl+${i + 1}`}
          className={cx(
            '-mb-px flex h-9 items-center gap-1.5 border-b-2 px-3 text-[13px] font-medium transition-colors',
            view === t.id ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg'
          )}
        >
          {t.icon}
          {t.label}
          {t.id === 'changes' && status.length > 0 && (
            <span className="rounded-full bg-accent-soft px-1.5 text-[10px] font-semibold text-accent">{status.length}</span>
          )}
        </button>
      ))}
    </nav>
  )
}

function Welcome() {
  const { setModal, addRepo } = useApp()
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="w-full max-w-[520px]">
        <div className="mb-8 flex items-center gap-3">
          <Logo size={44} />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Welcome to Ramify</h1>
            <p className="text-[13px] text-muted">A fast Git & GitHub client with a Rust core.</p>
          </div>
        </div>
        <div className="grid gap-2">
          {[
            { icon: <Download size={18} />, title: 'Clone a repository', sub: 'From GitHub or any Git URL', on: () => setModal({ kind: 'clone' }) },
            { icon: <FolderOpen size={18} />, title: 'Add a local repository', sub: 'A folder that is already a Git repo', on: async () => { const d = await window.ramify.pickFolder('Add a local repository'); if (d) addRepo(d) } },
            { icon: <FolderPlus size={18} />, title: 'Create a new repository', sub: 'Start a fresh project', on: () => setModal({ kind: 'create' }) }
          ].map((a) => (
            <button key={a.title} onClick={a.on} className="flex items-center gap-4 rounded-xl border border-line bg-panel p-4 text-left transition-colors hover:border-accent/50 hover:bg-hover">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent-soft text-accent">{a.icon}</span>
              <div>
                <div className="text-[14px] font-semibold">{a.title}</div>
                <div className="text-xs text-muted">{a.sub}</div>
              </div>
            </button>
          ))}
        </div>
        <p className="mt-6 text-center text-xs text-faint">
          Press <Kbd>Ctrl</Kbd> <Kbd>K</Kbd> anytime for the command palette.
        </p>
      </div>
    </div>
  )
}

function RepoMissing() {
  const { repoError, settings, removeRepo, openRepo } = useApp()
  const path = settings.activeRepo!
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <AlertTriangle size={28} className="text-warn" />
      <div className="text-[15px] font-semibold">Can't open this repository</div>
      <div className="max-w-md font-mono text-xs text-muted">{path}</div>
      <div className="max-w-md text-[13px] text-muted">{repoError}</div>
      <div className="mt-2 flex gap-2">
        <Button onClick={() => openRepo(path)}>Try again</Button>
        <Button variant="danger" onClick={() => removeRepo(path)}>Remove from list</Button>
      </div>
    </div>
  )
}

function useShortcuts(openPalette: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useApp.getState()
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      const k = e.key.toLowerCase()
      if (k === 'k' || (e.shiftKey && k === 'a')) {
        e.preventDefault()
        openPalette()
        return
      }
      if (k === ',') {
        e.preventDefault()
        s.setModal({ kind: 'settings' })
        return
      }
      if (!e.shiftKey && /^[1-6]$/.test(e.key) && s.repo) {
        e.preventDefault()
        s.setView(TABS[Number(e.key) - 1].id)
        return
      }
      const repo = s.repo
      if (!repo || !e.shiftKey) return
      if (k === 'p') { e.preventDefault(); s.run('Push', () => git.push(repo.path, s.token), 'Pushed') }
      else if (k === 'l') { e.preventDefault(); s.run('Pull', () => git.pull(repo.path, s.token), 'Pulled') }
      else if (k === 'f') { e.preventDefault(); s.run('Fetch', () => git.fetch(repo.path, s.token)) }
      else if (k === 'n') { e.preventDefault(); s.setModal({ kind: 'newBranch' }) }
      else if (k === 'o') { e.preventDefault(); s.setModal({ kind: 'clone' }) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openPalette])
}

export default function App() {
  const { ready, init, repo, repoError, settings, view, refresh } = useApp()
  const [palette, setPalette] = useState(false)

  useEffect(() => {
    init()
  }, [init])
  useEffect(() => {
    applyTheme(settings.theme)
    const mq = window.matchMedia('(prefers-color-scheme: light)')
    const onChange = () => applyTheme(useApp.getState().settings.theme)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [settings.theme])
  useEffect(() => window.ramify.onRepoChanged(() => refresh()), [refresh])
  useShortcuts(() => setPalette(true))

  if (!ready)
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner size={22} />
      </div>
    )

  return (
    <div className="flex h-full">
      <Sidebar />
      <main className="flex min-w-0 flex-1 flex-col">
        {repo ? (
          <>
            <Toolbar />
            <StateBanner />
            <Tabs />
            <div className="min-h-0 flex-1">
              {view === 'changes' && <ChangesView />}
              {view === 'history' && <HistoryView />}
              {view === 'branches' && <BranchesView />}
              {view === 'stashes' && <StashesView />}
              {view === 'pulls' && <PullsView />}
              {view === 'issues' && <IssuesView />}
            </div>
          </>
        ) : repoError && settings.activeRepo ? (
          <RepoMissing />
        ) : (
          <Welcome />
        )}
      </main>
      <Modals />
      {palette && <Palette onClose={() => setPalette(false)} />}
      <Toasts />
    </div>
  )
}
