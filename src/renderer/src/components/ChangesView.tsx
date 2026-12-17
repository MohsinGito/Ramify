import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Archive, ArrowDown, ArrowUp, Code2, Copy, ExternalLink, EyeOff, FileCode2, FolderOpen, GitCommitHorizontal, GitPullRequestArrow, Search,
  Settings2, ShieldAlert, SquareArrowRight, SquareDot, SquareMinus, SquarePlus, TriangleAlert, Undo2, Upload, UserPlus, X, Cloud
} from 'lucide-react'
import type { ChangeKind, FileDiff, FileStatus, Identity, Stash } from '@shared/types'
import { git, github } from '../api'
import { currentPull, ghTarget, openInEditor, runAction } from '../actions'
import { useApp, type LeftOut } from '../store'
import { DiffPane, lineKey, useDiffView, type Picking } from './DiffView'
import { Avatar, Button, Checkbox, Empty, IconButton, Keys, Textarea, useContextMenu, type MenuItem } from './ui'
import { cx, errMsg, same, splitPath, timeAgo } from '../util'

const ICON: Record<ChangeKind, { icon: typeof SquarePlus; cls: string; label: string }> = {
  added: { icon: SquarePlus, cls: 'text-add', label: 'New' },
  untracked: { icon: SquarePlus, cls: 'text-add', label: 'New' },
  modified: { icon: SquareDot, cls: 'text-warn', label: 'Changed' },
  deleted: { icon: SquareMinus, cls: 'text-del', label: 'Deleted' },
  renamed: { icon: SquareArrowRight, cls: 'text-info', label: 'Renamed' },
  copied: { icon: SquareArrowRight, cls: 'text-info', label: 'Copied' },
  typechange: { icon: SquareDot, cls: 'text-info', label: 'Type changed' }
}

/** Green plus for new, yellow dot for changed, red minus for deleted. */
export function StatusIcon({ kind, conflicted }: { kind: ChangeKind | null; conflicted?: boolean }) {
  if (conflicted) return <TriangleAlert size={15} className="shrink-0 text-warn" aria-label="Has conflicts" />
  const k = ICON[kind ?? 'modified']
  const Icon = k.icon
  return <Icon size={15} className={cx('shrink-0', k.cls)} aria-label={k.label}><title>{k.label}</title></Icon>
}

/** What a file looks like in the list: its strongest change. */
const kindOf = (f: FileStatus): ChangeKind => {
  const k = [f.unstaged, f.staged].filter(Boolean) as ChangeKind[]
  return k.find((x) => x === 'deleted') ?? k.find((x) => x === 'untracked' || x === 'added') ?? k[0] ?? 'modified'
}
const tickOf = (f: FileStatus, leftOut: LeftOut): 'on' | 'off' | 'some' => (!leftOut[f.path] ? 'on' : leftOut[f.path] === true ? 'off' : 'some')
const pathsOf = (f: FileStatus) => [f.path, ...(f.oldPath ? [f.oldPath] : [])]

/**
 * A name for each changed line of a file, by its line key. The name is the line's text and which
 * of the lines with that text it is, so it still fits when the file changes somewhere else.
 */
function lineNames(diff: FileDiff): Map<string, string> {
  const seen = new Map<string, number>()
  const names = new Map<string, string>()
  for (const l of diff.hunks.flatMap((h) => h.lines)) {
    if (l.kind !== 'add' && l.kind !== 'del') continue
    const text = (l.kind === 'add' ? '+' : '-') + l.text
    const nth = seen.get(text) ?? 0
    seen.set(text, nth + 1)
    names.set(lineKey(l), `${text}\n${nth}`)
  }
  return names
}

/** Tell Git what's ticked, as GitHub Desktop does: only now, right before the commit. */
async function stageTicked(path: string, files: FileStatus[], leftOut: LeftOut) {
  await git.unstageAll(path)
  await git.stage(path, files.filter((f) => !leftOut[f.path]).flatMap(pathsOf))
  for (const f of files) {
    const out = leftOut[f.path]
    if (!out || out === true) continue
    const diff = await git.fileDiff(path, f.path, { ignoreWhitespace: false, context: 0 })
    if (f.oldPath) await git.stage(path, [f.oldPath])
    await git.setLines(path, f.path, diff ? [...lineNames(diff)].filter(([, name]) => !out.includes(name)).map(([key]) => key) : [])
  }
}

