import { useMemo, useState } from 'react'
import { AlertTriangle, Download, FolderGit2, FolderOpen, LogIn, Plus, Search, Settings, Trash2, FolderPlus, TerminalSquare } from 'lucide-react'
import { useApp } from '../store'
import { Avatar, IconButton, useContextMenu } from './ui'
import { Logo } from './Logo'
import { UpdateButton } from './UpdateButton'
import { cx } from '../util'

export function Sidebar() {
  const { settings, repo, repoError, user, openRepo, addRepo, removeRepo, setModal } = useApp()
  const [q, setQ] = useState('')
  const menu = useContextMenu()
  const repos = useMemo(() => settings.repos.filter((r) => r.toLowerCase().includes(q.toLowerCase())), [settings.repos, q])

  const addLocal = async () => {
    const dir = await window.ramify.pickFolder('Add a local repository')
    if (dir) addRepo(dir)
  }

  return (
    <aside className="flex w-[248px] shrink-0 flex-col border-r border-line bg-panel">
      <div className="flex h-12 items-center gap-2 px-3">
        <Logo />
        <span className="text-[15px] font-semibold tracking-tight">Ramify</span>
        <div className="flex-1" />
        <UpdateButton />
        <IconButton
          title="Add repository"
          onClick={(e) =>
            menu.open({ clientX: e.currentTarget.getBoundingClientRect().left, clientY: e.currentTarget.getBoundingClientRect().bottom + 4, preventDefault() {} }, [
              { label: 'Add local repository…', icon: <FolderOpen size={14} />, onClick: addLocal },
              { label: 'Clone repository…', icon: <Download size={14} />, onClick: () => setModal({ kind: 'clone' }) },
              { label: 'Create new repository…', icon: <FolderPlus size={14} />, onClick: () => setModal({ kind: 'create' }) }
            ])
          }
        >
          <Plus size={16} />
        </IconButton>
      </div>

      <div className="px-3 pb-2">
        <div className="relative">
          <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter repositories"
            className="h-7 w-full rounded-md border border-line bg-bg pr-2 pl-7 text-xs outline-none placeholder:text-faint focus:border-accent"
          />
        </div>
      </div>

      <div className="px-3 pt-1 pb-1 text-[11px] font-semibold tracking-wider text-faint uppercase">Repositories</div>
      <div className="min-h-0 flex-1 space-y-px overflow-y-auto px-2 pb-2">
        {repos.length === 0 && (
          <div className="px-2 py-6 text-center text-xs text-faint">{q ? 'No matches' : 'No repositories yet'}</div>
        )}
        {repos.map((path) => {
          const name = path.split(/[/\\]/).pop()
          const active = settings.activeRepo === path
          const broken = active && !!repoError
          return (
            <button
              key={path}
              onClick={() => openRepo(path)}
              onContextMenu={(e) =>
                menu.open(e, [
                  { label: 'Open in file manager', icon: <FolderOpen size={14} />, onClick: () => window.ramify.openPath(path) },
                  { label: 'Open in terminal', icon: <TerminalSquare size={14} />, onClick: () => window.ramify.openTerminal(path) },
                  { separator: true, label: '' },
                  { label: 'Remove from Ramify', icon: <Trash2 size={14} />, danger: true, onClick: () => removeRepo(path) }
                ])
              }
              title={path}
              className={cx(
                'group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors',
                active ? 'bg-accent-soft text-fg' : 'text-muted hover:bg-hover hover:text-fg'
              )}
            >
              {broken ? (
                <AlertTriangle size={15} className="shrink-0 text-warn" />
              ) : (
                <FolderGit2 size={15} className={cx('shrink-0', active ? 'text-accent' : 'text-faint group-hover:text-muted')} />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium">{name}</div>
                {active && repo?.branch && <div className="truncate text-[11px] text-faint">{repo.branch}</div>}
              </div>
            </button>
          )
        })}
      </div>

      <div className="flex items-center gap-1 border-t border-line p-2">
        <button
          onClick={() => setModal({ kind: 'account' })}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-hover"
        >
          {user ? (
            <>
              <Avatar name={user.login} url={user.avatar_url} size={22} />
              <div className="min-w-0">
                <div className="truncate text-[13px] font-medium">{user.name ?? user.login}</div>
                <div className="truncate text-[11px] text-faint">@{user.login}</div>
              </div>
            </>
          ) : (
            <>
              <LogIn size={16} className="text-muted" />
              <span className="text-[13px] text-muted">Sign in to GitHub</span>
            </>
          )}
        </button>
        <IconButton title="Settings" onClick={() => setModal({ kind: 'settings' })}>
          <Settings size={15} />
        </IconButton>
      </div>
      {menu.node}
    </aside>
  )
}
