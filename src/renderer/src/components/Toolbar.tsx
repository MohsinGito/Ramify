import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown, ArrowUp, ChevronDown, Cloud, Code2, ExternalLink, FolderOpen, GitBranch, GitBranchPlus, GitPullRequestArrow, Globe, GitMerge,
  RefreshCw, Search, TerminalSquare, Upload, TriangleAlert, Check, GitPullRequest, CircleCheck, CircleX, CircleDashed, Eye
} from 'lucide-react'
import type { Branch, GhCheckRun, GhPull } from '@shared/types'
import { git, github } from '../api'
import { currentPull, ghTarget, openInEditor, runAction } from '../actions'
import { branchKey, useApp } from '../store'
import { COMMIT_DRAG, dragged } from './HistoryView'
import { Avatar, Badge, Button, IconButton, Segmented, Spinner, useContextMenu } from './ui'
import { cx, timeAgo } from '../util'

function BranchRow({ id, b, active, onClick, onDrop, onHover }: { id: string; b: Branch; active: boolean; onClick(): void; onDrop(): void; onHover(): void }) {
  const [over, setOver] = useState(false)
  return (
    <button
      id={id}
      onMouseEnter={onHover}
      onClick={onClick}
      onDragOver={(e) => {
        if (!dragged.shas.length || b.head) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        onDrop()
      }}
      title={over ? `Copy to ${b.name}` : undefined}
      className={cx('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left', over ? 'bg-info/20 ring-1 ring-info' : active && 'bg-hover')}
    >
      <span className="flex w-4 justify-center">{b.head ? <Check size={14} className="text-accent" /> : b.remote ? <Globe size={13} className="text-faint" /> : <GitBranch size={13} className="text-faint" />}</span>
      <span className={cx('min-w-0 flex-1 truncate text-[13px]', b.head && 'font-semibold')}>{over ? `Copy to ${b.name}` : b.name}</span>
      {(b.ahead > 0 || b.behind > 0) && (
        <span className="font-mono text-[11px] text-faint">
          {b.ahead > 0 && `↑${b.ahead}`} {b.behind > 0 && `↓${b.behind}`}
        </span>
      )}
      <span className="text-[11px] text-faint">{timeAgo(b.time)}</span>
    </button>
  )
}

function PullList({ close }: { close(): void }) {
  const { repo, token, run } = useApp()
  const [pulls, setPulls] = useState<GhPull[] | null>(null)
  const t = ghTarget(repo)
  useEffect(() => {
    if (token && t) github.pulls(token, t.owner, t.repo, 'open').then(setPulls).catch(() => setPulls([]))
  }, [token, t?.owner, t?.repo])
  if (!repo) return null
  if (!t || !token) return <div className="p-4 text-center text-xs text-faint">Sign in to GitHub to see pull requests.</div>
  if (!pulls) return <div className="flex justify-center p-4"><Spinner /></div>
  if (!pulls.length) return <div className="p-4 text-center text-xs text-faint">No open pull requests.</div>
  return (
    <>
      {pulls.map((p) => (
        <button
          key={p.number}
          onClick={() => {
            close()
            run(`Check out #${p.number}`, () => git.checkoutPr(repo.path, p.number, token), `Checked out pull request #${p.number}`, true)
          }}
          className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-hover"
        >
          <GitPullRequest size={14} className="mt-0.5 shrink-0 text-add" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px]">{p.title}</span>
            <span className="flex items-center gap-1 text-[11px] text-faint">
              #{p.number} · <Avatar name={p.user.login} url={p.user.avatar_url} size={12} /> {p.user.login} · {timeAgo(p.updated_at)}
            </span>
          </span>
        </button>
      ))}
    </>
  )
}

