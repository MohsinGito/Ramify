import { useEffect, useState } from 'react'
import { CircleDot, CircleCheck, LogIn, GitPullRequest, GitPullRequestDraft, MessageSquare, Plus, RefreshCw, ArrowRightLeft, ExternalLink } from 'lucide-react'
import type { GhIssue, GhLabel, GhPull } from '@shared/types'
import { git, github } from '../api'
import { ghTarget } from '../actions'
import { useApp } from '../store'
import { CheckIcon, tally } from './Toolbar'
import { Avatar, Button, Empty, IconButton, Segmented, Spinner } from './ui'
import { errMsg, timeAgo } from '../util'

function Labels({ labels }: { labels: GhLabel[] }) {
  return (
    <>
      {labels.slice(0, 4).map((l) => (
        <span
          key={l.name}
          className="rounded-full px-1.5 py-px text-[10.5px] font-medium"
          style={{ background: `#${l.color}26`, color: `#${l.color}`, boxShadow: `inset 0 0 0 1px #${l.color}55` }}
        >
          {l.name}
        </span>
      ))}
    </>
  )
}

function useGhList<T>(loader: (token: string, owner: string, repo: string, state: string) => Promise<T[]>, state: string) {
  const { repo, token } = useApp()
  const [items, setItems] = useState<T[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const gh = ghTarget(repo)
  useEffect(() => {
    if (!gh || !token) return
    let alive = true
    setItems(null)
    setError(null)
    loader(token, gh.owner, gh.repo, state)
      .then((r) => alive && setItems(r))
      .catch((e) => alive && setError(errMsg(e)))
    return () => {
      alive = false
    }
  }, [gh?.owner, gh?.repo, token, state, tick, loader])
  return { items, error, reload: () => setTick((t) => t + 1) }
}

function GhGate({ children }: { children: React.ReactNode }) {
  const { repo, token, setModal } = useApp()
  if (!repo?.github)
    return (
      <Empty icon={<LogIn size={20} />} title="Not a GitHub repository">
        This repository has no GitHub remote.{' '}
        {!repo?.remoteUrl && (
          <button className="text-accent hover:underline" onClick={() => setModal({ kind: 'publish' })}>
            Publish it to GitHub
          </button>
        )}
      </Empty>
    )
  if (!token)
    return (
      <Empty icon={<LogIn size={20} />} title="Sign in to GitHub">
        <div className="space-y-3">
          <p>Connect your GitHub account to see pull requests and issues.</p>
          <Button variant="primary" onClick={() => setModal({ kind: 'account' })}>
            <LogIn size={14} /> Sign in
          </Button>
        </div>
      </Empty>
    )
  return <>{children}</>
}

function ListShell({ title, state, setState, onReload, onNew, newLabel, children }: {
  title: string; state: string; setState: (s: string) => void; onReload(): void; onNew(): void; newLabel: string; children: React.ReactNode
}) {
  const { repo } = useApp()
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-panel px-4">
        <span className="text-[13px] font-semibold">{title}</span>
        <span className="text-xs text-faint">{ghTarget(repo)?.owner}/{ghTarget(repo)?.repo}</span>
        <Segmented value={state} onChange={setState} options={[{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }, { value: 'all', label: 'All' }]} />
        <div className="flex-1" />
        <IconButton title="Refresh" onClick={onReload}>
          <RefreshCw size={14} />
        </IconButton>
        <Button variant="primary" onClick={onNew}>
          <Plus size={14} /> {newLabel}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  )
}

export function PullsView() {
  return (
    <GhGate>
      <PullsList />
    </GhGate>
  )
}

/** How a pull request's checks are doing, loaded when its row shows. */
function PullChecks({ sha }: { sha: string }) {
  const { repo, token } = useApp()
  const [state, setState] = useState<'failure' | 'pending' | 'success' | null>(null)
  const t = ghTarget(repo)
  useEffect(() => {
    if (token && t) github.checks(token, t, sha).then((c) => setState(c.check_runs.length ? tally(c.check_runs).state : null)).catch(() => {})
  }, [token, t?.owner, t?.repo, sha])
  return state ? <span title={`Checks: ${state === 'success' ? 'passed' : state === 'failure' ? 'failed' : 'running'}`}><CheckIcon state={state} size={13} /></span> : null
}

