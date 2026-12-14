import { useEffect, useMemo, useState } from 'react'
import { Check, GitBranch, GitBranchPlus, GitMerge, Globe, Pencil, Trash2, GitPullRequestArrow, ArrowRightLeft, Layers, Archive } from 'lucide-react'
import type { Branch, Stash } from '@shared/types'
import { git } from '../api'
import { useApp } from '../store'
import { Badge, Button, Empty, IconButton, Input, Spinner, useContextMenu } from './ui'
import { cx, fullDate, shortSha, timeAgo } from '../util'

export function BranchesView() {
  const { repo, rev, run, setModal } = useApp()
  const [branches, setBranches] = useState<Branch[] | null>(null)
  const [q, setQ] = useState('')
  const menu = useContextMenu()

  useEffect(() => {
    if (repo) git.branches(repo.path).then(setBranches).catch(() => setBranches([]))
  }, [repo?.path, rev, repo])

  const [local, remote] = useMemo(() => {
    const f = (branches ?? []).filter((b) => b.name.toLowerCase().includes(q.toLowerCase()))
    return [f.filter((b) => !b.remote), f.filter((b) => b.remote)]
  }, [branches, q])

  if (!repo) return null
  const current = repo.branch

  const branchMenu = (e: React.MouseEvent, b: Branch) => {
    const items = b.remote
      ? [
          { label: 'Check out', icon: <ArrowRightLeft size={14} />, onClick: () => run(`Check out ${b.name}`, () => git.checkout(repo.path, b.name, true)) },
          { label: `Merge into ${current}`, icon: <GitMerge size={14} />, disabled: !current, onClick: () => run(`Merge ${b.name}`, () => git.merge(repo.path, b.name), `Merged ${b.name}`) },
          { label: 'Create branch from here…', icon: <GitBranchPlus size={14} />, onClick: () => setModal({ kind: 'newBranch', from: b.name }) }
        ]
      : [
          { label: 'Check out', icon: <ArrowRightLeft size={14} />, disabled: b.head, onClick: () => run(`Check out ${b.name}`, () => git.checkout(repo.path, b.name)) },
          { label: `Merge into ${current}`, icon: <GitMerge size={14} />, disabled: b.head || !current, onClick: () => run(`Merge ${b.name}`, () => git.merge(repo.path, b.name), `Merged ${b.name} into ${current}`) },
          { label: `Rebase ${current} onto this`, icon: <Layers size={14} />, disabled: b.head || !current, onClick: () => setModal({
            kind: 'confirm', title: `Rebase ${current} onto ${b.name}?`, confirmLabel: 'Rebase',
            message: `Your commits on ${current} will be replayed on top of ${b.name}. If ${current} is already pushed, you'll need to force push afterwards.`,
            onConfirm: () => run('Rebase', () => git.rebase(repo.path, b.name), `Rebased onto ${b.name}`)
          }) },
          { label: 'Create branch from here…', icon: <GitBranchPlus size={14} />, onClick: () => setModal({ kind: 'newBranch', from: b.name }) },
          { separator: true, label: '' },
          { label: 'Rename…', icon: <Pencil size={14} />, onClick: () => setModal({ kind: 'renameBranch', name: b.name }) },
          { label: 'Delete…', icon: <Trash2 size={14} />, danger: true, disabled: b.head, onClick: () => setModal({
            kind: 'confirm', title: `Delete branch ${b.name}?`, danger: true, confirmLabel: 'Delete branch',
            message: 'The branch is removed locally. If it has commits that aren\'t merged anywhere, Ramify will refuse unless you force it from the terminal.',
            onConfirm: () => run('Delete branch', () => git.deleteBranch(repo.path, b.name), `Deleted ${b.name}`)
          }) }
        ]
    menu.open(e, items)
  }

  const Row = ({ b }: { b: Branch }) => (
    <div
      onDoubleClick={() => !b.head && run(`Check out ${b.name}`, () => git.checkout(repo.path, b.name, b.remote))}
      onContextMenu={(e) => branchMenu(e, b)}
      className={cx('group flex h-12 items-center gap-3 border-b border-line/60 px-4', b.head ? 'bg-accent-soft' : 'hover:bg-hover')}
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
      <div className="hidden gap-0.5 group-hover:flex">
        {!b.head && (
          <IconButton title="Check out" onClick={() => run(`Check out ${b.name}`, () => git.checkout(repo.path, b.name, b.remote))}>
            <ArrowRightLeft size={14} />
          </IconButton>
        )}
        {!b.head && current && (
          <IconButton title={`Merge into ${current}`} onClick={() => run(`Merge ${b.name}`, () => git.merge(repo.path, b.name), `Merged ${b.name}`)}>
            <GitMerge size={14} />
          </IconButton>
        )}
        {!b.remote && repo.github && b.upstream && (
          <IconButton
            title="Open pull request on GitHub"
            onClick={() => window.ramify.openExternal(`https://github.com/${repo.github!.owner}/${repo.github!.repo}/compare/${encodeURIComponent(b.name)}?expand=1`)}
          >
            <GitPullRequestArrow size={14} />
          </IconButton>
        )}
      </div>
    </div>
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
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!branches && (
          <div className="flex justify-center p-6">
            <Spinner />
          </div>
        )}
        {branches && branches.length === 0 && <Empty icon={<GitBranch size={20} />} title="No branches yet">Make a first commit to create your first branch.</Empty>}
        {local.length > 0 && <div className="px-4 pt-4 pb-1 text-[11px] font-semibold tracking-wider text-faint uppercase">Local · {local.length}</div>}
        {local.map((b) => <Row key={'l' + b.name} b={b} />)}
        {remote.length > 0 && <div className="px-4 pt-5 pb-1 text-[11px] font-semibold tracking-wider text-faint uppercase">Remote · {remote.length}</div>}
        {remote.map((b) => <Row key={'r' + b.name} b={b} />)}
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
    if (repo) git.stashes(repo.path).then(setStashes).catch(() => setStashes([]))
  }, [repo?.path, rev, status.length, repo])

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
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px]">{s.message}</div>
              <div className="text-[11px] text-faint">
                stash@{'{'}{s.index}{'}'} · {timeAgo(s.time)}
              </div>
            </div>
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
