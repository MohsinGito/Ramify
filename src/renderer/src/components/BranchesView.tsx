import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, GitBranch, GitBranchPlus, GitMerge, Globe, Pencil, Trash2, GitPullRequestArrow, ArrowRightLeft, Layers, Archive } from 'lucide-react'
import type { Branch, Stash } from '@shared/types'
import { git } from '../api'
import { useApp } from '../store'
import { Badge, Button, Empty, IconButton, Input, Spinner, useContextMenu } from './ui'
import { cx, fullDate, shortSha, timeAgo } from '../util'

const keyOf = (b: Branch) => (b.remote ? 'r' : 'l') + b.name

function BranchRow({ b, selected, onSelect, onMenu }: { b: Branch; selected: boolean; onSelect(): void; onMenu(e: React.MouseEvent): void }) {
  const { repo, setModal, switchBranch } = useApp()
  const current = repo?.branch
  const gh = repo?.github
  return (
    <div
      id={`branch-${keyOf(b)}`}
      onMouseDown={onSelect}
      onDoubleClick={() => !b.head && switchBranch(b.name, b.remote)}
      onContextMenu={onMenu}
      className={cx('group flex h-12 items-center gap-3 border-b border-line/60 px-4', b.head ? 'bg-accent-soft' : selected ? 'bg-hover' : 'hover:bg-hover')}
    >
      {b.head ? <Check size={15} className="text-accent" /> : b.remote ? <Globe size={15} className="text-faint" /> : <GitBranch size={15} className="text-faint" />}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={cx('truncate text-[13px]', b.head && 'font-semibold')}>{b.name}</span>
          {b.head && <Badge tone="accent">current</Badge>}
          {b.upstream && <span className="truncate text-[11px] text-faint">→ {b.upstream}</span>}
        </div>
        <div className="truncate text-[11px] text-faint">
          <span className="font-mono">{shortSha(b.sha)}</span> · {b.summary} · <span title={fullDate(b.time)}>{timeAgo(b.time)}</span>
        </div>
      </div>
      {(b.ahead > 0 || b.behind > 0) && (
        <span className="flex gap-1 font-mono">
          {b.behind > 0 && <Badge tone="info">↓{b.behind}</Badge>}
          {b.ahead > 0 && <Badge tone="accent">↑{b.ahead}</Badge>}
        </span>
      )}
      <div className={cx('gap-0.5 group-hover:flex', selected ? 'flex' : 'hidden')}>
        {!b.head && (
          <IconButton title="Check out" onClick={() => switchBranch(b.name, b.remote)}>
            <ArrowRightLeft size={14} />
          </IconButton>
        )}
        {!b.head && current && (
          <IconButton title={`Merge into ${current}…`} onClick={() => setModal({ kind: 'merge', mode: 'merge', branch: b.name })}>
            <GitMerge size={14} />
          </IconButton>
        )}
        {!b.remote && gh && b.upstream && (
          <IconButton
            title="Open pull request on GitHub"
            onClick={() => window.ramify.openExternal(`https://github.com/${gh.owner}/${gh.repo}/compare/${encodeURIComponent(b.name)}?expand=1`)}
          >
            <GitPullRequestArrow size={14} />
          </IconButton>
        )}
      </div>
    </div>
  )
}