function BranchPicker() {
  const { repo, rev, run, setModal, settings, branchListOpen: open, set, switchBranch, status } = useApp()
  const setOpen = (v: boolean) => set({ branchListOpen: v })
  const [tab, setTab] = useState<'branches' | 'pulls'>('branches')
  const [branches, setBranches] = useState<Branch[] | null>(null)
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open && repo) git.branches(repo.path).then(setBranches).catch(() => {})
  }, [open, repo?.path, rev])
  // Start with an empty filter each time the list opens (not when it reloads behind your typing).
  useEffect(() => {
    if (!open) return
    setQ('')
    setHi(0)
  }, [open])

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && set({ branchListOpen: false })
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open, set])

  // Default, then recently used, then the rest. Remote branches with a local twin are hidden.
  const groups = useMemo(() => {
    const list = (branches ?? []).filter((b) => b.name.toLowerCase().includes(q.toLowerCase()))
    const localNames = new Set(list.filter((b) => !b.remote).map((b) => b.name))
    const all = list.filter((b) => !b.remote || !localNames.has(b.name.replace(/^[^/]+\//, '')))
    const def = repo?.defaultBranch
    const recent = (repo && settings.recentBranches[repo.path]) || []
    const isDefault = (b: Branch) => b.name === def || (b.remote && b.name === `${repo?.remote}/${def}` && !localNames.has(def ?? ''))
    const defaults = all.filter(isDefault)
    const recents = recent.map((r) => all.find((b) => !b.remote && b.name === r.name && !isDefault(b))).filter((b): b is Branch => !!b)
    const rest = all.filter((b) => !defaults.includes(b) && !recents.includes(b))
    return [
      { title: 'Default branch', items: defaults },
      { title: 'Recent branches', items: recents },
      { title: 'Other branches', items: rest }
    ].filter((g) => g.items.length)
  }, [branches, q, repo, settings.recentBranches])
  const flat = groups.flatMap((g) => g.items)
  /** Move the highlight with the keyboard, scrolling it into view. */
  const move = (to: number) => {
    const i = Math.max(0, Math.min(to, flat.length - 1))
    setHi(i)
    document.getElementById(`branch-row-${i}`)?.scrollIntoView({ block: 'nearest' })
  }

  if (!repo) return null
  const pick = (b: Branch) => {
    setOpen(false)
    if (!b.head) switchBranch(b.name, b.remote)
  }
  const copyTo = (b: Branch) => {
    const shas = [...dragged.shas].reverse()
    setOpen(false)
    if (!shas.length || b.head) return
    const name = b.remote ? b.name.replace(/^[^/]+\//, '') : b.name
    const go = () => run(`Copy to ${name}`, () => git.cherryPick(repo.path, shas, name), `Copied ${shas.length} commit${shas.length > 1 ? 's' : ''} to ${name}`)
    if (status.length) useApp.getState().toast('info', 'Commit or stash your changes first', `Copying commits switches to ${name}.`)
    else go()
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        onDragEnter={(e) => {
          if (e.dataTransfer.types.includes(COMMIT_DRAG)) {
            setTab('branches')
            setOpen(true)
          }
        }}
        className={cx('flex h-12 min-w-[200px] items-center gap-2.5 border-r border-line px-4 text-left transition-colors hover:bg-hover', open && 'bg-hover')}
      >
        <GitBranch size={16} className="text-muted" />
        <div className="min-w-0">
          <div className="text-[11px] text-faint">{repo.detached ? 'Detached HEAD' : 'Current branch'}</div>
          <div className="max-w-[200px] truncate text-[13px] font-semibold">
            {repo.detached ? `On ${repo.headSha?.slice(0, 7)}` : repo.branch}
          </div>
        </div>
        <ChevronDown size={14} className="ml-auto text-faint" />
      </button>
      {open && (
        <div className="pop-in absolute top-[calc(100%+4px)] left-2 z-40 flex w-[380px] flex-col rounded-lg border border-line bg-panel shadow-2xl shadow-black/40">
          <div className="flex items-center border-b border-line px-2 pt-2">
            <Segmented value={tab} onChange={setTab} options={[{ value: 'branches', label: 'Branches' }, { value: 'pulls', label: 'Pull requests' }]} />
          </div>
          {tab === 'branches' ? (
            <>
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
                      if (e.key === 'ArrowDown') move(hi + 1)
                      else if (e.key === 'ArrowUp') move(hi - 1)
                      else if (e.key === 'Enter' && flat[hi]) pick(flat[hi])
                      else if (e.key === 'Escape') setOpen(false)
                    }}
                    placeholder="Filter"
                    className="h-8 w-full rounded-md border border-line bg-bg pr-2 pl-7 text-[13px] outline-none focus:border-accent"
                  />
                </div>
                <Button
                  onClick={() => {
                    setOpen(false)
                    setModal({ kind: 'newBranch' })
                  }}
                >
                  <GitBranchPlus size={14} /> New branch
                </Button>
              </div>
              <div className="max-h-[360px] overflow-y-auto p-1">
                {!branches && (
                  <div className="flex justify-center p-4">
                    <Spinner />
                  </div>
                )}
                {branches && flat.length === 0 && <div className="p-4 text-center text-xs text-faint">No branches match</div>}
                {groups.map((g) => (
                  <div key={g.title}>
                    <div className="px-2 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-faint uppercase">{g.title}</div>
                    {g.items.map((b) => (
                      <BranchRow key={(b.remote ? 'r:' : 'l:') + b.name} id={`branch-row-${flat.indexOf(b)}`} b={b} active={flat[hi] === b} onHover={() => setHi(flat.indexOf(b))} onClick={() => pick(b)} onDrop={() => copyTo(b)} />
                    ))}
                  </div>
                ))}
              </div>
              {repo.branch && (
                <div className="border-t border-line p-2">
                  <Button
                    className="w-full"
                    onClick={() => {
                      setOpen(false)
                      setModal({ kind: 'merge', mode: 'merge' })
                    }}
                  >
                    <GitMerge size={14} /> Choose a branch to merge into <b className="max-w-[140px] truncate">{repo.branch}</b>
                  </Button>
                </div>
              )}
            </>
          ) : (
            <div className="max-h-[420px] overflow-y-auto p-1">
              <PullList close={() => setOpen(false)} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function SyncButton() {
  const { repo, lastFetched, checking, checkFailed, busy, progress, run, token, setModal, rewritten, settings, confirm, push } = useApp()
  const menu = useContextMenu()
  // Redraw every minute, so "Last fetched 2 minutes ago" keeps counting.
  const [, setMinute] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setMinute((m) => m + 1), 60_000)
    return () => clearInterval(timer)
  }, [])
  if (!repo) return null
  const path = repo.path
  const remote = repo.remote ?? 'origin'
  const tags = settings.unpushedTags[path] ?? []

  const fetch = () => run('Fetch', () => git.fetch(path, token), undefined, true)
  const pull = () => run('Pull', () => git.pull(path, token), 'Pulled latest changes', true)
  const forcePush = () =>
    confirm('forcePush', {
      title: `Force push to ${remote}?`,
      danger: true,
      confirmLabel: 'Force push',
      message: `This replaces ${repo.upstream ?? 'the remote branch'} on ${remote} with your version. Commits there that you don't have are removed. It's refused if someone else pushed in the meantime.`,
      onConfirm: () => push(true)
    })

  let icon = <RefreshCw size={15} />
  let title = `Fetch ${remote}`
  let sub = checking ? 'Checking…' : checkFailed ? "Couldn't check for new commits" : lastFetched ? `Last fetched ${timeAgo(lastFetched)}` : 'Never fetched'
  let action: () => unknown = fetch
  let disabled = false
  if (!repo.remoteUrl) {
    icon = <Cloud size={15} />
    title = 'Publish repository'
    sub = 'Put it on GitHub'
    action = () => setModal({ kind: 'publish' })
  } else if (repo.detached) {
    icon = <Upload size={15} />
    title = 'Publish branch'
    sub = "Can't publish an old commit. Make a branch first."
    disabled = true
  } else if (repo.unborn) {
    sub = 'Make your first commit'
  } else if (!repo.upstream) {
    icon = <Upload size={15} />
    title = 'Publish branch'
    sub = `Put ${repo.branch} on ${remote}`
    action = () => push()
  } else if (repo.ahead > 0 && repo.behind > 0 && rewritten.includes(branchKey(repo))) {
    icon = <TriangleAlert size={15} className="text-warn" />
    title = `Force push ${remote}`
    action = forcePush
  } else if (repo.behind > 0) {
    icon = <ArrowDown size={15} />
    title = `Pull ${remote}`
    action = pull
  } else if (repo.ahead > 0 || tags.length) {
    icon = <ArrowUp size={15} />
    title = `Push ${remote}`
    sub = repo.ahead ? sub : `${tags.length} new tag${tags.length > 1 ? 's' : ''} to push`
    action = () => push()
  }

  const isBusy = busy !== null
  // Git's line, e.g. "remote: Receiving objects:  45% (33754/75008), 150.00 MiB | 6.00 MiB/s".
  const step = progress.replace(/^remote:\s*/, '').replace(/\s+/g, ' ')
  const percent = overallPercent(progress)
  return (
    <div className="flex h-12 border-r border-line">
      <button
        disabled={isBusy || disabled}
        onClick={() => action()}
        className="relative isolate flex max-w-[320px] min-w-[190px] items-center gap-2.5 px-4 text-left transition-colors hover:bg-hover disabled:opacity-60"
      >
        {isBusy && !isNaN(percent) && (
          <span className="absolute inset-y-0 left-0 -z-10 bg-accent-soft transition-[width] duration-300" style={{ width: `${percent}%` }} />
        )}
        {isBusy ? <Spinner size={15} /> : <span className="text-muted">{icon}</span>}
        <div className="min-w-0">
          <div className="truncate text-[13px] font-semibold">{isBusy ? busy : title}</div>
          <div className="truncate text-[11px] text-faint" title={isBusy ? step : undefined}>{isBusy ? step || 'Working…' : sub}</div>
        </div>
        {!isBusy && (repo.ahead > 0 || repo.behind > 0) && (
          <span className="ml-auto flex gap-1 font-mono text-[11px]">
            {repo.ahead > 0 && <Badge tone="accent">{repo.ahead}↑</Badge>}
            {repo.behind > 0 && <Badge tone="info">{repo.behind}↓</Badge>}
          </span>
        )}
      </button>
      <button
        disabled={isBusy || !repo.remoteUrl}
        title="More sync options"
        className="flex w-7 items-center justify-center text-faint hover:bg-hover hover:text-fg disabled:opacity-40"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          menu.open({ clientX: r.left - 170, clientY: r.bottom + 4, preventDefault() {} }, [
            { label: 'Fetch', icon: <RefreshCw size={14} />, onClick: fetch },
            { label: 'Pull', icon: <ArrowDown size={14} />, onClick: pull, disabled: !repo.upstream },
            { label: 'Push', icon: <ArrowUp size={14} />, onClick: () => push(), disabled: repo.detached },
            { separator: true, label: '' },
            { label: 'Force push…', icon: <TriangleAlert size={14} />, danger: true, disabled: !repo.upstream, onClick: forcePush }
          ])
        }}
      >
        <ChevronDown size={14} />
      </button>
      {menu.node}
    </div>
  )
}

/** Where each git step sits in the whole job, as [start, share] out of 100, so the bar fills once
 *  instead of restarting for every step. "remote:" steps happen on a fetch, pull or clone. */
const STEPS: [RegExp, number, number][] = [
  [/^remote: Compressing objects/, 0, 10],
  [/^Receiving objects/, 10, 70],
  [/^Resolving deltas/, 80, 20],
  [/^Compressing objects/, 0, 50],
  [/^Writing objects/, 50, 50]
]

/** How far the whole fetch, pull, push or clone is, from git's latest progress line. */
export function overallPercent(line: string): number {
  const step = STEPS.find(([re]) => re.test(line))
  const percent = Number(/(\d+)%/.exec(line)?.[1] ?? NaN)
  return step ? step[1] + (step[2] * percent) / 100 : NaN
}

/** Sum up a set of checks: how many passed, failed, are still going or were skipped. */
export function tally(runs: GhCheckRun[]) {
  const done = (r: GhCheckRun) => r.status === 'completed'
  const failed = runs.filter((r) => done(r) && ['failure', 'timed_out', 'cancelled', 'action_required', 'stale'].includes(r.conclusion ?? '')).length
  const skipped = runs.filter((r) => done(r) && ['skipped', 'neutral'].includes(r.conclusion ?? '')).length
  const pending = runs.filter((r) => !done(r)).length
  const passed = runs.length - failed - skipped - pending
  return { failed, skipped, pending, passed, state: failed ? 'failure' : pending ? 'pending' : 'success' } as const
}

export function CheckIcon({ state, size = 14 }: { state: 'failure' | 'pending' | 'success'; size?: number }) {
  if (state === 'failure') return <CircleX size={size} className="text-del" />
  if (state === 'pending') return <CircleDashed size={size} className="spin-slow text-warn" />
  return <CircleCheck size={size} className="text-add" />
}

/** The current branch's pull request and how its checks are doing, next to the branch name. */
function ChecksPill() {
  const { repo, token, rev, githubRev, setModal, settings } = useApp()
  const [pr, setPr] = useState<GhPull | null>(null)
  const [runs, setRuns] = useState<GhCheckRun[] | null>(null)
  const lastState = useRef<string | null>(null)
  const seenReviews = useRef<number | null>(null)
  const shownFor = useRef<string | null>(null)
  const t = ghTarget(repo)

  useEffect(() => {
    // Keep showing the pill while it reloads; only clear it for another branch or repo.
    const key = repo ? branchKey(repo) : null
    if (shownFor.current !== key) {
      shownFor.current = key
      setPr(null)
      setRuns(null)
      lastState.current = null
      seenReviews.current = null
    }
    if (!repo || !token || !t || !repo.branch) return
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const load = async () => {
      // When GitHub can't be reached, the pill keeps what it last showed, and looks again later.
      const answer = await currentPull(repo).then((p) => ({ p }), () => null)
      if (!alive) return
      if (!answer) return void (timer = setTimeout(load, 300_000))
      const { p } = answer
      setPr(p)
      if (!p) return
      const [checks, reviews] = await Promise.all([
        github.checks(token, t, p.head.sha).then((c) => c.check_runs, () => null),
        github.reviews(token, t, p.number).catch(() => [])
      ])
      if (!alive) return
      if (!checks) return void (timer = setTimeout(load, 300_000))
      setRuns(checks)
      const state = checks.length ? tally(checks).state : null
      const notify = useApp.getState().settings.notifications
      if (notify && lastState.current === 'pending' && state === 'failure') window.ramify.notify(`Checks failed on #${p.number}`, p.title)
      if (notify && seenReviews.current !== null && reviews.length > seenReviews.current) {
        const r = reviews[reviews.length - 1]
        window.ramify.notify(`${r.user.login} reviewed #${p.number}`, `${r.state.replace(/_/g, ' ').toLowerCase()}: ${p.title}`)
      }
      lastState.current = state
      seenReviews.current = reviews.length
      // Look again every minute while checks run, else every five.
      timer = setTimeout(load, state === 'pending' ? 60_000 : 300_000)
    }
    load()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [repo?.branch, repo?.path, token, t?.owner, t?.repo, rev, githubRev, settings.notifications])

  if (!pr) return null
  const state = runs?.length ? tally(runs).state : null
  return (
    <button
      onClick={() => setModal({ kind: 'checks' })}
      title={state ? `Checks: ${state === 'success' ? 'all passed' : state === 'failure' ? 'some failed' : 'still running'}` : 'Pull request'}
      className="my-auto ml-2 flex h-7 items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 text-xs hover:bg-hover"
    >
      {state ? <CheckIcon state={state} size={13} /> : <GitPullRequest size={13} className="text-add" />}#{pr.number}
    </button>
  )
}

export function Toolbar() {
  const { repo, user } = useApp()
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
      <ChecksPill />
      <div className="flex-1" />
      <div className="flex items-center gap-0.5 px-2">
        {gh && user && repo.branch && repo.upstream && (
          <Button size="sm" variant="ghost" onClick={() => runAction('pull-request')} title="Create or view the pull request for this branch (Ctrl+R)">
            <GitPullRequestArrow size={14} /> Pull request
          </Button>
        )}
        <IconButton title="Open in editor (Ctrl+Shift+A)" onClick={() => openInEditor(repo.path)}>
          <Code2 size={15} />
        </IconButton>
        <IconButton title="Open in terminal (Ctrl+`)" onClick={() => window.ramify.openTerminal(repo.path)}>
          <TerminalSquare size={15} />
        </IconButton>
        <IconButton title="Show in folder (Ctrl+Shift+F)" onClick={() => window.ramify.openPath(repo.path)}>
          <FolderOpen size={15} />
        </IconButton>
        {gh && (
          <IconButton title={`Open ${gh.owner}/${gh.repo} on GitHub (Ctrl+Shift+G)`} onClick={() => window.ramify.openExternal(`https://github.com/${gh.owner}/${gh.repo}`)}>
            <ExternalLink size={15} />
          </IconButton>
        )}
      </div>
    </header>
  )
}

/** Shown while a merge, rebase or cherry-pick waits on you, and while you're on an old commit. */
export function StateBanner() {
  const { repo, run, status, operation, setModal, confirm } = useApp()
  if (!repo) return null
  if (repo.detached && repo.state === 'clean')
    return (
      <div className="flex items-center gap-3 border-b border-info/30 bg-info/10 px-4 py-2 text-[13px]">
        <Eye size={15} className="text-info" />
        <span className="flex-1">You're looking at an old commit. Make a branch to keep any work you do here.</span>
        <Button size="sm" variant="primary" onClick={() => setModal({ kind: 'newBranch' })}>
          <GitBranchPlus size={13} /> Create branch here
        </Button>
      </div>
    )
  const conflicts = status.filter((f) => f.conflicted).length
  if (repo.state === 'clean' && !conflicts) return null
  const op = operation
  const what =
    repo.state === 'merge'
      ? `Merging ${op?.theirs ?? 'a branch'} into ${op?.ours ?? repo.branch ?? 'this branch'}`
      : repo.state === 'rebase'
        ? op?.interactive
          ? `Rewriting commits on ${op.theirs ?? 'this branch'}`
          : `Rebasing ${op?.theirs ?? 'this branch'} onto ${op?.ours ?? 'another branch'}`
        : repo.state === 'cherry-pick'
          ? `Copying ${op?.theirs ?? 'a commit'} onto ${op?.ours ?? repo.branch ?? 'this branch'}`
          : repo.state === 'revert'
            ? `Reverting ${op?.theirs ?? 'a commit'}`
            : repo.state === 'clean'
              ? 'Bringing changes in'
              : 'Applying patches'
  const abortable = repo.state !== 'clean' && repo.state !== 'bisect'
  return (
    <div className="flex items-center gap-3 border-b border-warn/30 bg-warn/10 px-4 py-2 text-[13px]">
      <TriangleAlert size={15} className="text-warn" />
      <span className="min-w-0 flex-1 truncate">
        <b>{what}.</b> {conflicts > 0 ? `Resolve ${conflicts} conflicted file${conflicts > 1 ? 's' : ''} to continue.` : 'All conflicts are resolved.'}
      </span>
      {conflicts > 0 && (
        <Button size="sm" onClick={() => setModal({ kind: 'conflicts' })}>View conflicts</Button>
      )}
      {abortable && (
        <>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              confirm('abort', {
                title: 'Stop and go back?',
                message: 'Everything goes back to how it was before this started. Conflicts you already resolved are lost.',
                confirmLabel: 'Abort',
                danger: true,
                onConfirm: () => run('Abort', () => git.abort(repo.path), 'Stopped. Everything is back as it was.')
              })
            }
          >
            Abort
          </Button>
          <Button size="sm" variant="primary" disabled={conflicts > 0} onClick={() => run('Continue', () => git.continueOp(repo.path), 'Done')}>
            Continue
          </Button>
        </>
      )}
    </div>
  )
}