/** "src/…/deep/file.ts": the folder is shortened in the middle when long, the name never is. */
function PathLabel({ path, struck }: { path: string; struck?: boolean }) {
  const { dir, name } = splitPath(path)
  const short = dir.length > 42 ? `${dir.slice(0, 18)}…${dir.slice(-20)}` : dir
  return (
    <span className="flex min-w-0 flex-1 text-[12.5px]">
      <span className="min-w-0 truncate text-faint">{short}</span>
      <span className={cx('max-w-full shrink-0 truncate text-fg', struck && 'line-through opacity-70')}>{name}</span>
    </span>
  )
}

// ─── Commit box ─────────────────────────────────────────────────────────────

interface CoAuthor { login: string; name: string; email: string }

function useContributors(open: boolean) {
  const { repo, token } = useApp()
  const [list, setList] = useState<{ login: string; id: number }[]>([])
  useEffect(() => {
    const gh = repo?.github
    if (!open || !gh || !token) return
    github.contributors(token, gh).then(setList).catch(() => setList([]))
  }, [open, repo?.github?.owner, repo?.github?.repo, token])
  return list
}

function CoAuthors({ value, onChange }: { value: CoAuthor[]; onChange(v: CoAuthor[]): void }) {
  const { token } = useApp()
  const contributors = useContributors(true)
  const [q, setQ] = useState('')
  const [error, setError] = useState<string | null>(null)
  const matches = q.trim() ? contributors.filter((c) => c.login.toLowerCase().includes(q.trim().toLowerCase()) && !value.some((v) => v.login === c.login)).slice(0, 5) : []
  const add = async (login: string) => {
    setError(null)
    const known = contributors.find((c) => c.login.toLowerCase() === login.toLowerCase())
    try {
      const u = known ?? (token ? await github.userByLogin(token, login) : null)
      if (!u) throw new Error('Sign in to GitHub to add co-authors by username.')
      const full = token && !known ? (u as { name?: string | null }).name : null
      onChange([...value, { login: u.login, name: full || u.login, email: `${u.id}+${u.login}@users.noreply.github.com` }])
      setQ('')
    } catch (e) {
      setError(errMsg(e).replace(/^GitHub: Not Found$/, `No GitHub user called ${login}`))
    }
  }
  return (
    <div className="mt-2 rounded-md border border-line bg-bg p-1.5">
      <div className="flex flex-wrap items-center gap-1">
        {value.map((c) => (
          <span key={c.login} className="flex items-center gap-1 rounded bg-raised px-1.5 py-0.5 text-[11px]">
            @{c.login}
            <button className="text-faint hover:text-fg" onClick={() => onChange(value.filter((v) => v !== c))} aria-label={`Remove ${c.login}`}><X size={11} /></button>
          </span>
        ))}
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value.replace(/^@/, ''))}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ',') && q.trim()) {
              e.preventDefault()
              add(matches[0]?.login ?? q.trim())
            }
          }}
          placeholder={value.length ? '' : 'Co-authors: type GitHub usernames'}
          className="h-6 min-w-[120px] flex-1 bg-transparent px-1 text-xs outline-none placeholder:text-faint"
        />
      </div>
      {matches.length > 0 && (
        <div className="mt-1 border-t border-line pt-1">
          {matches.map((m) => (
            <button key={m.login} onClick={() => add(m.login)} className="block w-full rounded px-1.5 py-0.5 text-left text-xs hover:bg-hover">@{m.login}</button>
          ))}
        </div>
      )}
      {error && <div className="px-1 pt-1 text-[11px] text-del">{error}</div>}
    </div>
  )
}

