import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  Cherry, Copy, ExternalLink, GitBranchPlus, GitCommitHorizontal, History, RotateCcw, Tag, Undo2, Globe, GitBranch, Pencil, ArrowRightLeft, Combine,
  Trash2, ArrowUp, GitCompare, X, GitMerge
} from 'lucide-react'
import type { Branch, Commit, FileDiff, Log } from '@shared/types'
import { git } from '../api'
import { useApp } from '../store'
import { DiffBody, DiffHeader, useDiffView, type Revs } from './DiffView'
import { StatusIcon } from './ChangesView'
import { Avatar, Badge, Button, Empty, Segmented, Spinner, useContextMenu, type MenuItem } from './ui'
import { cx, errMsg, fullDate, laneColor, shortSha, splitPath, timeAgo } from '../util'

const LANE_W = 14
const ROW_H = 46
const MAX_LANES = 12

/** Commits being dragged (drag data can't be read while hovering, so it's kept here). */
export const dragged: { shas: string[] } = { shas: [] }
export const COMMIT_DRAG = 'application/x-ramify-commits'

const GraphCell = memo(function GraphCell({ c, lanes }: { c: Commit; lanes: number }) {
  const n = Math.min(lanes, MAX_LANES)
  const w = n * LANE_W + 8
  const x = (i: number) => 4 + Math.min(i, MAX_LANES - 1) * LANE_W + LANE_W / 2
  const mid = ROW_H / 2
  const curve = (x1: number, y1: number, x2: number, y2: number) =>
    x1 === x2 ? `M${x1} ${y1}V${y2}` : `M${x1} ${y1}C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`
  const isMerge = c.parents.length > 1
  const isHead = c.refs.some((r) => r.kind === 'head')
  const { lane, top, bottom } = c.graph
  return (
    <svg width={w} height={ROW_H} className="shrink-0">
      {top.map(([a, b], i) => (
        <path key={'t' + i} d={curve(x(a), 0, x(b), mid)} stroke={laneColor(a)} strokeWidth={2} fill="none" />
      ))}
      {bottom.map(([a, b], i) => (
        <path key={'b' + i} d={curve(x(a), mid, x(b), ROW_H)} stroke={laneColor(a === lane ? b : a)} strokeWidth={2} fill="none" />
      ))}
      <circle
        cx={x(lane)}
        cy={mid}
        r={isMerge ? 3.5 : 4.5}
        fill={isHead || isMerge ? 'var(--bg)' : laneColor(lane)}
        stroke={laneColor(lane)}
        strokeWidth={isHead ? 3 : 2}
      />
    </svg>
  )
})

function RefBadges({ c, unpushed }: { c: Commit; unpushed: string[] }) {
  if (!c.refs.length) return null
  return (
    <span className="flex shrink-0 gap-1">
      {c.refs.slice(0, 3).map((r) => (
        <Badge key={r.kind + r.name} tone={r.kind === 'head' ? 'accent' : r.kind === 'tag' ? 'warn' : r.kind === 'remote' ? 'info' : 'default'}>
          {r.kind === 'tag' ? <Tag size={10} /> : r.kind === 'remote' ? <Globe size={10} /> : <GitBranch size={10} />}
          {r.name}
          {r.kind === 'tag' && unpushed.includes(r.name) && <ArrowUp size={10} aria-label="Not pushed yet" />}
        </Badge>
      ))}
      {c.refs.length > 3 && <Badge>+{c.refs.length - 3}</Badge>}
    </span>
  )
}