export function BranchesView() {
  const { repo, rev, setModal, switchBranch } = useApp()
  const [branches, setBranches] = useState<Branch[] | null>(null)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const menu = useContextMenu()

  useEffect(() => {
    if (repo) git.branches(repo.path).then(setBranches).catch(() => setBranches((b) => b ?? []))
  }, [repo?.path, rev])

  const [local, remote] = useMemo(() => {
    const f = (branches ?? []).filter((b) => b.name.toLowerCase().includes(q.toLowerCase()))
    return [f.filter((b) => !b.remote), f.filter((b) => b.remote)]
  }, [branches, q])

  if (!repo) return null
  const current = repo.branch

  const branchMenu = (e: React.MouseEvent, b: Branch) => {
    const items = b.remote
      ? [
          { label: 'Check out', icon: <ArrowRightLeft size={14} />, onClick: () => switchBranch(b.name, true) },
          { label: `Merge into ${current}…`, icon: <GitMerge size={14} />, disabled: !current, onClick: () => setModal({ kind: 'merge', mode: 'merge', branch: b.name }) },
          { label: 'Create branch from here…', icon: <GitBranchPlus size={14} />, onClick: () => setModal({ kind: 'newBranch', from: b.name }) }
        ]
      : [
          { label: 'Check out', icon: <ArrowRightLeft size={14} />, disabled: b.head, onClick: () => switchBranch(b.name, false) },
          { label: `Merge into ${current}…`, icon: <GitMerge size={14} />, disabled: b.head || !current, onClick: () => setModal({ kind: 'merge', mode: 'merge', branch: b.name }) },
          { label: `Rebase ${current} onto this…`, icon: <Layers size={14} />, disabled: b.head || !current, onClick: () => setModal({ kind: 'merge', mode: 'rebase', branch: b.name }) },
          { label: 'Create branch from here…', icon: <GitBranchPlus size={14} />, onClick: () => setModal({ kind: 'newBranch', from: b.name }) },
          { separator: true, label: '' },
          { label: 'Rename…', icon: <Pencil size={14} />, onClick: () => setModal({ kind: 'renameBranch', name: b.name }) },
          { label: 'Delete…', icon: <Trash2 size={14} />, danger: true, onClick: () => setModal({ kind: 'deleteBranch', name: b.name }) }
        ]
    menu.open(e, items)
  }

  // Up and Down move through the branches, Enter switches to the selected one.
  const all = [...local, ...remote]
  const onKey = (e: React.KeyboardEvent) => {
    const i = all.findIndex((b) => keyOf(b) === sel)
    if (e.key === 'Enter' && all[i] && !all[i].head) return switchBranch(all[i].name, all[i].remote)
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const next = all[Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]
    if (!next) return
    setSel(keyOf(next))
    document.getElementById(`branch-${keyOf(next)}`)?.scrollIntoView({ block: 'nearest' })
  }
  const row = (b: Branch) => (
    <BranchRow
      key={keyOf(b)}
      b={b}
      selected={sel === keyOf(b)}
      onSelect={() => {
        listRef.current?.focus({ preventScroll: true })
        setSel(keyOf(b))
      }}
      onMenu={(e) => branchMenu(e, b)}
    />
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-panel px-4">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter branches" className="max-w-xs" />
        <div className="flex-1" />
        <Button variant="primary" onClick={() => setModal({ kind: 'newBranch' })}>
          <GitBranchPlus size={14} /> New branch
        </Button>
      </div>
      <div ref={listRef} tabIndex={0} onKeyDown={onKey} className="min-h-0 flex-1 overflow-y-auto outline-none">
        {!branches && (
          <div className="flex justify-center p-6">
            <Spinner />
          </div>
        )}
        {branches && branches.length === 0 && <Empty icon={<GitBranch size={20} />} title="No branches yet">Make a first commit to create your first branch.</Empty>}
        {local.length > 0 && <div className="px-4 pt-4 pb-1 text-[11px] font-semibold tracking-wider text-faint uppercase">Local · {local.length}</div>}
        {local.map(row)}
        {remote.length > 0 && <div className="px-4 pt-5 pb-1 text-[11px] font-semibold tracking-wider text-faint uppercase">Remote · {remote.length}</div>}
        {remote.map(row)}
      </div>
      {menu.node}
    </div>
  )
}

export function StashesView() {
  const { repo, rev, run, status, setModal } = useApp()
  const [stashes, setStashes] = useState<Stash[] | null>(null)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    if (repo) git.stashes(repo.path).then(setStashes).catch(() => setStashes((s) => s ?? []))
  }, [repo?.path, rev])

  if (!repo) return null
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-panel px-4">
        <Input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Stash message (optional)" className="max-w-sm" />
        <Button
          variant="primary"
          disabled={status.length === 0}
          onClick={async () => {
            await run('Stash', () => git.stash(repo.path, msg), 'Changes stashed')
            setMsg('')
          }}
        >
          <Archive size={14} /> Stash changes
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {stashes?.length === 0 && (
          <Empty icon={<Archive size={20} />} title="No stashes">
            Stash puts your uncommitted changes aside so you can switch context, then bring them back later.
          </Empty>
        )}
        {stashes?.map((s) => (
          <div key={s.sha} className="group flex h-14 items-center gap-3 border-b border-line/60 px-4 hover:bg-hover">
            <Archive size={15} className="text-faint" />
            <button className="min-w-0 flex-1 text-left" title="See what's in it" onClick={() => setModal({ kind: 'stash', index: s.index })}>
              <div className="truncate text-[13px]">{s.message}</div>
              <div className="text-[11px] text-faint">
                {s.branch ? `On ${s.branch}` : `stash@{${s.index}}`} · {timeAgo(s.time)}
              </div>
            </button>
            <Button size="sm" variant="ghost" onClick={() => setModal({ kind: 'stash', index: s.index })}>View</Button>
            <Button size="sm" onClick={() => run('Apply stash', () => git.stashApply(repo.path, s.index), 'Stash applied')}>
              Apply
            </Button>
            <Button size="sm" variant="primary" onClick={() => run('Pop stash', () => git.stashPop(repo.path, s.index), 'Stash restored and removed')}>
              Restore
            </Button>
            <IconButton
              title="Delete stash"
              onClick={() =>
                setModal({
                  kind: 'confirm', title: 'Delete this stash?', danger: true, confirmLabel: 'Delete',
                  message: `"${s.message}" will be permanently removed.`,
                  onConfirm: () => run('Drop stash', () => git.stashDrop(repo.path, s.index), 'Stash deleted')
                })
              }
            >
              <Trash2 size={14} />
            </IconButton>
          </div>
        ))}
      </div>
    </div>
  )
}