function CommitBox({ files }: { files: FileStatus[] }) {
  const { repo, run, setModal, user, token, amendNext, focusSummary, set, markRewritten, modal, leftOut, setLeftOut } = useApp()
  const [summary, setSummary] = useState('')
  const [body, setBody] = useState('')
  const [amend, setAmend] = useState(false)
  const [noVerify, setNoVerify] = useState(false)
  const [coAuthors, setCoAuthors] = useState<CoAuthor[] | null>(null)
  const [identity, setIdentity] = useState<Identity | null>(null)
  const [who, setWho] = useState(false)
  const [last, setLast] = useState<{ sha: string; summary: string; body: string; coAuthors: CoAuthor[] | null; time: number } | null>(null)
  const [failure, setFailure] = useState<{ text: string; hooks: boolean } | null>(null)
  const [committing, setCommitting] = useState(false)
  // The guard against a second press, which can land before the screen has redrawn.
  const inFlight = useRef(false)
  const [protectedBranch, setProtectedBranch] = useState(false)
  const summaryRef = useRef<HTMLInputElement>(null)
  const gear = useContextMenu()
  // What was typed before "Amend" swapped in the last commit's message, to give back afterwards.
  const typed = useRef({ summary, body })
  if (!amend) typed.current = { summary, body }

  // The name and email can change in the settings windows, so look again when one closes.
  const modalOpen = !!modal
  useEffect(() => {
    if (repo) git.identity(repo.path).then(setIdentity).catch(() => setIdentity(null))
  }, [repo?.path, modalOpen])

  // Keep drafts per repo so switching repos doesn't lose a message.
  const draftKey = repo ? `ramify:draft:${repo.path}` : ''
  useEffect(() => {
    if (!draftKey) return
    const d = JSON.parse(localStorage.getItem(draftKey) ?? '{}')
    setSummary(d.summary ?? '')
    setBody(d.body ?? '')
    setAmend(false)
    setLast(null)
    setFailure(null)
  }, [draftKey])
  useEffect(() => {
    if (draftKey && !amend) localStorage.setItem(draftKey, JSON.stringify({ summary, body }))
  }, [draftKey, summary, body, amend])

  useEffect(() => {
    if (focusSummary) summaryRef.current?.focus()
  }, [focusSummary])

  const startAmend = useCallback(async () => {
    if (!repo) return
    setAmend(true)
    const msg = await git.lastMessage(repo.path).catch(() => null)
    if (msg) {
      const [s, ...rest] = msg.split('\n')
      setSummary(s)
      setBody(rest.join('\n').trim())
    }
    summaryRef.current?.focus()
  }, [repo])
  const stopAmend = () => {
    setAmend(false)
    setSummary(typed.current.summary)
    setBody(typed.current.body)
  }
  useEffect(() => {
    if (amendNext) {
      set({ amendNext: false })
      startAmend()
    }
  }, [amendNext, set, startAmend])

  // Is this branch protected on GitHub? Asked once per branch.
  const gh = repo?.github
  useEffect(() => {
    setProtectedBranch(false)
    if (!gh || !token || !repo?.branch || repo.unborn) return
    github.branch(token, gh, repo.branch).then((b) => setProtectedBranch(!!b.protected)).catch(() => {})
  }, [gh?.owner, gh?.repo, token, repo?.branch, repo?.unborn])

  if (!repo) return null
  const ticked = files.filter((f) => !f.conflicted && leftOut[f.path] !== true)
  const missingIdentity = identity && (!identity.name || !identity.email)
  const canCommit = (summary.trim().length > 0 || amend) && (ticked.length > 0 || amend) && !missingIdentity
  const one = ticked.length === 1 ? ticked[0] : null
  const kind = one && kindOf(one)
  const hint = one ? `${kind === 'added' || kind === 'untracked' ? 'Create' : kind === 'deleted' ? 'Delete' : 'Update'} ${splitPath(one.path).name}` : ''

  const commit = async (skipHooks = noVerify) => {
    if (inFlight.current || (!canCommit && !(amend && skipHooks))) return
    inFlight.current = true
    const trailers = (coAuthors ?? []).map((c) => `Co-authored-by: ${c.name} <${c.email}>`).join('\n')
    const text = [body.trim(), trailers].filter(Boolean).join('\n\n')
    const message = text ? `${summary.trim()}\n\n${text}` : summary.trim()
    const wasPushed = amend && !!repo.upstream && repo.ahead === 0
    let failed: string | null = null
    setFailure(null)
    setCommitting(true)
    const sha = await run(amend ? 'Amend commit' : 'Commit', async () => {
      try {
        await stageTicked(repo.path, ticked, leftOut)
        return await git.commit(repo.path, message, amend, skipHooks)
      } catch (e) {
        failed = errMsg(e)
        return null
      }
    })
    inFlight.current = false
    setCommitting(false)
    if (failed) {
      // "Commit anyway" only helps when the repository has its own commit checks (hooks) to skip.
      setFailure({ text: failed, hooks: !skipHooks && (await git.hasCommitHooks(repo.path).catch(() => false)) })
      return
    }
    if (sha) {
      // The lines that were left out are all that's left of their files, so those stay unticked.
      setLeftOut(ticked.filter((f) => leftOut[f.path]).map((f) => f.path), true)
      if (wasPushed) markRewritten()
      setLast({ sha, summary: summary.trim(), body: body.trim(), coAuthors, time: Date.now() / 1000 })
      // After an amend, the message that was being written before comes back.
      setSummary(amend ? typed.current.summary : '')
      setBody(amend ? typed.current.body : '')
      setAmend(false)
      setCoAuthors(null)
      summaryRef.current?.focus()
    }
  }

  const branch = repo.branch ?? 'HEAD'
  const showUndo = last && repo.headSha === last.sha && !(repo.upstream && repo.ahead === 0)
  const name = identity?.name ?? user?.name ?? user?.login ?? '?'
  return (
    <div className="shrink-0 border-t border-line bg-panel p-3">
      {missingIdentity && (
        <button onClick={() => setModal({ kind: 'settings', section: 'git' })} className="mb-2 w-full rounded-md border border-warn/30 bg-warn/10 px-2.5 py-1.5 text-left text-xs text-warn">
          Set your Git name and email before committing →
        </button>
      )}
      <div className="flex items-center gap-2">
        <div className="relative">
          <button onClick={() => setWho(!who)} title="Who you're committing as" className="flex rounded-full">
            <Avatar name={name} url={user && identity?.email && user.login ? user.avatar_url : undefined} size={26} />
          </button>
          {who && (
            <div className="pop-in absolute bottom-[calc(100%+6px)] left-0 z-30 w-64 rounded-lg border border-line bg-panel p-3 shadow-xl shadow-black/30" onMouseLeave={() => setWho(false)}>
              <div className="text-xs text-muted">Committing as</div>
              <div className="mt-0.5 truncate text-[13px] font-semibold">{identity?.name ?? 'No name set'}</div>
              <div className="truncate text-xs text-muted">{identity?.email ?? 'No email set'}</div>
              {identity?.local && <div className="mt-1 text-[11px] text-faint">Set just for this repository</div>}
              <Button size="sm" className="mt-2" onClick={() => { setWho(false); setModal(identity?.local ? { kind: 'repoSettings' } : { kind: 'settings', section: 'git' }) }}>Edit</Button>
            </div>
          )}
        </div>
        <div className="relative flex-1">
          <input
            ref={summaryRef}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') commit()
              else if (e.key === 'Tab' && !e.shiftKey && !summary && hint) {
                e.preventDefault()
                setSummary(hint)
              }
            }}
            placeholder={amend ? 'Amend commit summary' : hint ? `${hint} (Tab to use)` : 'Summary (required)'}
            spellCheck={false}
            className="h-8 w-full rounded-md border border-line bg-bg pr-10 pl-2.5 text-[13px] font-medium outline-none placeholder:font-normal placeholder:text-faint focus:border-accent"
          />
          <span className={cx('pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 font-mono text-[10px]', summary.length > 72 ? 'text-warn' : 'text-faint')}>
            {summary.length > 50 ? 72 - summary.length : ''}
          </span>
        </div>
      </div>
      <div className="relative mt-2">
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === 'Enter' && commit()}
          placeholder="Description"
          rows={3}
          className="pr-8"
        />
        <IconButton
          title={coAuthors ? 'Remove co-authors' : 'Add co-authors'}
          active={!!coAuthors}
          className="absolute right-1 bottom-1.5 h-6 w-6"
          onClick={() => setCoAuthors(coAuthors ? null : [])}
        >
          <UserPlus size={13} />
        </IconButton>
      </div>
      {coAuthors && <CoAuthors value={coAuthors} onChange={setCoAuthors} />}
      <div className="mt-2 flex items-center gap-2">
        <label className={cx('flex cursor-pointer items-center gap-1.5 text-xs', repo.unborn ? 'opacity-40' : 'text-muted hover:text-fg')}>
          <input type="checkbox" disabled={repo.unborn} checked={amend} onChange={() => (amend ? stopAmend() : startAmend())} className="accent-[var(--accent)]" />
          Amend last commit
        </label>
        {noVerify && <span className="rounded bg-warn/12 px-1.5 text-[11px] text-warn">Skipping hooks</span>}
        <div className="flex-1" />
        <IconButton
          title="Commit options"
          className="h-6 w-6"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            const items: MenuItem[] = [{ label: noVerify ? '✓ Skip commit hooks' : 'Skip commit hooks', onClick: () => setNoVerify(!noVerify) }]
            gear.open({ clientX: r.left - 160, clientY: r.top - 50, preventDefault() {} }, items)
          }}
        >
          <Settings2 size={13} />
        </IconButton>
      </div>
      {protectedBranch && !amend && (
        <div className="mt-2 flex items-start gap-2 rounded-md border border-warn/30 bg-warn/10 px-2.5 py-1.5 text-xs">
          <ShieldAlert size={14} className="mt-px shrink-0 text-warn" />
          <span>
            <b>{branch}</b> is protected on GitHub, so pushing to it may be refused.{' '}
            <button className="font-medium text-accent hover:underline" onClick={() => setModal({ kind: 'newBranch' })}>Switch to a new branch</button>
          </span>
        </div>
      )}
      {failure && (
        <div className="mt-2 rounded-md border border-del/30 bg-del/10 p-2 text-xs">
          <div className="mb-1 font-medium text-del">The commit didn't go through</div>
          <pre className="selectable max-h-28 overflow-y-auto font-mono text-[11px] whitespace-pre-wrap text-muted">{failure.text}</pre>
          <div className="mt-2 flex gap-2">
            {failure.hooks && <Button size="sm" onClick={() => commit(true)}>Commit anyway</Button>}
            <Button size="sm" variant="ghost" onClick={() => setFailure(null)}>Dismiss</Button>
          </div>
          {failure.hooks && <div className="mt-1 text-[11px] text-faint">"Commit anyway" skips your commit hooks this once.</div>}
        </div>
      )}
      <Button variant="primary" className="mt-2 w-full" loading={committing} disabled={!canCommit} onClick={() => commit()}>
        {amend ? (
          <>Amend last commit</>
        ) : (
          <>
            Commit {ticked.length ? `${ticked.length} file${ticked.length > 1 ? 's' : ''} ` : ''}to<span className="max-w-[140px] truncate font-semibold">{branch}</span>
          </>
        )}
      </Button>
      {showUndo && (
        <div className="mt-2 flex items-center gap-2 rounded-md bg-accent-soft px-2.5 py-1.5 text-xs">
          <GitCommitHorizontal size={14} className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate">
            Committed {timeAgo(last.time)} · <span className="font-medium">{last.summary}</span>
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={async () => {
              const undone = await run('Undo commit', () => git.undo(repo.path), 'Commit undone. Your changes are back, ready to commit.')
              if (undone === undefined) return
              setSummary(last.summary)
              setBody(last.body)
              setCoAuthors(last.coAuthors)
              setLast(null)
            }}
          >
            <Undo2 size={12} /> Undo
          </Button>
        </div>
      )}
      {gear.node}
    </div>
  )
}

