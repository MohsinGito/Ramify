import { memo, useEffect, useMemo, useState } from 'react'
import { Cherry, Copy, ExternalLink, GitBranchPlus, GitCommitHorizontal, History, RotateCcw, Tag, Undo2, Globe, GitBranch } from 'lucide-react'
import type { Commit, FileDiff, Log } from '@shared/types'
import { git } from '../api'
import { useApp } from '../store'
import { DiffBody, DiffHeader } from './DiffView'
import { KindBadge } from './ChangesView'
import { Avatar, Badge, Button, Empty, Spinner, useContextMenu } from './ui'
import { cx, errMsg, fullDate, laneColor, shortSha, splitPath, timeAgo } from '../util'

const LANE_W = 14
const ROW_H = 46
const MAX_LANES = 12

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

function RefBadges({ c }: { c: Commit }) {
  if (!c.refs.length) return null
  return (
    <span className="flex shrink-0 gap-1">
      {c.refs.slice(0, 3).map((r) => (
        <Badge key={r.kind + r.name} tone={r.kind === 'head' ? 'accent' : r.kind === 'tag' ? 'warn' : r.kind === 'remote' ? 'info' : 'default'}>
          {r.kind === 'tag' ? <Tag size={10} /> : r.kind === 'remote' ? <Globe size={10} /> : <GitBranch size={10} />}
          {r.name}
        </Badge>
      ))}
      {c.refs.length > 3 && <Badge>+{c.refs.length - 3}</Badge>}
    </span>
  )
}