/** A file list beside the selected file's diff: used for commits, runs of commits and stashes. */
export function FilesWithDiff({ files, error, revs, onExpand, onExpandAll }: {
  files: FileDiff[] | null
  error?: string | null
  revs?: Revs
  onExpand?: () => void
  onExpandAll?: () => void
}) {
  const [sel, setSel] = useState(0)
  useEffect(() => setSel(0), [files?.length])
  const current = files?.[sel] ?? files?.[0]
  return (
    <div className="flex min-h-0 flex-1">
      <div className="w-[240px] shrink-0 overflow-y-auto border-r border-line bg-panel py-1">
        {!files && !error && (
          <div className="flex justify-center p-4">
            <Spinner />
          </div>
        )}
        {error && <div className="p-3 text-xs text-del">{error}</div>}
        {files?.length === 0 && <div className="p-3 text-xs text-faint">No file changes.</div>}
        {files?.map((f, i) => {
          const { dir, name } = splitPath(f.path)
          return (
            <button
              key={f.path}
              onClick={() => setSel(i)}
              title={f.path}
              className={cx('flex h-7 w-full items-center gap-2 px-3 text-left', f === current ? 'bg-accent-soft' : 'hover:bg-hover')}
            >
              <StatusIcon kind={f.status} />
              <span className="min-w-0 flex-1 truncate text-[12.5px]">
                {name}
                {dir && <span className="ml-1.5 text-[11px] text-faint">{dir.replace(/\/$/, '')}</span>}
              </span>
            </button>
          )
        })}
      </div>
      <div className="flex min-w-0 flex-1 flex-col bg-bg">
        {current && (
          <>
            <DiffHeader diff={current} />
            <div className="min-h-0 flex-1 overflow-auto">
              <DiffBody diff={current} revs={revs} onExpand={onExpand} onExpandAll={onExpandAll} />
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** The changes of one commit, or of a run of commits (from the parent of the oldest to the newest). */
function CommitDetail({ commits, contiguous, unpushed }: { commits: Commit[]; contiguous: boolean; unpushed: string[] }) {
  const { repo } = useApp()
  const [files, setFiles] = useState<FileDiff[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const newest = commits[0]
  const oldest = commits[commits.length - 1]
  const many = commits.length > 1
  const { view, expand, expandAll } = useDiffView(newest.sha + oldest.sha)
  const base = oldest.parents[0] ?? ''

  // Showing more lines or hiding whitespace reloads in place: the file and scroll position stay.
  useEffect(() => {
    if (!repo || !contiguous) return
    let alive = true
    setError(null)
    git
      .commitDiff(repo.path, newest.sha, view, many ? base : undefined)
      .then((f) => alive && setFiles(f))
      .catch((e) => alive && setError(errMsg(e)))
    return () => {
      alive = false
    }
  }, [repo?.path, newest.sha, base, many, contiguous, view.context, view.ignoreWhitespace])

  const adds = files?.reduce((s, f) => s + f.additions, 0) ?? 0
  const dels = files?.reduce((s, f) => s + f.deletions, 0) ?? 0
  const tags = newest.refs.filter((r) => r.kind === 'tag')
  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="shrink-0 border-b border-line bg-panel px-4 py-3">
        {many ? (
          <div className="text-[14px] font-semibold">Showing changes from {commits.length} commits</div>
        ) : (
          <>
            <div className="selectable text-[14px] leading-snug font-semibold">{newest.summary}</div>
            {newest.body && <pre className="selectable mt-2 max-h-32 overflow-y-auto font-sans text-[12.5px] whitespace-pre-wrap text-muted">{newest.body}</pre>}
          </>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          {!many && (
            <>
              <span className="flex items-center gap-1.5">
                <Avatar name={newest.author} size={18} />
                <span className="font-medium text-fg">{newest.author}</span>
              </span>
              <span title={fullDate(newest.time)}>{timeAgo(newest.time)}</span>
              <button className="flex items-center gap-1 font-mono hover:text-fg" title="Copy SHA" onClick={() => navigator.clipboard.writeText(newest.sha)}>
                <GitCommitHorizontal size={13} /> {shortSha(newest.sha)}
              </button>
              {tags.map((t) => (
                <Badge key={t.name} tone="warn"><Tag size={10} />{t.name}{unpushed.includes(t.name) && <ArrowUp size={10} />}</Badge>
              ))}
              {newest.parents.length > 1 && <Badge>merge of {newest.parents.length} parents</Badge>}
            </>
          )}
          {files && (
            <span className="font-mono">
              {files.length} file{files.length !== 1 && 's'} <span className="text-add">+{adds}</span> <span className="text-del">−{dels}</span>
            </span>
          )}
        </div>
      </div>
      {contiguous ? (
        <FilesWithDiff
          files={files}
          error={error}
          revs={{ oldRev: many ? (oldest.parents[0] ?? '') : `${newest.sha}^`, newRev: newest.sha }}
          onExpand={expand}
          onExpandAll={expandAll}
        />
      ) : (
        <Empty icon={<GitCompare size={20} />} title="These commits aren't next to each other">
          Pick commits that sit together in the list to see their changes combined. You can still copy, revert or squash them with a right-click.
        </Empty>
      )}
    </div>
  )
}

/** History's "compare to branch" box and its Behind / Ahead switch. */
function CompareBar({ branches, other, setOther, side, setSide, counts }: {
  branches: Branch[]
  other: string | null
  setOther(b: string | null): void
  side: 'behind' | 'ahead'
  setSide(s: 'behind' | 'ahead'): void
  counts: { behind: number; ahead: number } | null
}) {
  const { repo, setModal } = useApp()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(true)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    window.addEventListener('mousedown', away)
    return () => window.removeEventListener('mousedown', away)
  }, [])
  const list = branches.filter((b) => !b.head && b.name.toLowerCase().includes(q.toLowerCase())).slice(0, 12)
  if (other)
    return (
      <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
        <GitCompare size={14} className="text-muted" />
        <span className="min-w-0 truncate text-xs">Compared with <b>{other}</b></span>
        <Segmented
          value={side}
          onChange={setSide}
          options={[
            { value: 'behind', label: `Behind (${counts?.behind ?? '…'})` },
            { value: 'ahead', label: `Ahead (${counts?.ahead ?? '…'})` }
          ]}
        />
        <div className="flex-1" />
        {side === 'behind' && !!counts?.behind && repo?.branch && (
          <Button size="sm" variant="primary" onClick={() => setModal({ kind: 'merge', mode: 'merge', branch: other })}>
            <GitMerge size={13} /> Merge into {repo.branch}
          </Button>
        )}
        <button className="text-faint hover:text-fg" title="Stop comparing" onClick={() => setOther(null)}><X size={14} /></button>
      </div>
    )
  return (
    <div ref={box} className="relative shrink-0 border-b border-line px-3 py-2">
      <input
        autoFocus
        value={q}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && list[0]) setOther(list[0].name)
          // The first Escape closes the list, the next one the compare bar.
          if (e.key === 'Escape') open && list.length ? setOpen(false) : setOther(null)
        }}
        placeholder="Select a branch to compare…"
        className="h-7 w-full rounded-md border border-line bg-bg px-2.5 text-xs outline-none placeholder:text-faint focus:border-accent"
      />
      {open && list.length > 0 && (
        <div className="absolute inset-x-3 top-[calc(100%-4px)] z-20 max-h-64 overflow-y-auto rounded-md border border-line bg-panel p-1 shadow-xl shadow-black/30">
          {list.map((b) => (
            <button key={(b.remote ? 'r' : 'l') + b.name} onClick={() => setOther(b.name)} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-hover">
              {b.remote ? <Globe size={12} className="text-faint" /> : <GitBranch size={12} className="text-faint" />}
              {b.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

type Zone = 'above' | 'onto' | 'below'
type Drop = { sha: string; zone: Zone } | null

export function HistoryView() {
  const { repo, rev, status, settings, saveSettings, run, setModal, setView, set, compareRequest, confirm, markRewritten } = useApp()
  const [log, setLog] = useState<Log | null>(null)
  const [limit, setLimit] = useState(300)
  const [selected, setSelected] = useState<string[]>([])
  const [q, setQ] = useState('')
  const [comparing, setComparing] = useState(false)
  const [other, setOther] = useState<string | null>(null)
  const [side, setSide] = useState<'behind' | 'ahead'>('behind')
  const [counts, setCounts] = useState<{ other: string; behind: number; ahead: number } | null>(null)
  const [branches, setBranches] = useState<Branch[]>([])
  const [drop, setDrop] = useState<Drop>(null)
  const [error, setError] = useState<string | null>(null)
  const anchor = useRef<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const menu = useContextMenu()
  const unpushed = (repo && settings.unpushedTags[repo.path]) || []

  // Opens on a new request only, not for one made earlier (in another repository, say).
  const compareSeen = useRef(compareRequest)
  useEffect(() => {
    if (compareRequest === compareSeen.current) return
    compareSeen.current = compareRequest
    setComparing(true)
  }, [compareRequest])
  useEffect(() => {
    if (comparing && repo) git.branches(repo.path).then(setBranches).catch(() => {})
  }, [comparing, repo?.path, rev])

  const range = other ? (side === 'behind' ? `HEAD..${other}` : `${other}..HEAD`) : undefined
  useEffect(() => setSelected([]), [range])
  // A reload that fails keeps the list that's there.
  useEffect(() => {
    if (!repo) return
    let alive = true
    git
      .log(repo.path, limit, settings.showAllBranches, range)
      .then((l) => {
        if (!alive) return
        setLog(l)
        setError(null)
        // The commit on show becomes the chosen one, so a newer commit arriving doesn't take its place.
        setSelected((s) => (s.length || !l.commits[0] ? s : [l.commits[0].sha]))
      })
      .catch((e) => alive && setError(errMsg(e)))
    return () => {
      alive = false
    }
  }, [repo?.path, rev, limit, settings.showAllBranches, range])
  // The numbers stay while they're counted again, and a late answer for another branch is dropped.
  useEffect(() => {
    if (!repo || !other) return
    let alive = true
    Promise.all([git.log(repo.path, 1000, false, `HEAD..${other}`), git.log(repo.path, 1000, false, `${other}..HEAD`)])
      .then(([b, a]) => alive && setCounts({ other, behind: b.commits.length, ahead: a.commits.length }))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [repo?.path, other, rev])

  const commits = useMemo(() => {
    const all = log?.commits ?? []
    if (!q.trim()) return all
    const t = q.toLowerCase()
    return all.filter((c) => c.summary.toLowerCase().includes(t) || c.author.toLowerCase().includes(t) || c.sha.startsWith(t))
  }, [log, q])
  const index = useMemo(() => new Map(commits.map((c, i) => [c.sha, i])), [commits])

  const picked = useMemo(() => {
    const list = selected.map((s) => commits.find((c) => c.sha === s)).filter((c): c is Commit => !!c)
    if (!list.length && commits[0]) return [commits[0]]
    return list.sort((a, b) => index.get(a.sha)! - index.get(b.sha)!)
  }, [selected, commits, index])
  const contiguous = picked.every((c, i) => i === 0 || (index.get(c.sha) === index.get(picked[i - 1].sha)! + 1 && picked[i - 1].parents[0] === c.sha))

  if (!repo) return null
  if (!log && error) return <Empty icon={<History size={20} />} title="Couldn't load the history">{error}</Empty>
  if (log && log.commits.length === 0 && !other)
    return (
      <Empty icon={<History size={20} />} title="No commits yet">
        Make your first commit from the Changes tab.
      </Empty>
    )

  const dirty = status.length > 0
  /** The current branch's commits, newest first, when the list shows only them. */
  const onBranch = !settings.showAllBranches && !other && !q
  const isPushed = (shas: string[]) => !!repo.upstream && shas.some((s) => (index.get(s) ?? 0) >= repo.ahead)
  const ordered = (shas: string[]) => [...shas].sort((a, b) => index.get(b)! - index.get(a)!) // oldest first

  const rewrite = (label: string, shas: string[], go: (autostash: boolean) => Promise<string>) => {
    const pushed = isPushed(shas)
    const doIt = () =>
      run(label, () => go(dirty), `${label} done`).then((r) => {
        if (r !== undefined && pushed) markRewritten()
      })
    if (!pushed && !dirty) return doIt()
    confirm(pushed ? 'forcePush' : null, {
      title: pushed ? `${label} will need a force push` : `${label} with uncommitted changes?`,
      message: [
        pushed && 'Some of these commits are already on the remote. Afterwards you\'ll need to force push, which replaces the remote branch with yours.',
        dirty && 'Your uncommitted changes will be stashed first and put back afterwards.'
      ].filter(Boolean).join(' '),
      confirmLabel: dirty ? 'Stash changes and continue' : `Begin ${label.toLowerCase()}`,
      onConfirm: doIt
    })
  }

  const squash = (shas: string[], target: string) => {
    if (!onBranch) return useApp.getState().toast('info', 'Squash works on the current branch', 'Turn off "All branches", clear the search and stop comparing, then try again.')
    setModal({ kind: 'squash', shas, target })
  }
  const reorder = (sha: string, after: string) => {
    if (!onBranch) return
    rewrite('Reorder', [sha, after], (autostash) => git.reorder(repo.path, sha, after, autostash))
  }

  const amend = () => {
    const go = () => {
      set({ amendNext: true })
      setView('changes')
    }
    if (repo.upstream && repo.ahead === 0)
      confirm('forcePush', {
        title: 'Amending will need a force push',
        message: 'This commit is already on the remote. After amending, you\'ll need to force push, which replaces the remote branch with yours.',
        confirmLabel: 'Begin amend',
        onConfirm: go
      })
    else go()
  }

  const checkoutCommit = (c: Commit) => {
    const go = () => run('Check out commit', () => git.checkoutCommit(repo.path, c.sha), `You're looking at ${shortSha(c.sha)}`)
    if (!dirty) return go()
    confirm(null, {
      title: 'Check out this commit with uncommitted changes?',
      message: 'Your uncommitted changes come along to the old commit. If they clash with it, nothing happens and you\'ll be told why.',
      confirmLabel: 'Check out commit',
      onConfirm: go
    })
  }

  const deleteTag = (name: string) =>
    confirm(null, {
      title: `Delete tag ${name}?`,
      message: 'The tag is removed from this computer. It was never pushed, so nothing changes on the remote.',
      confirmLabel: 'Delete tag',
      danger: true,
      onConfirm: async () => {
        await run('Delete tag', () => git.deleteTag(repo.path, name), `Deleted tag ${name}`)
        await saveSettings({ unpushedTags: { ...settings.unpushedTags, [repo.path]: unpushed.filter((t) => t !== name) } })
      }
    })

  const commitMenu = (e: React.MouseEvent, c: Commit) => {
    const shas = selected.includes(c.sha) && selected.length > 1 ? ordered(selected).reverse() : [c.sha]
    if (!selected.includes(c.sha)) {
      anchor.current = c.sha
      setSelected([c.sha])
    }
    const gh = repo.github
    const n = shas.length
    if (n > 1) {
      menu.open(e, [
        { label: `Revert ${n} commits`, icon: <Undo2 size={14} />, onClick: () => run('Revert', async () => { for (const s of shas) { const r = await git.revert(repo.path, s); if (r === 'conflicts') return r } return '' }, 'Revert commits created') },
        { label: `Cherry-pick ${n} commits…`, icon: <Cherry size={14} />, onClick: () => setModal({ kind: 'cherryPick', shas: ordered(shas) }) },
        { label: `Squash ${n} commits…`, icon: <Combine size={14} />, disabled: !onBranch, onClick: () => squash(shas, ordered(shas)[0]) },
        { separator: true, label: '' },
        { label: 'Copy SHAs', icon: <Copy size={14} />, onClick: () => navigator.clipboard.writeText(shas.join('\n')) }
      ])
      return
    }
    const isHead = c.sha === repo.headSha
    const tags = c.refs.filter((r) => r.kind === 'tag').map((r) => r.name)
    const items: MenuItem[] = [
      isHead
        ? { label: 'Amend commit…', icon: <Pencil size={14} />, onClick: amend }
        : { label: 'Check out commit', icon: <ArrowRightLeft size={14} />, onClick: () => checkoutCommit(c) },
      { label: 'Revert changes in commit', icon: <Undo2 size={14} />, onClick: () => run('Revert', () => git.revert(repo.path, c.sha), 'Revert commit created') },
      { label: 'Create branch from commit…', icon: <GitBranchPlus size={14} />, onClick: () => setModal({ kind: 'newBranch', from: c.sha }) },
      { label: 'Create tag…', icon: <Tag size={14} />, onClick: () => setModal({ kind: 'createTag', sha: c.sha }) },
      ...tags.map((t) => ({
        label: `Delete tag ${t}`,
        icon: <Trash2 size={14} />,
        disabled: !unpushed.includes(t),
        onClick: () => deleteTag(t)
      })),
      { label: 'Cherry-pick commit…', icon: <Cherry size={14} />, onClick: () => setModal({ kind: 'cherryPick', shas: [c.sha] }) },
      { separator: true, label: '' },
      { label: 'Copy SHA', icon: <Copy size={14} />, onClick: () => navigator.clipboard.writeText(c.sha) },
      ...(tags.length ? [{ label: tags.length > 1 ? 'Copy tags' : 'Copy tag', icon: <Copy size={14} />, onClick: () => navigator.clipboard.writeText(tags.join('\n')) }] : []),
      { label: 'Copy summary', icon: <Copy size={14} />, onClick: () => navigator.clipboard.writeText(c.summary) },
      { separator: true, label: '' },
      ...(isHead ? [{ label: 'Undo last commit', icon: <Undo2 size={14} />, onClick: () => run('Undo commit', () => git.undo(repo.path), 'Commit undone. Your changes are back, ready to commit.') }] : []),
      {
        label: 'Reset branch to here…', icon: <RotateCcw size={14} />, danger: true, disabled: isHead,
        onClick: () =>
          confirm(null, {
            title: `Reset ${repo.branch ?? 'HEAD'} to ${shortSha(c.sha)}?`,
            message: 'Commits after this one are removed from the branch. Their changes are kept as uncommitted changes, so nothing is lost.',
            confirmLabel: 'Reset (keep changes)',
            danger: true,
            onConfirm: () => run('Reset', () => git.reset(repo.path, c.sha, 'mixed'), `Branch reset to ${shortSha(c.sha)}`)
          })
      },
      ...(gh ? [{ separator: true, label: '' }, { label: 'View on GitHub', icon: <ExternalLink size={14} />, onClick: () => window.ramify.openExternal(`https://github.com/${gh.owner}/${gh.repo}/commit/${c.sha}`) }] : [])
    ]
    menu.open(e, items)
  }

  const click = (e: React.MouseEvent, sha: string) => {
    listRef.current?.focus({ preventScroll: true })
    if (e.shiftKey && anchor.current) {
      const a = index.get(anchor.current) ?? 0
      const b = index.get(sha) ?? 0
      return setSelected(commits.slice(Math.min(a, b), Math.max(a, b) + 1).map((c) => c.sha))
    }
    if (e.ctrlKey || e.metaKey) {
      anchor.current = sha
      return setSelected(selected.includes(sha) ? selected.filter((s) => s !== sha) : [...(selected.length ? selected : picked.map((p) => p.sha)), sha])
    }
    anchor.current = sha
    setSelected([sha])
  }

  // Up and Down move through the list; with Shift they stretch the selection.
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const last = selected[selected.length - 1] ?? picked[0]?.sha
    const next = commits[Math.max(0, Math.min(commits.length - 1, (index.get(last) ?? -1) + (e.key === 'ArrowDown' ? 1 : -1)))]
    if (!next) return
    if (e.shiftKey && anchor.current) {
      const a = index.get(anchor.current) ?? 0
      const b = index.get(next.sha)!
      const run = commits.slice(Math.min(a, b), Math.max(a, b) + 1).map((c) => c.sha)
      // Keep the moving end last, so the next key press carries on from it.
      setSelected(a <= b ? run : run.reverse())
    } else {
      anchor.current = next.sha
      setSelected([next.sha])
    }
    document.getElementById(`commit-${next.sha}`)?.scrollIntoView({ block: 'nearest' })
  }

  // ── drag and drop: onto a commit squashes, between commits reorders, onto a branch copies
  const zoneOf = (e: React.DragEvent): Zone => {
    const r = e.currentTarget.getBoundingClientRect()
    const y = (e.clientY - r.top) / r.height
    return y < 0.28 ? 'above' : y > 0.72 ? 'below' : 'onto'
  }
  const dropOn = (c: Commit, zone: Zone) => {
    const shas = dragged.shas
    if (!shas.length || shas.includes(c.sha)) return
    if (zone === 'onto') return squash([...shas, c.sha], c.sha)
    if (shas.length !== 1) return useApp.getState().toast('info', 'Move one commit at a time')
    const i = index.get(c.sha)!
    const after = zone === 'above' ? c.sha : commits[i + 1]?.sha
    if (after) reorder(shas[0], after)
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-[460px] shrink-0 flex-col border-r border-line bg-panel">
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search commits, authors, SHAs"
            className="h-7 min-w-0 flex-1 rounded-md border border-line bg-bg px-2.5 text-xs outline-none placeholder:text-faint focus:border-accent"
          />
          <button
            title="Compare to another branch (Ctrl+Shift+B)"
            onClick={() => {
              setComparing(!comparing)
              setOther(null)
            }}
            className={cx('flex h-7 items-center gap-1 rounded-md px-2 text-xs', comparing ? 'bg-hover text-fg' : 'text-muted hover:bg-hover hover:text-fg')}
          >
            <GitCompare size={13} /> Compare
          </button>
          <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-muted hover:text-fg">
            <input type="checkbox" checked={settings.showAllBranches} onChange={(e) => saveSettings({ showAllBranches: e.target.checked })} className="accent-[var(--accent)]" />
            All branches
          </label>
        </div>
        {comparing && (
          <CompareBar
            branches={branches}
            other={other}
            setOther={(b) => {
              setOther(b)
              if (!b) setComparing(false)
            }}
            side={side}
            setSide={setSide}
            counts={counts?.other === other ? counts : null}
          />
        )}
        <div ref={listRef} tabIndex={0} onKeyDown={onKey} className="min-h-0 flex-1 overflow-y-auto outline-none">
          {!log && (
            <div className="flex justify-center p-6">
              <Spinner />
            </div>
          )}
          {log && other && commits.length === 0 && (
            <div className="p-6 text-center text-xs text-faint">{side === 'behind' ? `${repo.branch ?? 'This branch'} already has every commit from ${other}.` : `${other} already has every commit from ${repo.branch ?? 'this branch'}.`}</div>
          )}
          {commits.map((c) => {
            const isSel = picked.some((p) => p.sha === c.sha)
            const dz = drop?.sha === c.sha ? drop.zone : null
            return (
              <div
                key={c.sha}
                id={`commit-${c.sha}`}
                draggable
                onDragStart={(e) => {
                  const shas = selected.includes(c.sha) ? ordered(selected).reverse() : [c.sha]
                  if (!selected.includes(c.sha)) setSelected([c.sha])
                  dragged.shas = shas
                  e.dataTransfer.setData(COMMIT_DRAG, JSON.stringify(shas))
                  e.dataTransfer.effectAllowed = 'copyMove'
                }}
                onDragEnd={() => {
                  dragged.shas = []
                  setDrop(null)
                }}
                onDragOver={(e) => {
                  if (!dragged.shas.length || !onBranch || dragged.shas.includes(c.sha)) return
                  e.preventDefault()
                  const zone = zoneOf(e)
                  if (drop?.sha !== c.sha || drop.zone !== zone) setDrop({ sha: c.sha, zone })
                }}
                onDragLeave={() => drop?.sha === c.sha && setDrop(null)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDrop(null)
                  dropOn(c, zoneOf(e))
                }}
                onMouseDown={(e) => e.button === 0 && click(e, c.sha)}
                onContextMenu={(e) => commitMenu(e, c)}
                style={{ height: ROW_H }}
                title={dz === 'onto' ? `Squash ${dragged.shas.length + 1} commits` : dz ? 'Move commit here' : undefined}
                className={cx(
                  'relative flex cursor-default items-center gap-1 pr-3',
                  dz === 'onto' ? 'bg-info/20 ring-2 ring-info ring-inset' : isSel ? 'bg-accent-soft' : 'hover:bg-hover'
                )}
              >
                {dz === 'above' && <span className="absolute inset-x-0 top-0 h-0.5 bg-info" />}
                {dz === 'below' && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-info" />}
                {q ? <div className="w-3" /> : <GraphCell c={c} lanes={log?.lanes ?? 1} />}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="min-w-0 truncate text-[13px]">{c.summary || <span className="text-faint italic">(no message)</span>}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-faint">
                    <span className="truncate">{c.author}</span>
                    <span>·</span>
                    <span className="shrink-0" title={fullDate(c.time)}>{timeAgo(c.time)}</span>
                    <span className="shrink-0 font-mono">{shortSha(c.sha)}</span>
                    {repo.upstream && onBranch && (index.get(c.sha) ?? 99) < repo.ahead && <ArrowUp size={10} className="shrink-0 text-accent" aria-label="Not pushed yet" />}
                  </div>
                </div>
                <RefBadges c={c} unpushed={unpushed} />
              </div>
            )
          })}
          {log?.hasMore && !q && (
            <div className="p-3">
              <Button className="w-full" size="sm" onClick={() => setLimit((l) => l + 500)}>
                Load more commits
              </Button>
            </div>
          )}
        </div>
      </div>
      <div className="min-w-0 flex-1 bg-bg">{picked.length ? <CommitDetail key={picked.map((p) => p.sha).join()} commits={picked} contiguous={contiguous} unpushed={unpushed} /> : null}</div>
      {menu.node}
    </div>
  )
}
