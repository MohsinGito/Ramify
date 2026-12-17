import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Code2, Copy, Download, ExternalLink, FolderGit2, FolderOpen, GitFork, Globe, Lock, LogIn, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings, Trash2, FolderPlus, TerminalSquare } from 'lucide-react'
import type { GhRepo, RepoSummary } from '@shared/types'
import { git, github } from '../api'
import { addLocal, openInEditor } from '../actions'
import { useApp } from '../store'
import { Avatar, IconButton, useContextMenu } from './ui'
import { Logo } from './Logo'
import { UpdateButton } from './UpdateButton'
import { cx } from '../util'

const nameOf = (path: string) => path.split(/[/\\]/).pop() ?? path

export function Sidebar() {
  const { settings, repo, repoError, user, token, openRepo, removeRepo, setModal, sidebarOpen: open, set, confirm } = useApp()
  const setOpen = (v: boolean) => set({ sidebarOpen: v })
  const [q, setQ] = useState('')
  const [summaries, setSummaries] = useState<RepoSummary[]>([])
  const [mine, setMine] = useState<GhRepo[]>([])
  const menu = useContextMenu()

  // Loaded at startup and when the list changes (not each time the sidebar opens), so the groups don't jump.
  useEffect(() => {
    git.summaries(settings.repos).then(setSummaries).catch(() => {})
  }, [settings.repos])
  useEffect(() => {
    if (token) github.repos(token).then(setMine).catch(() => {})
  }, [token])

  // Grouped by GitHub owner; repositories not on GitHub go last.
  const groups = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const path of settings.repos.filter((r) => nameOf(r).toLowerCase().includes(q.toLowerCase()))) {
      const owner = summaries.find((x) => x.path === path)?.github?.owner ?? 'Other'
      m.set(owner, [...(m.get(owner) ?? []), path])
    }
    return [...m].sort(([a], [b]) => (a === 'Other' ? 1 : b === 'Other' ? -1 : a.localeCompare(b)))
  }, [settings.repos, summaries, q])
  const ghOf = (path: string) => summaries.find((x) => x.path === path)?.github ?? null
  const infoOf = (path: string) => {
    const g = ghOf(path)
    return g ? mine.find((r) => r.full_name.toLowerCase() === `${g.owner}/${g.repo}`.toLowerCase()) : undefined
  }
  const remove = (path: string) =>
    confirm('removeRepo', {
      title: `Remove ${nameOf(path)} from Ramify?`,
      message: 'It leaves the list. The folder and everything in it stay on your computer.',
      confirmLabel: 'Remove',
      danger: true,
      onConfirm: () => removeRepo(path)
    })

  if (!open)
    return (
      <aside className="flex min-w-[52px] shrink-0 flex-col items-center gap-1 border-r border-line bg-panel px-1.5 py-2">
        <button
          title="Show repositories"
          aria-label="Show repositories"
          onClick={() => setOpen(true)}
          className="flex h-9 w-9 items-center justify-center rounded-md bg-accent-soft text-accent transition-colors hover:brightness-125"
        >
          <PanelLeftOpen size={18} />
        </button>
        <div className="my-1 h-px w-6 bg-line" />
        <div className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto">
          {settings.repos.map((path) => {
            const name = nameOf(path)
            const active = settings.activeRepo === path
            return (
              <button
                key={path}
                title={name}
                onClick={() => openRepo(path)}
                className={cx(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[12px] font-semibold uppercase transition-colors',
                  active ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-hover hover:text-fg'
                )}
              >
                {name.slice(0, 2)}
              </button>
            )
          })}
        </div>
        <UpdateButton />
        <IconButton title={user ? `@${user.login}` : 'Sign in to GitHub'} className="h-9 w-9" onClick={() => setModal({ kind: 'account' })}>
          {user ? <Avatar name={user.login} url={user.avatar_url} size={22} /> : <LogIn size={16} />}
        </IconButton>
        <IconButton title="Settings" className="h-9 w-9" onClick={() => setModal({ kind: 'settings' })}>
          <Settings size={15} />
        </IconButton>
      </aside>
    )

  return (
    <aside className="flex w-[248px] shrink-0 flex-col border-r border-line bg-panel">
      <div className="flex h-12 items-center gap-2 px-3">
        <Logo />
        <span className="text-[15px] font-semibold tracking-tight">Ramify</span>
        <div className="flex-1" />
        <UpdateButton />
        <IconButton title="Hide repositories" onClick={() => setOpen(false)}>
          <PanelLeftClose size={16} />
        </IconButton>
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

      <div className="min-h-0 flex-1 space-y-px overflow-y-auto px-2 pb-2">
        {groups.length === 0 && (
          <div className="px-2 py-6 text-center text-xs text-faint">{q ? 'No matches' : 'No repositories yet'}</div>
        )}
        {groups.map(([owner, paths]) => (
          <div key={owner}>
          <div className="px-1 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-faint uppercase">{owner}</div>
        {paths.map((path) => {
          const name = nameOf(path)
          const active = settings.activeRepo === path
          const broken = active && !!repoError
          const gh = ghOf(path)
          const info = infoOf(path)
          const Icon = info?.fork ? GitFork : info?.private ? Lock : info ? Globe : FolderGit2
          return (
            <button
              key={path}
              onClick={() => openRepo(path)}
              onContextMenu={(e) =>
                menu.open(e, [
                  { label: 'Copy name', icon: <Copy size={14} />, onClick: () => navigator.clipboard.writeText(name) },
                  { label: 'Copy path', icon: <Copy size={14} />, onClick: () => navigator.clipboard.writeText(path) },
                  { separator: true, label: '' },
                  ...(gh ? [{ label: 'View on GitHub', icon: <ExternalLink size={14} />, onClick: () => window.ramify.openExternal(`https://github.com/${gh.owner}/${gh.repo}`) }] : []),
                  { label: 'Open in terminal', icon: <TerminalSquare size={14} />, onClick: () => window.ramify.openTerminal(path) },
                  { label: 'Show in folder', icon: <FolderOpen size={14} />, onClick: () => window.ramify.openPath(path) },
                  { label: 'Open in editor', icon: <Code2 size={14} />, onClick: () => openInEditor(path) },
                  { separator: true, label: '' },
                  { label: 'Remove…', icon: <Trash2 size={14} />, danger: true, onClick: () => remove(path) }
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
                <Icon size={15} aria-label={info?.fork ? 'Fork' : info?.private ? 'Private' : info ? 'Public' : 'Local'} className={cx('shrink-0', active ? 'text-accent' : 'text-faint group-hover:text-muted')} />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium">{name}</div>
                {active && repo?.branch && <div className="truncate text-[11px] text-faint">{repo.branch}</div>}
              </div>
            </button>
          )
        })}
          </div>
        ))}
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