// ─── Stashed changes and next steps ─────────────────────────────────────────

function StashedRow() {
  const { repo, rev, setModal, setView } = useApp()
  const [stashes, setStashes] = useState<Stash[]>([])
  useEffect(() => {
    if (repo) git.stashes(repo.path).then(setStashes).catch(() => {})
  }, [repo?.path, rev])
  const here = stashes.filter((s) => s.branch === repo?.branch)
  if (!here.length) return null
  return (
    <button
      onClick={() => (here.length === 1 ? setModal({ kind: 'stash', index: here[0].index }) : setView('stashes'))}
      className="flex w-full shrink-0 items-center gap-2 border-t border-line bg-panel px-3 py-2 text-left text-[13px] hover:bg-hover"
    >
      <Archive size={14} className="text-accent" />
      <span className="flex-1">Stashed changes{here.length > 1 && ` (${here.length})`}</span>
      <span className="text-[11px] text-faint">{timeAgo(here[0].time)}</span>
    </button>
  )
}

function Card({ title, sub, keys, action, onClick, main, icon }: { title: string; sub: string; keys?: string; action: string; onClick(): void; main?: boolean; icon: React.ReactNode }) {
  return (
    <div className={cx('flex items-center gap-4 rounded-xl border p-4', main ? 'border-accent/50 bg-accent-soft' : 'border-line bg-panel')}>
      <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', main ? 'bg-accent text-accent-fg' : 'bg-raised text-muted')}>{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold">{title}</div>
        <div className="text-xs text-muted">{sub}</div>
        {keys && <div className="mt-1.5"><Keys keys={keys} /></div>}
      </div>
      <Button variant={main ? 'primary' : 'default'} onClick={onClick}>{action}</Button>
    </div>
  )
}