function CommitDetail({ commit }: { commit: Commit }) {
  const { repo } = useApp()
  const [files, setFiles] = useState<FileDiff[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sel, setSel] = useState(0)

  useEffect(() => {
    if (!repo) return
    let alive = true
    setFiles(null)
    setError(null)
    setSel(0)
    git
      .commitDiff(repo.path, commit.sha)
      .then((f) => alive && setFiles(f))
      .catch((e) => alive && setError(errMsg(e)))
    return () => {
      alive = false
    }
  }, [repo?.path, commit.sha, repo])

  const adds = files?.reduce((s, f) => s + f.additions, 0) ?? 0
  const dels = files?.reduce((s, f) => s + f.deletions, 0) ?? 0
  const current = files?.[sel]

  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="shrink-0 border-b border-line bg-panel px-4 py-3">
        <div className="selectable text-[14px] leading-snug font-semibold">{commit.summary}</div>
        {commit.body && <pre className="selectable mt-2 max-h-32 overflow-y-auto font-sans text-[12.5px] whitespace-pre-wrap text-muted">{commit.body}</pre>}
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span className="flex items-center gap-1.5">
            <Avatar name={commit.author} size={18} />
            <span className="font-medium text-fg">{commit.author}</span>
          </span>
          <span title={fullDate(commit.time)}>{timeAgo(commit.time)}</span>
          <button className="flex items-center gap-1 font-mono hover:text-fg" title="Copy SHA" onClick={() => navigator.clipboard.writeText(commit.sha)}>
            <GitCommitHorizontal size={13} /> {shortSha(commit.sha)}
          </button>
          {commit.parents.length > 1 && <Badge>merge of {commit.parents.length} parents</Badge>}
          {files && (
            <span className="font-mono">
              {files.length} file{files.length !== 1 && 's'} <span className="text-add">+{adds}</span> <span className="text-del">−{dels}</span>
            </span>
          )}
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="w-[240px] shrink-0 overflow-y-auto border-r border-line bg-panel py-1">
          {!files && !error && (
            <div className="flex justify-center p-4">
              <Spinner />
            </div>
          )}
          {error && <div className="p-3 text-xs text-del">{error}</div>}
          {files?.length === 0 && <div className="p-3 text-xs text-faint">No file changes (empty or merge commit).</div>}
          {files?.map((f, i) => {
            const { dir, name } = splitPath(f.path)
            return (
              <button
                key={f.path}
                onClick={() => setSel(i)}
                title={f.path}
                className={cx('flex h-7 w-full items-center gap-2 px-3 text-left', i === sel ? 'bg-accent-soft' : 'hover:bg-hover')}
              >
                <KindBadge kind={f.status} />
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
                <DiffBody diff={current} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export function HistoryView() {
  const { repo, rev, settings, saveSettings, run, setModal } = useApp()
  const [log, setLog] = useState<Log | null>(null)
  const [limit, setLimit] = useState(300)
  const [selected, setSelected] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const menu = useContextMenu()

  useEffect(() => {
    if (!repo) return
    let alive = true
    git.log(repo.path, limit, settings.showAllBranches).then((l) => alive && setLog(l)).catch(() => alive && setLog({ commits: [], lanes: 0, hasMore: false }))
    return () => {
      alive = false
    }
  }, [repo?.path, rev, limit, settings.showAllBranches, repo])

  const commits = useMemo(() => {
    const all = log?.commits ?? []
    if (!q.trim()) return all
    const t = q.toLowerCase()
    return all.filter((c) => c.summary.toLowerCase().includes(t) || c.author.toLowerCase().includes(t) || c.sha.startsWith(t))
  }, [log, q])

  const active = commits.find((c) => c.sha === selected) ?? commits[0]
  if (!repo) return null

  if (log && log.commits.length === 0)
    return (
      <Empty icon={<History size={20} />} title="No commits yet">
        Make your first commit from the Changes tab.
      </Empty>
    )

  const commitMenu = (e: React.MouseEvent, c: Commit) => {
    const gh = repo.github
    const isHead = c.sha === repo.headSha
    menu.open(e, [
      { label: 'Copy SHA', icon: <Copy size={14} />, onClick: () => navigator.clipboard.writeText(c.sha) },
      { label: 'Copy summary', icon: <Copy size={14} />, onClick: () => navigator.clipboard.writeText(c.summary) },
      { separator: true, label: '' },
      { label: 'Create branch from here…', icon: <GitBranchPlus size={14} />, onClick: () => setModal({ kind: 'newBranch', from: c.sha }) },
      { label: 'Cherry-pick onto current branch', icon: <Cherry size={14} />, disabled: isHead, onClick: () => run('Cherry-pick', () => git.cherryPick(repo.path, c.sha), 'Commit cherry-picked') },
      { label: 'Revert this commit', icon: <Undo2 size={14} />, onClick: () => run('Revert', () => git.revert(repo.path, c.sha), 'Revert commit created') },
      ...(isHead ? [{ label: 'Undo last commit', icon: <Undo2 size={14} />, onClick: () => run('Undo commit', () => git.undo(repo.path), 'Commit undone. Changes are staged.') }] : []),
      {
        label: 'Reset branch to here…', icon: <RotateCcw size={14} />, danger: true, disabled: isHead,
        onClick: () =>
          setModal({
            kind: 'confirm',
            title: `Reset ${repo.branch ?? 'HEAD'} to ${shortSha(c.sha)}?`,
            message: 'Commits after this one are removed from the branch. Their changes are kept as uncommitted changes (mixed reset), so nothing is lost.',
            confirmLabel: 'Reset (keep changes)',
            danger: true,
            onConfirm: () => run('Reset', () => git.reset(repo.path, c.sha, 'mixed'), `Branch reset to ${shortSha(c.sha)}`)
          })
      },
      ...(gh ? [{ separator: true, label: '' }, { label: 'View on GitHub', icon: <ExternalLink size={14} />, onClick: () => window.ramify.openExternal(`https://github.com/${gh.owner}/${gh.repo}/commit/${c.sha}`) }] : [])
    ])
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
          <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-muted hover:text-fg">
            <input type="checkbox" checked={settings.showAllBranches} onChange={(e) => saveSettings({ showAllBranches: e.target.checked })} className="accent-[var(--accent)]" />
            All branches
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!log && (
            <div className="flex justify-center p-6">
              <Spinner />
            </div>
          )}
          {commits.map((c) => (
            <div
              key={c.sha}
              onClick={() => setSelected(c.sha)}
              onContextMenu={(e) => commitMenu(e, c)}
              style={{ height: ROW_H }}
              className={cx('flex cursor-default items-center gap-1 pr-3', active?.sha === c.sha ? 'bg-accent-soft' : 'hover:bg-hover')}
            >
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
                </div>
              </div>
              <RefBadges c={c} />
            </div>
          ))}
          {log?.hasMore && !q && (
            <div className="p-3">
              <Button className="w-full" size="sm" onClick={() => setLimit((l) => l + 500)}>
                Load more commits
              </Button>
            </div>
          )}
        </div>
      </div>
      <div className="min-w-0 flex-1 bg-bg">{active ? <CommitDetail key={active.sha} commit={active} /> : null}</div>
      {menu.node}
    </div>
  )
}