function PullsList() {
  const { repo, run, token, setModal } = useApp()
  const [state, setState] = useState('open')
  const { items, error, reload } = useGhList<GhPull>(github.pulls, state)
  return (
    <ListShell title="Pull requests" state={state} setState={setState} onReload={reload} onNew={() => setModal({ kind: 'createPr' })} newLabel="New pull request">
      {!items && !error && <div className="flex justify-center p-6"><Spinner /></div>}
      {error && <div className="p-4 text-[13px] text-del">{error}</div>}
      {items?.length === 0 && <Empty icon={<GitPullRequest size={20} />} title={`No ${state === 'all' ? '' : state} pull requests`} />}
      {items?.map((p) => {
        const Icon = p.draft ? GitPullRequestDraft : p.state === 'open' ? GitPullRequest : CircleCheck
        return (
          <div key={p.number} className="group flex items-start gap-3 border-b border-line/60 px-4 py-2.5 hover:bg-hover">
            <Icon size={16} className={p.draft ? 'mt-0.5 text-faint' : p.state === 'open' ? 'mt-0.5 text-add' : 'mt-0.5 text-[#a371f7]'} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <button className="text-left text-[13px] font-medium hover:text-accent" onClick={() => window.ramify.openExternal(p.html_url)}>{p.title}</button>
                {p.state === 'open' && <PullChecks sha={p.head.sha} />}
                <Labels labels={p.labels} />
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-faint">
                <span>#{p.number}</span>·<Avatar name={p.user.login} url={p.user.avatar_url} size={14} />
                <span>{p.user.login}</span>·<span>{timeAgo(p.updated_at)}</span>·
                <span className="font-mono">{p.head.ref} → {p.base.ref}</span>
              </div>
            </div>
            <div className="hidden gap-1 group-hover:flex">
              {p.state === 'open' && repo && (
                <Button size="sm" onClick={() => run(`Check out #${p.number}`, () => git.checkoutPr(repo.path, p.number, token), `Checked out PR #${p.number}`)}>
                  <ArrowRightLeft size={13} /> Check out
                </Button>
              )}
              <IconButton title="Open on GitHub" onClick={() => window.ramify.openExternal(p.html_url)}>
                <ExternalLink size={14} />
              </IconButton>
            </div>
          </div>
        )
      })}
    </ListShell>
  )
}

export function IssuesView() {
  return (
    <GhGate>
      <IssuesList />
    </GhGate>
  )
}

function IssuesList() {
  const { setModal } = useApp()
  const [state, setState] = useState('open')
  const { items, error, reload } = useGhList<GhIssue>(github.issues, state)
  return (
    <ListShell title="Issues" state={state} setState={setState} onReload={reload} onNew={() => setModal({ kind: 'newIssue' })} newLabel="New issue">
      {!items && !error && <div className="flex justify-center p-6"><Spinner /></div>}
      {error && <div className="p-4 text-[13px] text-del">{error}</div>}
      {items?.length === 0 && <Empty icon={<CircleDot size={20} />} title={`No ${state === 'all' ? '' : state} issues`} />}
      {items?.map((i) => (
        <div key={i.number} className="flex items-start gap-3 border-b border-line/60 px-4 py-2.5 hover:bg-hover">
          {i.state === 'open' ? <CircleDot size={16} className="mt-0.5 text-add" /> : <CircleCheck size={16} className="mt-0.5 text-[#a371f7]" />}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <button className="text-left text-[13px] font-medium hover:text-accent" onClick={() => window.ramify.openExternal(i.html_url)}>{i.title}</button>
              <Labels labels={i.labels} />
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-faint">
              <span>#{i.number}</span>·<span>{i.user.login}</span>·<span>{timeAgo(i.created_at)}</span>
            </div>
          </div>
          {i.comments > 0 && (
            <span className="flex items-center gap-1 text-[11px] text-faint">
              <MessageSquare size={12} /> {i.comments}
            </span>
          )}
        </div>
      ))}
    </ListShell>
  )
}