/** "No local changes": cards for what to do next, the most useful one first. */
function NextSteps() {
  const { repo, token, setModal, rev, githubRev } = useApp()
  const [pr, setPr] = useState<{ branch: string; has: boolean } | null>(null)
  const branch = repo?.branch
  useEffect(() => {
    // When GitHub can't be reached, the last answer stays.
    if (repo?.github && token && branch) currentPull(repo).then((p) => setPr({ branch, has: !!p })).catch(() => {})
  }, [repo?.path, branch, token, rev, githubRev])
  const hasPr = pr && pr.branch === branch ? pr.has : null
  if (!repo) return null
  const remote = repo.remote ?? 'origin'
  const t = ghTarget(repo)
  let main: React.ReactNode = null
  if (!repo.remoteUrl)
    main = <Card main icon={<Cloud size={17} />} title="Publish your repository to GitHub" sub="It's only on this computer. Publish it to back it up and share it." action="Publish repository" onClick={() => setModal({ kind: 'publish' })} />
  else if (repo.branch && !repo.upstream && !repo.unborn)
    main = <Card main icon={<Upload size={17} />} title="Publish your branch" sub={`${repo.branch} is only on this computer. Publish it so others can see it.`} keys="Ctrl P" action="Publish branch" onClick={() => runAction('push')} />
  else if (repo.behind > 0)
    main = <Card main icon={<ArrowDown size={17} />} title={`Pull ${repo.behind} commit${repo.behind > 1 ? 's' : ''} from ${remote}`} sub="Your branch is behind. Bring in the latest work." keys="Ctrl Shift P" action={`Pull ${remote}`} onClick={() => runAction('pull')} />
  else if (repo.ahead > 0)
    main = <Card main icon={<ArrowUp size={17} />} title={`Push ${repo.ahead} commit${repo.ahead > 1 ? 's' : ''} to ${remote}`} sub="You have commits that are only on this computer." keys="Ctrl P" action={`Push ${remote}`} onClick={() => runAction('push')} />
  else if (t && repo.branch && repo.branch !== repo.defaultBranch && repo.upstream && hasPr !== null)
    main = hasPr ? (
      <Card main icon={<GitPullRequestArrow size={17} />} title="See your pull request" sub={`There's an open pull request for ${repo.branch}.`} keys="Ctrl R" action="View pull request" onClick={() => runAction('pull-request')} />
    ) : (
      <Card main icon={<GitPullRequestArrow size={17} />} title="Create a pull request from your branch" sub={`Ask to merge ${repo.branch} into ${repo.defaultBranch ?? 'the default branch'}.`} keys="Ctrl R" action="Preview pull request" onClick={() => setModal({ kind: 'createPr' })} />
    )
  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="mx-auto max-w-[620px]">
        <h2 className="text-xl font-semibold">No local changes</h2>
        <p className="mt-1 mb-5 text-[13px] text-muted">Nothing in this repository is waiting to be committed. Here's what you can do next.</p>
        <div className="grid gap-2.5">
          {main}
          <Card icon={<Code2 size={17} />} title="Open the repository in your editor" sub="Edit files, and they'll show up here." keys="Ctrl Shift A" action="Open in editor" onClick={() => openInEditor(repo.path)} />
          <Card icon={<FolderOpen size={17} />} title="See the files in your file manager" sub={repo.path} keys="Ctrl Shift F" action="Show in folder" onClick={() => window.ramify.openPath(repo.path)} />
          {repo.github && <Card icon={<ExternalLink size={17} />} title="Open the repository on GitHub" sub={`${repo.github.owner}/${repo.github.repo}`} keys="Ctrl Shift G" action="View on GitHub" onClick={() => runAction('view-github')} />}
        </div>
      </div>
    </div>
  )
}

