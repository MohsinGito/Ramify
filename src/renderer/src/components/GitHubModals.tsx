import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, CircleCheck, ExternalLink, GitFork, RotateCw, TriangleAlert, Users, User } from 'lucide-react'
import type { Branch, FileDiff, GhCheckRun, GhJob, GhPull, MergeCheck } from '@shared/types'
import { git, github } from '../api'
import { currentPull, ghTarget } from '../actions'
import { useApp } from '../store'
import { FilesWithDiff } from './HistoryView'
import { CheckIcon, tally } from './Toolbar'
import { ErrorText } from './BranchModals'
import { Button, Field, Input, Modal, Segmented, Spinner, Textarea } from './ui'
import { cx, errMsg } from '../util'

const close = () => useApp.getState().setModal(null)
const runIdOf = (r: GhCheckRun) => Number(/\/actions\/runs\/(\d+)/.exec(r.details_url ?? '')?.[1] ?? 0) || null
const failed = (r: GhCheckRun) => r.status === 'completed' && ['failure', 'timed_out', 'cancelled'].includes(r.conclusion ?? '')
const stateOf = (r: GhCheckRun) => (r.status !== 'completed' ? 'pending' : failed(r) ? 'failure' : 'success')
const took = (a: string | null, b: string | null) => {
  if (!a || !b) return ''
  const s = Math.round((Date.parse(b) - Date.parse(a)) / 1000)
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`
}

/** A ring split into passed, failed, running and skipped. */
function Donut({ t }: { t: ReturnType<typeof tally> }) {
  const total = t.passed + t.failed + t.pending + t.skipped || 1
  const r = 15
  const len = 2 * Math.PI * r
  let at = 0
  const parts = [
    [t.passed, 'var(--add)'],
    [t.failed, 'var(--del)'],
    [t.pending, 'var(--warn)'],
    [t.skipped, 'var(--faint)']
  ] as const
  return (
    <svg viewBox="0 0 40 40" className="h-12 w-12 -rotate-90">
      {parts.map(([n, color], i) => {
        const dash = (n / total) * len
        const el = n ? <circle key={i} cx="20" cy="20" r={r} fill="none" stroke={color} strokeWidth="6" strokeDasharray={`${dash} ${len - dash}`} strokeDashoffset={-at} /> : null
        at += dash
        return el
      })}
    </svg>
  )
}

function CheckRow({ run, onRerun }: { run: GhCheckRun; onRerun?(): void }) {
  const { repo, token } = useApp()
  const [open, setOpen] = useState(false)
  const [job, setJob] = useState<GhJob | null>(null)
  const t = ghTarget(repo)
  const isAction = !!runIdOf(run)
  // Asked once each time the row opens.
  useEffect(() => {
    if (open && isAction && token && t) github.job(token, t, run.id).then(setJob).catch(() => {})
  }, [open, isAction, token, t?.owner, t?.repo, run.id])
  return (
    <div>
      <div className="group flex items-center gap-2 px-3 py-1.5 hover:bg-hover">
        <button className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => isAction && setOpen(!open)}>
          {isAction ? open ? <ChevronDown size={13} className="text-faint" /> : <ChevronRight size={13} className="text-faint" /> : <span className="w-[13px]" />}
          <CheckIcon state={stateOf(run)} size={14} />
          <span className="min-w-0 flex-1 truncate text-[13px]">{run.name}</span>
          <span className="text-[11px] text-faint">{run.status === 'completed' ? (run.conclusion === 'skipped' ? 'Skipped' : took(run.started_at, run.completed_at)) : 'Running…'}</span>
        </button>
        {onRerun && run.status === 'completed' && (
          <button title="Re-run this check" onClick={onRerun} className="hidden text-faint group-hover:block hover:text-fg"><RotateCw size={13} /></button>
        )}
        <button title="Open on GitHub" onClick={() => window.ramify.openExternal(run.html_url)} className="hidden text-faint group-hover:block hover:text-fg"><ExternalLink size={13} /></button>
      </div>
      {open && (
        <div className="pb-1 pl-12">
          {!job && <Spinner size={13} />}
          {job?.steps.map((s) => (
            <div key={s.number} className="flex items-center gap-2 py-0.5 text-xs text-muted">
              <CheckIcon state={s.status !== 'completed' ? 'pending' : s.conclusion === 'failure' ? 'failure' : 'success'} size={12} />
              <span className="flex-1 truncate">{s.name}</span>
              <span className="text-[11px] text-faint">{took(s.started_at, s.completed_at)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** The current branch's pull request checks, grouped by workflow, with re-run. */
export function ChecksModal() {
  const { repo, token, confirm, toast } = useApp()
  const [pr, setPr] = useState<GhPull | null | undefined>(undefined)
  const [runs, setRuns] = useState<GhCheckRun[] | null>(null)
  const [names, setNames] = useState<Map<number, string>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const t = ghTarget(repo)

  useEffect(() => {
    if (!repo || !token || !t) return
    let alive = true
    currentPull(repo).then(async (p) => {
      if (!alive) return
      setError(null)
      setPr(p)
      if (!p) return
      const [checks, wf] = await Promise.all([github.checks(token, t, p.head.sha), github.runs(token, t, p.head.sha).catch(() => ({ workflow_runs: [] }))])
      if (!alive) return
      setRuns(checks.check_runs)
      setNames(new Map(wf.workflow_runs.map((w) => [w.id, w.name])))
    }).catch((e) => alive && setError(errMsg(e)))
    return () => {
      alive = false
    }
  }, [repo?.path, repo?.branch, token, tick])

  const groups = useMemo(() => {
    const m = new Map<string, GhCheckRun[]>()
    for (const r of runs ?? []) {
      const id = runIdOf(r)
      const g = (id && names.get(id)) || r.app?.name || 'Checks'
      m.set(g, [...(m.get(g) ?? []), r])
    }
    return [...m]
  }, [runs, names])

  if (!repo || !t || !token) return null
  const sum = runs ? tally(runs) : null
  const failedRuns = [...new Set((runs ?? []).filter(failed).map(runIdOf).filter((x): x is number => !!x))]
  const rerunFailed = () =>
    confirm(null, {
      title: 'Re-run failed checks?',
      message: `${failedRuns.length === 1 ? 'The failed jobs run' : `Failed jobs in ${failedRuns.length} workflows run`} again on GitHub.`,
      confirmLabel: 'Re-run',
      onConfirm: async () => {
        try {
          for (const id of failedRuns) await github.rerunFailed(token, t, id)
          toast('ok', 'Checks are running again')
        } catch (e) {
          toast('error', "Couldn't re-run the checks", errMsg(e))
        }
        useApp.getState().setModal({ kind: 'checks' })
        setTick((x) => x + 1)
      }
    })
  const rerunOne = (r: GhCheckRun) =>
    confirm(null, {
      title: `Re-run ${r.name}?`,
      message: 'This check runs again on GitHub.',
      confirmLabel: 'Re-run',
      onConfirm: async () => {
        try {
          await github.rerunJob(token, t, r.id)
          toast('ok', `${r.name} is running again`)
        } catch (e) {
          toast('error', "Couldn't re-run the check", errMsg(e))
        }
        useApp.getState().setModal({ kind: 'checks' })
      }
    })

  return (
    <Modal
      title={pr ? `Checks for #${pr.number}` : 'Checks'}
      onClose={close}
      width={560}
      footer={
        <>
          {pr && <Button variant="ghost" className="mr-auto" onClick={() => window.ramify.openExternal(pr.html_url)}><ExternalLink size={13} /> View pull request</Button>}
          <Button variant="ghost" onClick={close}>Close</Button>
          <Button disabled={!failedRuns.length} onClick={rerunFailed}><RotateCw size={13} /> Re-run failed checks</Button>
        </>
      }
    >
      {error ? (
        <ErrorText error={error} />
      ) : pr === undefined || (pr && !runs) ? (
        <div className="flex justify-center p-6"><Spinner /></div>
      ) : !pr ? (
        <p className="text-[13px] text-muted">This branch has no open pull request, so there are no checks to show.</p>
      ) : (
        <>
          <div className="mb-3 flex items-center gap-3">
            {sum && runs!.length > 0 && <Donut t={sum} />}
            <div>
              <div className="text-[14px] font-semibold">{pr.title}</div>
              <div className="text-xs text-muted">
                {!runs!.length
                  ? 'No checks ran on this pull request.'
                  : [sum!.skipped && `${sum!.skipped} skipped`, sum!.passed && `${sum!.passed} successful`, sum!.pending && `${sum!.pending} running`, sum!.failed && `${sum!.failed} failed`]
                      .filter(Boolean)
                      .join(', ')
                      .replace(/, ([^,]*)$/, ' and $1') + ' checks'}
              </div>
            </div>
          </div>
          <div className="divide-y divide-line rounded-lg border border-line">
            {groups.map(([name, list]) => (
              <div key={name} className="py-1">
                <div className="px-3 py-1 text-[11px] font-semibold tracking-wider text-faint uppercase">{name}</div>
                {list.map((r) => <CheckRow key={r.id} run={r} onRerun={runIdOf(r) ? () => rerunOne(r) : undefined} />)}
              </div>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}

// ─── Open a pull request, with a preview of what's in it ────────────────────
export function CreatePrModal() {
  const { repo, rev, token, push } = useApp()
  const t = ghTarget(repo)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [base, setBase] = useState('')
  const [draft, setDraft] = useState(false)
  const [tab, setTab] = useState<'write' | 'changes'>('write')
  const [branches, setBranches] = useState<Branch[]>([])
  const [files, setFiles] = useState<FileDiff[] | null>(null)
  const [check, setCheck] = useState<MergeCheck | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Base branches live on the remote the pull request goes to.
  const baseRemote = repo?.upstreamGithub && t?.owner === repo.upstreamGithub.owner ? 'upstream' : (repo?.remote ?? 'origin')
  const baseRef = base ? `${baseRemote}/${base}` : ''

  useEffect(() => {
    if (!t || !token || !repo) return
    github.repo(token, t.owner, t.repo).then((r) => setBase((b) => b || r.default_branch)).catch(() => setBase((b) => b || repo.defaultBranch || 'main'))
    git.lastMessage(repo.path).then((m) => setTitle((x) => x || (m?.split('\n')[0] ?? repo.branch ?? '')))
    git.branches(repo.path).then(setBranches).catch(() => {})
  }, [t?.owner, t?.repo, token, repo?.path])

  // The preview stays while it's worked out again; it only clears for another base branch.
  const shownFor = useRef('')
  useEffect(() => {
    if (!repo || !baseRef) return
    let alive = true
    if (shownFor.current !== baseRef) {
      shownFor.current = baseRef
      setFiles(null)
      setCheck(null)
    }
    git.compareDiff(repo.path, baseRef, 'HEAD').then((f) => alive && setFiles(f)).catch((e) => alive && setError(errMsg(e)))
    git.mergeCheck(repo.path, 'HEAD', baseRef).then((c) => alive && setCheck(c)).catch(() => {})
    return () => {
      alive = false
    }
  }, [repo?.path, rev, baseRef])

  if (!repo || !t || !token) return null
  const bases = branches.filter((b) => b.remote && b.name.startsWith(`${baseRemote}/`)).map((b) => b.name.slice(baseRemote.length + 1))
  const create = async () => {
    setBusy(true)
    setError(null)
    try {
      // Without the branch on GitHub there's nothing to open a pull request from. The push says why it failed.
      if ((!repo.upstream || repo.ahead > 0) && !(await push())) return
      const pr = await github.createPull(token, t.owner, t.repo, { title, body, head: t.head, base, draft })
      useApp.getState().toast('ok', `Opened pull request #${pr.number}`)
      window.ramify.openExternal(pr.html_url)
      close()
      // The pull request badge and lists look again.
      useApp.setState((s) => ({ githubRev: s.githubRev + 1 }))
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }
  const n = check?.commits
  return (
    <Modal
      title={<>Open a pull request <span className="font-normal text-muted">· {t.owner}/{t.repo}</span></>}
      onClose={close}
      busy={busy}
      width={tab === 'changes' ? 1000 : 620}
      footer={
        <>
          <label className="mr-auto flex cursor-pointer items-center gap-2 self-center text-[13px]">
            <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} className="accent-[var(--accent)]" /> Draft
          </label>
          <Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!title.trim() || !base || n === 0} onClick={create}>Create pull request</Button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px]">
        <span>Merge {n !== undefined ? <b>{n} commit{n !== 1 && 's'}</b> : 'commits'} into</span>
        <select value={base} onChange={(e) => setBase(e.target.value)} className="h-7 rounded-md border border-line bg-bg px-2 font-mono text-xs outline-none focus:border-accent">
          {[...new Set([base, ...bases])].filter(Boolean).map((b) => <option key={b} value={b}>base: {b}</option>)}
        </select>
        <span>from <span className="rounded bg-raised px-1.5 py-0.5 font-mono text-xs">{repo.branch}</span></span>
        {(!repo.upstream || repo.ahead > 0) && <span className="text-xs text-faint">(the branch is pushed first)</span>}
      </div>
      <div className={cx('mb-3 flex items-start gap-2 rounded-md px-3 py-2 text-xs', check?.conflicts?.length ? 'bg-warn/10 text-warn' : 'bg-add/10 text-add')}>
        {!check ? <Spinner size={13} /> : check.conflicts?.length ? <TriangleAlert size={14} className="shrink-0" /> : <CircleCheck size={14} className="shrink-0" />}
        <span>
          {!check
            ? 'Checking…'
            : n === 0
              ? `${base} already has everything from ${repo.branch}.`
              : check.conflicts?.length
                ? "Can't automatically merge. Don't worry, you can still create the pull request."
                : 'Able to merge. These branches can be merged automatically.'}
        </span>
      </div>
      <div className="mb-3">
        <Segmented value={tab} onChange={setTab} options={[{ value: 'write', label: 'Write' }, { value: 'changes', label: `Changes${files ? ` (${files.length})` : ''}` }]} />
      </div>
      {tab === 'write' ? (
        <div className="space-y-3">
          <Field label="Title"><Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label="Description"><Textarea rows={8} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What does this change, and why?" /></Field>
        </div>
      ) : (
        <div className="-mx-4 -mb-4 flex h-[55vh] border-t border-line">
          <FilesWithDiff files={files} error={error} revs={{ oldRev: baseRef, newRev: 'HEAD' }} />
        </div>
      )}
      {tab === 'write' && <ErrorText error={error} />}
    </Modal>
  )
}

// ─── Fork when you can't push ───────────────────────────────────────────────
export function ForkModal() {
  const { repo, token, user, saveSettings, settings, push, refresh } = useApp()
  const [step, setStep] = useState<'ask' | 'use'>('ask')
  const [use, setUse] = useState<'contribute' | 'own'>('contribute')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const gh = repo?.github
  if (!repo || !gh || !token) return null
  const fork = async () => {
    setBusy(true)
    setError(null)
    try {
      const made = await github.fork(token, gh)
      // GitHub makes the fork in the background; wait until it's there.
      for (let i = 0; i < 20; i++) {
        if (await github.repo(token, made.owner.login, made.name).then(() => true, () => false)) break
        await new Promise((r) => setTimeout(r, 1500))
      }
      const remote = repo.remote ?? 'origin'
      await git.renameRemote(repo.path, remote, 'upstream')
      await git.addRemote(repo.path, 'origin', made.clone_url)
      await git.unsetUpstream(repo.path).catch(() => {})
      await saveSettings({ forkBehavior: { ...settings.forkBehavior, [repo.path]: use } })
      await refresh()
      close()
      useApp.getState().toast('ok', `Forked to ${made.full_name}`, `Your copy is now "origin" and the original is "upstream".`)
      await push()
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }
  if (step === 'ask')
    return (
      <Modal title="Do you want to fork this repository?" onClose={close} width={480} footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" onClick={() => setStep('use')}><GitFork size={14} /> Fork this repository</Button></>}>
        <p className="text-[13px] leading-relaxed text-muted">
          You don't have permission to push to <b className="text-fg">{gh.owner}/{gh.repo}</b>. A fork is your own copy on GitHub
          {user && <> at <b className="text-fg">{user.login}/{gh.repo}</b></>}, where you can push your work. Then you can open a pull request to the original.
        </p>
      </Modal>
    )
  return (
    <Modal title="How are you planning to use this fork?" onClose={close} busy={busy} width={480} footer={<><Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button><Button variant="primary" loading={busy} onClick={fork}>Continue</Button></>}>
      {[
        { v: 'contribute' as const, icon: <Users size={16} />, title: 'To contribute to the parent project', sub: `Pull requests and issues go to ${gh.owner}/${gh.repo}.` },
        { v: 'own' as const, icon: <User size={16} />, title: 'For my own purposes', sub: 'Pull requests and issues stay in your fork.' }
      ].map((o) => (
        <label key={o.v} className={cx('mb-2 flex cursor-pointer gap-3 rounded-lg border p-3', use === o.v ? 'border-accent bg-accent-soft' : 'border-line hover:bg-hover')}>
          <input type="radio" checked={use === o.v} onChange={() => setUse(o.v)} className="mt-0.5 accent-[var(--accent)]" />
          <span className="text-muted">{o.icon}</span>
          <span>
            <span className="block text-[13px] font-medium">{o.title}</span>
            <span className="text-xs text-muted">{o.sub}</span>
          </span>
        </label>
      ))}
      <p className="text-xs text-faint">You can change this later in Repository settings.</p>
      <ErrorText error={error} />
    </Modal>
  )
}
