import { Fragment, useEffect, useState } from 'react'
import { AlertTriangle, Archive, CircleDot, Download, FileDiff, FolderOpen, FolderPlus, GitBranch, GitPullRequest, History } from 'lucide-react'
import { addLocal, runAction } from './actions'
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
import { UpdatePrompt } from './components/UpdateButton'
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
  const { setModal } = useApp()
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
            { icon: <FolderOpen size={18} />, title: 'Add a local repository', sub: 'A folder on this computer (or drop one on this window)', on: addLocal },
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
          Press <Kbd>Ctrl</Kbd> <Kbd>K</Kbd> anytime for the command palette, or <Kbd>Ctrl</Kbd> <Kbd>/</Kbd> for every shortcut.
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

/** Menu clicks and their shortcuts run the same actions as the buttons. Ctrl+K opens the palette. */
function useMenu() {
  useEffect(() => window.ramify.onMenu((action) => runAction(action)), [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        runAction('palette')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // Grey out menu items that don't apply right now.
  const repo = useApp((s) => s.repo)
  const changes = useApp((s) => s.status.length > 0)
  useEffect(() => {
    window.ramify.menuState({ repo: !!repo, github: !!repo?.github, branch: !!repo?.branch && !repo.detached, changes, remote: !!repo?.remoteUrl })
  }, [repo, changes])
}

/** Check the remote quietly every few minutes, and when the window comes back into focus. */
function useBackgroundFetch() {
  const path = useApp((s) => s.repo?.path)
  const remote = useApp((s) => !!s.repo?.remoteUrl)
  const on = useApp((s) => s.settings.backgroundFetch)
  useEffect(() => window.ramify.onFocus(() => useApp.getState().loadUser()), [])
  useEffect(() => {
    if (!path || !remote || !on) return
    let last = 0
    const fetch = () => {
      const s = useApp.getState()
      if (Date.now() - last < 60_000 || s.repo?.path !== path) return
      last = Date.now()
      s.check()
    }
    const timer = setInterval(fetch, 5 * 60_000)
    const off = window.ramify.onFocus(fetch)
    fetch()
    return () => {
      clearInterval(timer)
      off()
    }
  }, [path, remote, on])
}

export default function App() {
  const { ready, init, repo, repoError, settings, view, refresh, modal, setModal, addRepo, opening } = useApp()
  const [dropping, setDropping] = useState(false)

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
  useMenu()
  useBackgroundFetch()

  if (!ready)
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner size={22} />
      </div>
    )

  return (
    <div
      className="flex h-full"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
      onDrop={(e) => {
        setDropping(false)
        const file = e.dataTransfer.files[0]
        if (!file) return
        e.preventDefault()
        addRepo(window.ramify.pathForFile(file))
      }}
    >
      {dropping && (
        <div className="pointer-events-none fixed inset-3 z-[80] flex items-center justify-center rounded-xl border-2 border-dashed border-accent bg-accent-soft text-[15px] font-semibold text-accent">
          Drop a folder to add it to Ramify
        </div>
      )}
      <Sidebar />
      <main className="relative flex min-w-0 flex-1 flex-col">
        {repo ? (
          // Keyed by repository, so every screen starts fresh in another one.
          <Fragment key={repo.path}>
            <Toolbar />
            <StateBanner />
            <Tabs />
            <div className="min-h-0 flex-1">
              {view === 'changes' && <ChangesView />}
              {/* History stays open behind the other tabs, so coming back finds it as you left it. */}
              <div className={view === 'history' ? 'h-full' : 'hidden'}>
                <HistoryView />
              </div>
              {view === 'branches' && <BranchesView />}
              {view === 'stashes' && <StashesView />}
              {view === 'pulls' && <PullsView />}
              {view === 'issues' && <IssuesView />}
            </div>
          </Fragment>
        ) : repoError && settings.activeRepo ? (
          <RepoMissing />
        ) : (
          <Welcome />
        )}
        {/* While another repository opens, the old one can't be clicked by mistake. */}
        {opening && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-bg/70">
            <Spinner size={22} />
          </div>
        )}
      </main>
      <Modals />
      <UpdatePrompt />
      {modal?.kind === 'palette' && <Palette onClose={() => setModal(null)} />}
      <Toasts />
    </div>
  )
}
