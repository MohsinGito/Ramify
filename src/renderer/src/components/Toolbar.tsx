import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown, ArrowUp, ChevronDown, Cloud, Code2, ExternalLink, FolderOpen, GitBranch, GitBranchPlus, GitPullRequestArrow, Globe,
  RefreshCw, Search, TerminalSquare, Upload, AlertTriangle, Check
} from 'lucide-react'
import type { Branch } from '@shared/types'
import { git } from '../api'
import { useApp } from '../store'
import { Badge, Button, IconButton, Spinner, useContextMenu } from './ui'
import { cx, timeAgo } from '../util'

function BranchPicker() {
  const { repo, rev, run, setModal, status } = useApp()
  const [open, setOpen] = useState(false)
  const [branches, setBranches] = useState<Branch[] | null>(null)
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open && repo) git.branches(repo.path).then(setBranches).catch(() => setBranches([]))
  }, [open, repo, rev])

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  const filtered = useMemo(() => {
    const list = (branches ?? []).filter((b) => b.name.toLowerCase().includes(q.toLowerCase()))
    const localNames = new Set(list.filter((b) => !b.remote).map((b) => b.name))
    // Hide remote branches that already have a local counterpart.
    return list.filter((b) => !b.remote || !localNames.has(b.name.replace(/^[^/]+\//, '')))
  }, [branches, q])

  if (!repo) return null
  const switchTo = (b: Branch) => {
    setOpen(false)
    if (b.head) return
    const dirty = status.some((f) => f.unstaged !== 'untracked' && (f.staged || f.unstaged))
    run(`Switch to ${b.name}`, () => git.checkout(repo.path, b.name, b.remote), dirty ? `Switched to ${b.name} (your changes came with you)` : `Switched to ${b.name}`)
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => {
          setOpen(!open)
          setQ('')
          setHi(0)
        }}
        className={cx(
          'flex h-12 min-w-[200px] items-center gap-2.5 border-r border-line px-4 text-left transition-colors hover:bg-hover',
          open && 'bg-hover'
        )}
      >
        <GitBranch size={16} className="text-muted" />
        <div className="min-w-0">
          <div className="text-[11px] text-faint">Current branch</div>
          <div className="max-w-[200px] truncate text-[13px] font-semibold">
            {repo.detached ? `detached @ ${repo.headSha?.slice(0, 7)}` : repo.branch}
          </div>
        </div>
        <ChevronDown size={14} className="ml-auto text-faint" />
      </button>
      {open && (
        <div className="pop-in absolute top-[calc(100%+4px)] left-2 z-40 w-[360px] rounded-lg border border-line bg-panel shadow-2xl shadow-black/40">
          <div className="flex gap-2 border-b border-line p-2">
            <div className="relative flex-1">
              <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
              <input
                autoFocus
                value={q}
                onChange={(e) => {
                  setQ(e.target.value)
                  setHi(0)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') setHi((h) => Math.min(h + 1, filtered.length - 1))
                  else if (e.key === 'ArrowUp') setHi((h) => Math.max(h - 1, 0))
                  else if (e.key === 'Enter' && filtered[hi]) switchTo(filtered[hi])
                  else if (e.key === 'Escape') setOpen(false)
                }}
                placeholder="Filter branches"
                className="h-8 w-full rounded-md border border-line bg-bg pr-2 pl-7 text-[13px] outline-none focus:border-accent"
              />
            </div>
            <Button
              size="md"
              onClick={() => {
                setOpen(false)
                setModal({ kind: 'newBranch' })
              }}
            >
              <GitBranchPlus size={14} /> New
            </Button>
          </div>
          <div className="max-h-[380px] overflow-y-auto p-1">
            {!branches && (
              <div className="flex justify-center p-4">
                <Spinner />
              </div>
            )}
            {branches && filtered.length === 0 && <div className="p-4 text-center text-xs text-faint">No branches match</div>}
            {filtered.map((b, i) => (
              <button
                key={(b.remote ? 'r:' : 'l:') + b.name}
                onMouseEnter={() => setHi(i)}
                onClick={() => switchTo(b)}
                className={cx('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left', i === hi && 'bg-hover')}
              >
                <span className="flex w-4 justify-center">{b.head ? <Check size={14} className="text-accent" /> : b.remote ? <Globe size={13} className="text-faint" /> : <GitBranch size={13} className="text-faint" />}</span>
                <span className={cx('min-w-0 flex-1 truncate text-[13px]', b.head && 'font-semibold')}>{b.name}</span>
                {(b.ahead > 0 || b.behind > 0) && (
                  <span className="font-mono text-[11px] text-faint">
                    {b.ahead > 0 && `↑${b.ahead}`} {b.behind > 0 && `↓${b.behind}`}
                  </span>
                )}
                <span className="text-[11px] text-faint">{timeAgo(b.time)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function SyncButton() {
  const { repo, busy, progress, run, token, setModal } = useApp()
  const menu = useContextMenu()
  const [lastFetch, setLastFetch] = useState<number | null>(null)
  if (!repo) return null
  const path = repo.path

  const fetch = () => run('Fetch', () => git.fetch(path, token)).then(() => setLastFetch(Date.now() / 1000))
  const pull = () => run('Pull', () => git.pull(path, token), 'Pulled latest changes')
  const push = (force = false) => run(force ? 'Force push' : 'Push', () => git.push(path, token, force), 'Pushed to remote')

  let icon = <RefreshCw size={15} />
  let title = 'Fetch origin'
  let sub = lastFetch ? `Fetched ${timeAgo(lastFetch)}` : 'Check for updates'
  let action: () => Promise<unknown> = fetch
  if (!repo.remoteUrl) {
    icon = <Cloud size={15} />
    title = 'Publish repository'
    sub = 'Create it on GitHub'
    action = async () => setModal({ kind: 'publish' })
  } else if (repo.unborn) {
    sub = 'Make your first commit'
  } else if (!repo.upstream && !repo.detached) {
    icon = <Upload size={15} />
    title = 'Publish branch'
    sub = `Push ${repo.branch} to remote`
    action = () => push()
  } else if (repo.behind > 0) {
    icon = <ArrowDown size={15} />
    title = 'Pull origin'
    sub = `${repo.behind} incoming${repo.ahead ? `, ${repo.ahead} outgoing` : ''}`
    action = pull
  } else if (repo.ahead > 0) {
    icon = <ArrowUp size={15} />
    title = 'Push origin'
    sub = `${repo.ahead} commit${repo.ahead > 1 ? 's' : ''} to push`
    action = () => push()
  }

  const isBusy = busy !== null
  // Git's line, e.g. "remote: Receiving objects:  45% (33754/75008), 150.00 MiB | 6.00 MiB/s".
  const step = progress.replace(/^remote:\s*/, '').replace(/\s+/g, ' ')
  const percent = Number(/(\d+)%/.exec(step)?.[1] ?? NaN)
  return (
    <div className="flex h-12 border-r border-line">
      <button
        disabled={isBusy}
        onClick={() => action()}
        className="relative flex min-w-[190px] max-w-[320px] items-center gap-2.5 px-4 text-left transition-colors hover:bg-hover disabled:opacity-70"
      >
        {isBusy ? <Spinner size={15} /> : <span className="text-muted">{icon}</span>}
        <div className="min-w-0">
          <div className="truncate text-[13px] font-semibold">{isBusy ? busy : title}</div>
          <div className="truncate text-[11px] text-faint" title={isBusy ? step : undefined}>{isBusy ? step || 'Working…' : sub}</div>
        </div>
        {isBusy && !isNaN(percent) && (
          <span className="absolute inset-x-0 bottom-0 h-0.5 bg-line">
            <span className="block h-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
          </span>
        )}
        {!isBusy && (repo.ahead > 0 || repo.behind > 0) && (
          <span className="ml-auto flex gap-1 font-mono text-[11px]">
            {repo.behind > 0 && <Badge tone="info">↓{repo.behind}</Badge>}
            {repo.ahead > 0 && <Badge tone="accent">↑{repo.ahead}</Badge>}
          </span>
        )}
      </button>
      <button
        disabled={isBusy || !repo.remoteUrl}
        className="flex w-7 items-center justify-center text-faint hover:bg-hover hover:text-fg disabled:opacity-40"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          menu.open({ clientX: r.left - 170, clientY: r.bottom + 4, preventDefault() {} }, [
            { label: 'Fetch', icon: <RefreshCw size={14} />, onClick: fetch },
            { label: 'Pull', icon: <ArrowDown size={14} />, onClick: pull, disabled: !repo.upstream },
            { label: 'Push', icon: <ArrowUp size={14} />, onClick: () => push() },
            { separator: true, label: '' },
            { label: 'Force push (with lease)', icon: <AlertTriangle size={14} />, danger: true, onClick: () => setModal({
              kind: 'confirm', title: 'Force push?', danger: true, confirmLabel: 'Force push',
              message: `This overwrites ${repo.upstream ?? 'the remote branch'} with your local history. It's refused if someone else pushed in the meantime.`,
              onConfirm: () => push(true)
            }) }
          ])
        }}
      >
        <ChevronDown size={14} />
      </button>
      {menu.node}
    </div>
  )
}

export function Toolbar() {
  const { repo, user, setModal } = useApp()
  if (!repo) return null
  const gh = repo.github
  return (
    <header className="flex h-12 shrink-0 items-stretch border-b border-line bg-panel">
      <div className="flex min-w-0 items-center gap-2.5 border-r border-line px-4">
        <div className="min-w-0">
          <div className="text-[11px] text-faint">Repository</div>
          <div className="max-w-[220px] truncate text-[13px] font-semibold" title={repo.path}>
            {repo.name}
          </div>
        </div>
      </div>
      <BranchPicker />
      <SyncButton />
      <div className="flex-1" />
      <div className="flex items-center gap-0.5 px-2">
        {gh && user && repo.branch && repo.upstream && (
          <Button size="sm" variant="ghost" onClick={() => setModal({ kind: 'createPr' })} title="Create a pull request for this branch">
            <GitPullRequestArrow size={14} /> Pull request
          </Button>
        )}
        <IconButton title="Open in editor" onClick={async () => {
          const used = await window.ramify.openInEditor(repo.path)
          if (!used) useApp.getState().toast('error', 'No editor found', 'Install VS Code / VSCodium / Zed, or set RAMIFY_EDITOR.')
        }}>
          <Code2 size={15} />
        </IconButton>
        <IconButton title="Open in terminal" onClick={() => window.ramify.openTerminal(repo.path)}>
          <TerminalSquare size={15} />
        </IconButton>
        <IconButton title="Open folder" onClick={() => window.ramify.openPath(repo.path)}>
          <FolderOpen size={15} />
        </IconButton>
        {gh && (
          <IconButton title={`Open ${gh.owner}/${gh.repo} on GitHub`} onClick={() => window.ramify.openExternal(`https://github.com/${gh.owner}/${gh.repo}`)}>
            <ExternalLink size={15} />
          </IconButton>
        )}
      </div>
    </header>
  )
}

export function StateBanner() {
  const { repo, run, status } = useApp()
  if (!repo || repo.state === 'clean') return null
  const conflicts = status.filter((f) => f.conflicted).length
  const label = { merge: 'Merge', rebase: 'Rebase', 'cherry-pick': 'Cherry-pick', revert: 'Revert', bisect: 'Bisect', am: 'Patch apply' }[repo.state]
  return (
    <div className="flex items-center gap-3 border-b border-warn/30 bg-warn/10 px-4 py-2 text-[13px]">
      <AlertTriangle size={15} className="text-warn" />
      <span>
        <b>{label} in progress.</b>{' '}
        {conflicts > 0 ? `${conflicts} conflicted file${conflicts > 1 ? 's' : ''}: fix them, then stage to mark resolved.` : 'All conflicts resolved.'}
      </span>
      <div className="flex-1" />
      {repo.state !== 'bisect' && (
        <>
          <Button size="sm" variant="ghost" onClick={() => run(`Abort ${label?.toLowerCase()}`, () => git.abort(repo.path), `${label} aborted`)}>
            Abort
          </Button>
          <Button size="sm" variant="primary" disabled={conflicts > 0} onClick={() => run(`Continue ${label?.toLowerCase()}`, () => git.continueOp(repo.path), `${label} complete`)}>
            Continue
          </Button>
        </>
      )}
    </div>
  )
}