// ─── The screen ─────────────────────────────────────────────────────────────

export function ChangesView() {
  const { repo, status, selected, focus, setSelection, run, tick, leftOut, setLeftOut } = useApp()
  const [diff, setDiff] = useState<FileDiff | null>(null)
  const [loading, setLoading] = useState(false)
  const [filter, setFilter] = useState('')
  const anchor = useRef<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const menu = useContextMenu()
  const { view, expand, expandAll } = useDiffView(focus)

  // Conflicts first, then everything else by path; each file once.
  const files = useMemo(() => [...status.filter((f) => f.conflicted), ...status.filter((f) => !f.conflicted)], [status])
  const rows = useMemo(() => (filter.trim() ? files.filter((f) => f.path.toLowerCase().includes(filter.trim().toLowerCase())) : files), [files, filter])
  const byPath = useMemo(() => new Map(files.map((f) => [f.path, f])), [files])

  // Show the first file when nothing is picked, so the diff pane isn't empty.
  useEffect(() => {
    if (!focus && rows[0]) setSelection([rows[0].path], rows[0].path)
  }, [focus, rows, setSelection])

  const focused = focus ? byPath.get(focus) : undefined
  // Read the file again after every refresh. The diff on screen stays until the new one arrives, and
  // stays the very same one when nothing changed, so nothing flashes.
  useEffect(() => {
    if (!repo || !focus) {
      setDiff(null)
      return
    }
    let alive = true
    setLoading(true)
    git
      .fileDiff(repo.path, focus, view)
      .then((d) => alive && setDiff((old) => (same(old, d) ? old : d)))
      .catch(() => alive && setDiff(null))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [repo?.path, focus, view.context, view.ignoreWhitespace, tick])

  const setTicked = (list: FileStatus[], on: boolean) => setLeftOut(list.filter((f) => !f.conflicted).map((f) => f.path), on ? null : true)

  const names = useMemo(() => (diff ? lineNames(diff) : new Map<string, string>()), [diff])
  // Only once the diff on screen is this file's: picking lines in another file's diff would pick the wrong ones.
  // Not while whitespace is hidden either: the lines on screen aren't all the lines that changed.
  const picking: Picking | undefined =
    repo && focused && !focused.conflicted && diff && diff.path === focused.path && names.size && !view.ignoreWhitespace
      ? {
          picked: (key) => {
            const out = leftOut[focused.path]
            return out !== true && !out?.includes(names.get(key)!)
          },
          toggle: (keys, on) => {
            const all = [...names.values()]
            const out = leftOut[focused.path]
            const off = new Set(out === true ? all : out)
            for (const k of keys) {
              if (on) off.delete(names.get(k)!)
              else off.add(names.get(k)!)
            }
            // Names of lines that are gone drop out here.
            const now = all.filter((n) => off.has(n))
            setLeftOut([focused.path], now.length === 0 ? null : now.length === all.length ? true : now)
          },
          discard: (keys, what) =>
            useApp.getState().confirm('discard', {
              title: `Discard ${what}?`,
              message: `The change is removed from ${splitPath(focused.path).name}. A copy of the file goes to the Trash first.`,
              confirmLabel: 'Discard',
              danger: true,
              onConfirm: () =>
                run('Discard lines', async () => {
                  await window.ramify.trashCopies(repo.path, [focused.path])
                  await git.discardLines(repo.path, focused.path, keys)
                })
            })
        }
      : undefined

  if (!repo) return null

  // ── selection: click, Shift-click, Ctrl/Cmd-click, arrows, Ctrl/Cmd+A, Space
  const order = rows.map((f) => f.path)
  const rangeTo = (p: string) => {
    const a = order.indexOf(anchor.current ?? p)
    const b = order.indexOf(p)
    return order.slice(Math.min(a, b), Math.max(a, b) + 1)
  }
  const click = (e: React.MouseEvent, p: string) => {
    listRef.current?.focus()
    if (e.shiftKey && anchor.current) return setSelection(rangeTo(p), p)
    if (e.ctrlKey || e.metaKey) {
      anchor.current = p
      return setSelection(selected.includes(p) ? selected.filter((x) => x !== p) : [...selected, p], p)
    }
    anchor.current = p
    setSelection([p], p)
  }
  const onKey = (e: React.KeyboardEvent) => {
    const i = focus ? order.indexOf(focus) : -1
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = order[Math.max(0, Math.min(order.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]
      if (!next) return
      if (e.shiftKey) setSelection(rangeTo(next), next)
      else {
        anchor.current = next
        setSelection([next], next)
      }
      document.getElementById(`row-${next}`)?.scrollIntoView({ block: 'nearest' })
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault()
      setSelection(order, focus)
    } else if (e.key === ' ') {
      e.preventDefault()
      const list = selected.map((p) => byPath.get(p)).filter((f): f is FileStatus => !!f && !f.conflicted)
      setTicked(list, !list.every((f) => tickOf(f, leftOut) === 'on'))
    }
  }

  const fileMenu = (e: React.MouseEvent, f: FileStatus) => {
    const paths = selected.includes(f.path) ? selected : [f.path]
    if (!selected.includes(f.path)) {
      anchor.current = f.path
      setSelection([f.path], f.path)
    }
    const list = paths.map((p) => byPath.get(p)).filter((x): x is FileStatus => !!x)
    const n = list.length
    const many = n > 1
    const exts = new Set(paths.map((p) => (splitPath(p).name.includes('.') ? p.split('.').pop() : '')))
    const ext = exts.size === 1 && !exts.has('') ? `*.${[...exts][0]}` : null
    const abs = (p: string) => `${repo.path}/${p}`
    const items: MenuItem[] = [
      { label: many ? `Discard ${n} selected changes…` : 'Discard changes…', icon: <Undo2 size={14} />, danger: true, onClick: () => useApp.getState().discardFiles(paths) },
      { label: many ? `Ignore ${n} selected files` : 'Ignore this file', icon: <EyeOff size={14} />, onClick: () => run('Ignore', async () => { for (const p of paths) await git.ignore(repo.path, p) }) },
      ...(ext ? [{ label: `Ignore all ${ext} files`, icon: <EyeOff size={14} />, onClick: () => run('Ignore', () => git.ignore(repo.path, ext)) }] : []),
      { separator: true, label: '' },
      { label: many ? `Include ${n} selected files` : 'Include in commit', icon: <SquarePlus size={14} />, onClick: () => setTicked(list, true) },
      { label: many ? `Exclude ${n} selected files` : 'Exclude from commit', icon: <SquareMinus size={14} />, onClick: () => setTicked(list, false) },
      { separator: true, label: '' },
      { label: many ? 'Copy paths' : 'Copy path', icon: <Copy size={14} />, onClick: () => navigator.clipboard.writeText(paths.map(abs).join('\n')) },
      { label: many ? 'Copy relative paths' : 'Copy relative path', icon: <Copy size={14} />, onClick: () => navigator.clipboard.writeText(paths.join('\n')) },
      { separator: true, label: '' },
      { label: 'Show in folder', icon: <FolderOpen size={14} />, disabled: many, onClick: () => window.ramify.showInFolder(abs(f.path)) },
      { label: 'Open in editor', icon: <Code2 size={14} />, disabled: many || kindOf(f) === 'deleted', onClick: () => openInEditor(abs(f.path)) },
      { label: 'Open with default program', icon: <FileCode2 size={14} />, disabled: many || kindOf(f) === 'deleted', onClick: () => window.ramify.openPath(abs(f.path)) }
    ]
    menu.open(e, items)
  }

  const headerMenu = (e: React.MouseEvent) =>
    menu.open(e, [
      { label: 'Discard all changes…', icon: <Undo2 size={14} />, danger: true, disabled: !files.length, onClick: () => useApp.getState().discardFiles(files.map((f) => f.path)) },
      { label: 'Stash all changes', icon: <Archive size={14} />, disabled: !files.length, onClick: () => run('Stash', () => git.stash(repo.path), 'Changes stashed') }
    ])

  const tickable = files.filter((f) => !f.conflicted)
  const allState: 'on' | 'off' | 'some' = !tickable.length ? 'off' : tickable.every((f) => tickOf(f, leftOut) === 'on') ? 'on' : tickable.some((f) => tickOf(f, leftOut) !== 'off') ? 'some' : 'off'

  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-[340px] shrink-0 flex-col border-r border-line bg-panel">
        <div className="flex h-10 shrink-0 items-center gap-2.5 border-b border-line px-3" onContextMenu={headerMenu}>
          <Checkbox
            state={allState}
            disabled={!tickable.length}
            title={allState === 'on' ? 'Leave every file out' : 'Include every file'}
            onChange={(on) => setTicked(tickable, on)}
          />
          <span className="flex-1 text-[13px] font-semibold">{files.length === 0 ? 'No changed files' : `${files.length} changed file${files.length > 1 ? 's' : ''}`}</span>
        </div>
        {files.length > 0 && (
          <div className="shrink-0 border-b border-line px-2 py-1.5">
            <div className="relative">
              <Search size={12} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-faint" />
              <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter" className="h-6 w-full rounded border border-line bg-bg pr-2 pl-6 text-xs outline-none placeholder:text-faint focus:border-accent" />
            </div>
          </div>
        )}
        <div ref={listRef} tabIndex={0} onKeyDown={onKey} className="min-h-0 flex-1 overflow-y-auto outline-none">
          {files.length === 0 && (
            <div className="p-6 text-center text-xs text-faint">Edit some files and they'll show up here, ready to commit.</div>
          )}
          {files.length > 0 && rows.length === 0 && <div className="p-6 text-center text-xs text-faint">No files match "{filter}"</div>}
          {rows.map((f) => {
            const isSel = selected.includes(f.path)
            return (
              <div
                key={f.path}
                id={`row-${f.path}`}
                onMouseDown={(e) => e.button === 0 && click(e, f.path)}
                onContextMenu={(e) => fileMenu(e, f)}
                title={f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}
                className={cx('flex h-7 cursor-default items-center gap-2.5 px-3', isSel ? (focus === f.path ? 'bg-accent-soft' : 'bg-hover') : 'hover:bg-hover')}
              >
                {f.conflicted ? (
                  <span className="w-4" />
                ) : (
                  <Checkbox state={tickOf(f, leftOut)} title={tickOf(f, leftOut) === 'on' ? 'In the next commit' : tickOf(f, leftOut) === 'some' ? 'Some lines are in the next commit' : 'Left out of the next commit'} onChange={(on) => setTicked([f], on)} />
                )}
                <PathLabel path={f.path} struck={kindOf(f) === 'deleted'} />
                {f.conflicted && f.conflicts > 0 && <span className="text-[11px] text-warn">{f.conflicts}</span>}
                <StatusIcon kind={kindOf(f)} conflicted={f.conflicted} />
              </div>
            )
          })}
        </div>
        <StashedRow />
        <CommitBox files={files} />
      </div>
      <div className="min-w-0 flex-1 bg-bg">
        {files.length === 0 ? (
          <NextSteps />
        ) : (
          <DiffPane
            diff={diff}
            loading={loading}
            picking={picking}
            revs={{ oldRev: 'HEAD', newRev: null }}
            onExpand={expand}
            onExpandAll={expandAll}
            placeholder={<Empty icon={<GitCommitHorizontal size={20} />} title="Select a file">Pick a file on the left to see its changes.</Empty>}
          />
        )}
      </div>
      {menu.node}
    </div>
  )
}
