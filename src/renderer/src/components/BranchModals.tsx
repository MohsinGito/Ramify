import { useEffect, useRef, useState } from 'react'
import { CircleCheck, Code2, GitBranch, Globe, Search, TriangleAlert, Archive } from 'lucide-react'
import type { Branch, Commit, FileDiff, MergeCheck } from '@shared/types'
import { git, github } from '../api'
import { openInEditor } from '../actions'
import { useApp } from '../store'
import { FilesWithDiff } from './HistoryView'
import { Button, Field, Input, Modal, Segmented, Spinner, Textarea } from './ui'
import { cx, errMsg, shortSha, timeAgo } from '../util'

const close = () => useApp.getState().setModal(null)
const sanitizeTag = (s: string) => s.replace(/\s+/g, '-').replace(/[~^:?*[\\\]@{}]|\.\.|\/\/+/g, '')

function ErrorText({ error }: { error: string | null }) {
  return error ? <div className="mt-3 rounded-md border border-del/30 bg-del/10 px-3 py-2 text-xs whitespace-pre-wrap text-del">{error}</div> : null
}

/** A filterable list of branches to pick one from. */
function BranchList({ branches, value, onChange, exclude }: { branches: Branch[] | null; value: string | null; onChange(name: string): void; exclude?: (b: Branch) => boolean }) {
  const [q, setQ] = useState('')
  const list = (branches ?? []).filter((b) => !b.head && !exclude?.(b) && b.name.toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="rounded-lg border border-line">
      <div className="relative border-b border-line p-2">
        <Search size={13} className="pointer-events-none absolute top-1/2 left-4.5 -translate-y-1/2 text-faint" />
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter branches" className="pl-7" />
      </div>
      <div className="h-[220px] overflow-y-auto p-1">
        {!branches && <div className="flex justify-center p-4"><Spinner /></div>}
        {branches && list.length === 0 && <div className="p-4 text-center text-xs text-faint">No branches match</div>}
        {list.map((b) => (
          <button
            key={(b.remote ? 'r' : 'l') + b.name}
            onClick={() => onChange(b.name)}
            className={cx('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px]', value === b.name ? 'bg-accent-soft' : 'hover:bg-hover')}
          >
            {b.remote ? <Globe size={13} className="text-faint" /> : <GitBranch size={13} className="text-faint" />}
            <span className="min-w-0 flex-1 truncate">{b.name}</span>
            <span className="text-[11px] text-faint">{timeAgo(b.time)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function useBranches() {
  const path = useApp((s) => s.repo?.path)
  const rev = useApp((s) => s.rev)
  const [branches, setBranches] = useState<Branch[] | null>(null)
  useEffect(() => {
    if (path) git.branches(path).then(setBranches).catch(() => setBranches((b) => b ?? []))
  }, [path, rev])
  return branches
}

// ─── Switching branch with changes ──────────────────────────────────────────
export function SwitchBranchModal({ name, remote }: { name: string; remote: boolean }) {
  const { repo, doSwitch, saveSettings } = useApp()
  const [leave, setLeave] = useState(true)
  const [remember, setRemember] = useState(false)
  if (!repo) return null
  const target = remote ? name.replace(/^[^/]+\//, '') : name
  const go = async () => {
    close()
    if (remember) await saveSettings({ switchBehavior: leave ? 'leave' : 'bring' })
    await doSwitch(name, remote, leave)
  }
  return (
    <Modal title="Switch branch" onClose={close} width={460} footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" onClick={go}>Switch branch</Button></>}>
      <p className="mb-3 text-[13px] text-muted">You have changes on <b className="text-fg">{repo.branch ?? 'this commit'}</b>. What should happen to them?</p>
      {[
        { v: true, title: `Leave my changes on ${repo.branch ?? 'this commit'}`, sub: 'They\'re stashed, and waiting for you when you come back.' },
        { v: false, title: `Bring my changes to ${target}`, sub: 'They come along to the other branch.' }
      ].map((o) => (
        <label key={String(o.v)} className={cx('mb-2 flex cursor-pointer gap-3 rounded-lg border p-3', leave === o.v ? 'border-accent bg-accent-soft' : 'border-line hover:bg-hover')}>
          <input type="radio" checked={leave === o.v} onChange={() => setLeave(o.v)} className="mt-0.5 accent-[var(--accent)]" />
          <span>
            <span className="block text-[13px] font-medium">{o.title}</span>
            <span className="text-xs text-muted">{o.sub}</span>
          </span>
        </label>
      ))}
      <label className="mt-1 flex cursor-pointer items-center gap-2 text-xs text-muted">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="accent-[var(--accent)]" />
        Don't ask again (you can change this in Settings → Prompts)
      </label>
    </Modal>
  )
}

// ─── Merge / squash and merge / rebase ──────────────────────────────────────
export function MergeModal({ mode: initial, branch: preset }: { mode: 'merge' | 'squash' | 'rebase'; branch?: string }) {
  const { repo, rev, run, markRewritten, status } = useApp()
  const branches = useBranches()
  const [mode, setMode] = useState(initial)
  const [name, setName] = useState<string | null>(preset ?? null)
  const [answer, setAnswer] = useState<{ key: string; check: MergeCheck | null } | null>(null)

  // The answer stays while it's checked again; "Checking…" only shows for a new branch or mode.
  const key = `${name} ${mode}`
  useEffect(() => {
    if (!repo || !name) return
    let alive = true
    // For a rebase, count the current branch's own commits; for a merge, what comes in.
    const c = mode === 'rebase' ? git.mergeCheck(repo.path, 'HEAD', name) : git.mergeCheck(repo.path, name)
    c.then((check) => alive && setAnswer({ key, check })).catch(() => alive && setAnswer({ key, check: null }))
    return () => {
      alive = false
    }
  }, [repo?.path, rev, key])
  const check = answer?.key === key ? answer.check : null
  const checking = answer?.key !== key

  if (!repo?.branch) return null
  const current = repo.branch
  const pushed = !!repo.upstream
  const go = () => {
    if (!name) return
    close()
    if (mode === 'merge') run('Merge', () => git.merge(repo.path, name), `Merged ${name} into ${current}`)
    else if (mode === 'squash') run('Squash and merge', () => git.squashMerge(repo.path, name), `Squashed ${name} into one commit on ${current}`)
    else run('Rebase', () => git.rebase(repo.path, name), `Rebased ${current} onto ${name}`).then((r) => r !== undefined && pushed && markRewritten())
  }
  const verb = mode === 'merge' ? 'Merge' : mode === 'squash' ? 'Squash and merge' : 'Rebase'
  const conflicts = check?.conflicts
  return (
    <Modal
      title={mode === 'rebase' ? `Rebase ${current}` : `${verb} into ${current}`}
      onClose={close}
      width={520}
      footer={
        <>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={!name || (check?.commits === 0 && mode !== 'rebase')} onClick={go}>
            {mode === 'rebase' ? <>Rebase <b>{current}</b> onto <b className="max-w-[140px] truncate">{name ?? '…'}</b></> : <>{verb} <b className="max-w-[140px] truncate">{name ?? '…'}</b> into <b>{current}</b></>}
          </Button>
        </>
      }
    >
      <div className="mb-3">
        <Segmented value={mode} onChange={setMode} options={[{ value: 'merge', label: 'Merge' }, { value: 'squash', label: 'Squash and merge' }, { value: 'rebase', label: 'Rebase' }]} />
      </div>
      <BranchList branches={branches} value={name} onChange={setName} />
      <div className="mt-3 min-h-[40px] text-[13px]">
        {!name && <span className="text-faint">Pick a branch.</span>}
        {name && checking && <span className="flex items-center gap-2 text-muted"><Spinner size={13} /> Checking for conflicts…</span>}
        {name && check && !checking && (
          <div className="flex items-start gap-2">
            {conflicts?.length ? <TriangleAlert size={15} className="mt-px shrink-0 text-warn" /> : <CircleCheck size={15} className="mt-px shrink-0 text-add" />}
            <span>
              {mode !== 'rebase' && check.commits === 0
                ? `${current} already has everything from ${name}.`
                : conflicts === null
                  ? `Couldn't check for conflicts ahead of time (your git is older than 2.38).`
                  : conflicts?.length
                    ? `${conflicts.length} file${conflicts.length > 1 ? 's' : ''} will conflict: ${conflicts.slice(0, 4).join(', ')}${conflicts.length > 4 ? '…' : ''}. You'll resolve them next.`
                    : 'No conflicts.'}{' '}
              {mode === 'merge' && check.commits > 0 && <span className="text-muted">{check.commits} commit{check.commits > 1 ? 's' : ''} will be merged.</span>}
              {mode === 'squash' && check.commits > 0 && <span className="text-muted">{check.commits} commit{check.commits > 1 ? 's' : ''} become one new commit.</span>}
              {mode === 'rebase' && <span className="text-muted">{check.commits} commit{check.commits !== 1 && 's'} of {current} will be replayed on top of {name}.{pushed && ' You\'ll need to force push afterwards.'}</span>}
            </span>
          </div>
        )}
        {status.length > 0 && <div className="mt-2 text-xs text-warn">Commit or stash your changes first, or git may refuse.</div>}
      </div>
    </Modal>
  )
}

// ─── Delete branch ──────────────────────────────────────────────────────────
export function DeleteBranchModal({ name }: { name: string }) {
  const { repo, run, token, status } = useApp()
  const branches = useBranches()
  const b = branches?.find((x) => !x.remote && x.name === name)
  const [alsoRemote, setAlsoRemote] = useState(false)
  const [blocked, setBlocked] = useState<string | null>(null)
  const [unmerged, setUnmerged] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const remote = b?.upstream?.split('/')[0] ?? null
  const remoteName = b?.upstream?.slice((remote?.length ?? 0) + 1) ?? name

  // GitHub won't let a branch with an open pull request or protection go. Until it has answered,
  // the "also delete on GitHub" box can't be ticked.
  const gh = repo?.github
  const asks = !!gh && !!token && !!b?.upstream
  const [answered, setAnswered] = useState(false)
  useEffect(() => {
    if (!gh || !token || !b?.upstream) return
    Promise.all([
      github.pulls(token, gh.owner, gh.repo, 'open', `${gh.owner}:${remoteName}`).catch(() => []),
      github.branch(token, gh, remoteName).catch(() => ({ protected: false }))
    ]).then(([prs, br]) => {
      setBlocked(prs.length ? `It has an open pull request (#${prs[0].number}).` : br.protected ? "It's protected on GitHub." : null)
      setAnswered(true)
    })
  }, [gh?.owner, gh?.repo, token, b?.upstream, remoteName])
  const locked = !!blocked || (asks && !answered)

  if (!repo) return null
  if (name === repo.defaultBranch)
    return (
      <Modal title={`${name} can't be deleted`} onClose={close} width={460} footer={<Button variant="primary" onClick={close}>OK</Button>}>
        <p className="text-[13px] text-muted">{name} is this repository's default branch, the one everything else is based on.</p>
      </Modal>
    )
  const isCurrent = repo.branch === name
  const go = async (force: boolean) => {
    setBusy(true)
    const ok = await run('Delete branch', async () => {
      if (isCurrent) {
        if (!repo.defaultBranch || repo.defaultBranch === name) throw new Error('Switch to another branch first.')
        if (status.length) throw new Error('Commit or stash your changes first, so Ramify can switch away from this branch.')
        await git.checkout(repo.path, repo.defaultBranch)
      }
      try {
        await git.deleteBranch(repo.path, name, force)
      } catch (e) {
        // It wasn't deleted, so go back to it rather than leave you on another branch.
        if (isCurrent) await git.checkout(repo.path, name).catch(() => {})
        if (/not fully merged/.test(errMsg(e))) {
          setUnmerged(`${name} has commits that aren't on any other branch. Deleting it loses them.`)
          return 'unmerged'
        }
        throw e
      }
      if (alsoRemote && remote) await git.deleteRemoteBranch(repo.path, remote, remoteName, token)
      return 'ok'
    })
    setBusy(false)
    if (ok === 'ok') {
      useApp.getState().toast('ok', `Deleted ${name}`)
      close()
    }
  }
  return (
    <Modal
      title={`Delete ${name}?`}
      onClose={close}
      busy={busy}
      width={460}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
          {unmerged ? (
            <Button variant="danger" loading={busy} onClick={() => go(true)}>Delete anyway</Button>
          ) : (
            <Button variant="danger" loading={busy} onClick={() => go(false)}>Delete branch</Button>
          )}
        </>
      }
    >
      <p className="text-[13px] text-muted">
        The branch is removed from this computer.{isCurrent && repo.defaultBranch && ` Ramify switches to ${repo.defaultBranch} first.`}
      </p>
      {b?.upstream && (
        <label className={cx('mt-3 flex items-center gap-2 text-[13px]', locked ? 'opacity-50' : 'cursor-pointer')}>
          <input type="checkbox" disabled={locked} checked={alsoRemote && !locked} onChange={(e) => setAlsoRemote(e.target.checked)} className="accent-[var(--accent)]" />
          Also delete {remoteName} on {repo.github ? 'GitHub' : remote}
        </label>
      )}
      {blocked && <div className="mt-1 ml-6 text-xs text-faint">Can't delete it there: {blocked}</div>}
      {unmerged && <div className="mt-3 rounded-md border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-warn">{unmerged}</div>}
    </Modal>
  )
}

// ─── Tags ───────────────────────────────────────────────────────────────────
export function CreateTagModal({ sha }: { sha: string }) {
  const { repo, run, settings, saveSettings } = useApp()
  const [name, setName] = useState('')
  if (!repo) return null
  const go = async () => {
    if (!name) return
    close()
    const r = await run('Create tag', () => git.createTag(repo.path, name, sha), `Created tag ${name}. It goes to the remote with your next push.`)
    if (r !== undefined && repo.remoteUrl) {
      const list = settings.unpushedTags[repo.path] ?? []
      await saveSettings({ unpushedTags: { ...settings.unpushedTags, [repo.path]: [...list, name] } })
    }
  }
  return (
    <Modal title="Create a tag" onClose={close} width={420} footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" disabled={!name} onClick={go}>Create tag</Button></>}>
      <Field label="Name" hint={<>On commit <span className="font-mono">{shortSha(sha)}</span></>}>
        <Input autoFocus value={name} onChange={(e) => setName(sanitizeTag(e.target.value))} placeholder="v1.0.0" onKeyDown={(e) => e.key === 'Enter' && go()} />
      </Field>
    </Modal>
  )
}

// ─── Squash ─────────────────────────────────────────────────────────────────
export function SquashModal({ shas, target }: { shas: string[]; target: string }) {
  const { repo, run, status, markRewritten } = useApp()
  const [commits, setCommits] = useState<Commit[] | null>(null)
  const [summary, setSummary] = useState('')
  const [body, setBody] = useState('')
  const [oldest, setOldest] = useState(0)
  useEffect(() => {
    if (!repo) return
    git.log(repo.path, 1000, false).then((l) => {
      setOldest(Math.max(...l.commits.map((c, i) => (shas.includes(c.sha) || c.sha === target ? i : 0))))
      const byOrder = l.commits.filter((c) => shas.includes(c.sha) || c.sha === target).reverse()
      const t = byOrder.find((c) => c.sha === target)
      const rest = byOrder.filter((c) => c.sha !== target)
      const all = t ? [t, ...rest] : rest
      setCommits(all)
      setSummary(all[0]?.summary ?? '')
      setBody(all.slice(1).map((c) => [c.summary, c.body].filter(Boolean).join('\n\n')).concat(all[0]?.body ? [all[0].body] : []).join('\n\n'))
    })
  }, [repo?.path, shas, target])
  if (!repo) return null
  const n = new Set([...shas, target]).size
  const pushed = !!repo.upstream && oldest >= repo.ahead
  const dirty = status.length > 0
  const go = () => {
    close()
    const message = body.trim() ? `${summary.trim()}\n\n${body.trim()}` : summary.trim()
    run('Squash', () => git.squash(repo.path, shas, target, message, dirty), `Squashed ${n} commits into one`).then((r) => r !== undefined && pushed && markRewritten())
  }
  return (
    <Modal title={`Squash ${n} commits`} onClose={close} width={540} footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" disabled={!summary.trim() || !commits} onClick={go}>{dirty ? 'Stash changes and squash' : 'Squash commits'}</Button></>}>
      {!commits ? (
        <div className="flex justify-center p-6"><Spinner /></div>
      ) : (
        <div className="space-y-3">
          <Field label="Summary"><Input autoFocus value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
          <Field label="Description"><Textarea rows={8} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
          {pushed && <div className="rounded-md border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-warn">Some of these commits are already on the remote. Afterwards you'll need to force push.</div>}
          {dirty && <div className="text-xs text-muted">Your uncommitted changes are stashed first and put back afterwards.</div>}
        </div>
      )}
    </Modal>
  )
}

// ─── Cherry-pick to a branch ────────────────────────────────────────────────
export function CherryPickModal({ shas }: { shas: string[] }) {
  const { repo, run, status } = useApp()
  const branches = useBranches()
  const [name, setName] = useState<string | null>(null)
  if (!repo) return null
  const n = shas.length
  const go = () => {
    if (!name) return
    close()
    const local = branches?.find((b) => b.name === name)?.remote ? name.replace(/^[^/]+\//, '') : name
    const from = repo.branch
    run(`Copy to ${local}`, async () => {
      if (status.length) await git.stash(repo.path, `Left on ${from ?? 'HEAD'} while copying commits to ${local}`)
      return git.cherryPick(repo.path, shas, local)
    }, `Copied ${n} commit${n > 1 ? 's' : ''} to ${local}`)
  }
  return (
    <Modal
      title={`Copy ${n === 1 ? 'this commit' : `${n} commits`} to a branch`}
      onClose={close}
      width={480}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" disabled={!name} onClick={go}>Copy to <b className="max-w-[160px] truncate">{name ?? '…'}</b></Button></>}
    >
      <BranchList branches={branches} value={name} onChange={setName} />
      <p className="mt-3 text-xs text-muted">
        Ramify switches to that branch and copies the commit{n > 1 ? 's' : ''} onto it.
        {status.length > 0 && ` Your uncommitted changes are stashed on ${repo.branch ?? 'this branch'} first.`}
      </p>
    </Modal>
  )
}

// ─── A stash's contents ─────────────────────────────────────────────────────
export function StashModal({ index }: { index: number }) {
  const { repo, run, confirm, settings } = useApp()
  const [files, setFiles] = useState<FileDiff[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (repo) git.stashDiff(repo.path, index, { ignoreWhitespace: settings.hideWhitespace }).then(setFiles).catch((e) => setError(errMsg(e)))
  }, [repo?.path, index, settings.hideWhitespace])
  if (!repo) return null
  return (
    <Modal
      title={<span className="flex items-center gap-2"><Archive size={15} className="text-accent" /> Stashed changes</span>}
      onClose={close}
      width={1000}
      footer={
        <>
          <Button
            variant="ghost"
            className="mr-auto text-del"
            onClick={() =>
              confirm('discard', {
                title: 'Discard these stashed changes?',
                message: 'The stash is deleted for good.',
                confirmLabel: 'Discard',
                danger: true,
                onConfirm: () => run('Discard stash', () => git.stashDrop(repo.path, index), 'Stash discarded')
              })
            }
          >
            Discard
          </Button>
          <Button variant="ghost" onClick={close}>Close</Button>
          <Button variant="primary" onClick={() => { close(); run('Restore', () => git.stashPop(repo.path, index), 'Changes restored') }}>Restore</Button>
        </>
      }
    >
      <div className="-m-4 flex h-[60vh]">
        <FilesWithDiff files={files} error={error} revs={{ oldRev: `stash@{${index}}^`, newRev: `stash@{${index}}` }} />
      </div>
    </Modal>
  )
}

// ─── Conflicts ──────────────────────────────────────────────────────────────
export function ConflictsModal() {
  const { repo, status, operation, run, confirm } = useApp()
  const seen = useRef<Set<string>>(new Set())
  const conflicted = status.filter((f) => f.conflicted)
  for (const f of conflicted) seen.current.add(f.path)
  const resolved = [...seen.current].filter((p) => !conflicted.some((f) => f.path === p))
  const rows = [...conflicted.map((f) => ({ path: f.path, left: f.conflicts, done: false })), ...resolved.map((p) => ({ path: p, left: 0, done: true }))]
  if (!repo) return null
  const ours = operation?.ours ?? repo.branch ?? 'this branch'
  const theirs = operation?.theirs ?? 'the other side'
  const midOp = repo.state !== 'clean'
  const take = (path: string, side: 'ours' | 'theirs') => run('Resolve', () => git.resolve(repo.path, path, side))
  return (
    <Modal
      title="Resolve conflicts"
      onClose={close}
      width={620}
      footer={
        <>
          {midOp && (
            <Button
              variant="ghost"
              className="mr-auto"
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
          )}
          <Button variant="ghost" onClick={close}>Close</Button>
          <Button
            variant="primary"
            disabled={conflicted.length > 0}
            onClick={() => {
              close()
              if (midOp) run('Continue', () => git.continueOp(repo.path), 'Done')
              else useApp.getState().setView('changes')
            }}
          >
            {midOp ? 'Continue' : 'Go commit'}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-muted">
        {conflicted.length
          ? `${conflicted.length} file${conflicted.length > 1 ? 's have' : ' has'} changes on both sides that git can't combine. For each, open it in your editor and fix it by hand, or pick one side whole.`
          : 'Every conflict is resolved. You can continue.'}
      </p>
      <div className="divide-y divide-line rounded-lg border border-line">
        {rows.map((r) => (
          <div key={r.path} className="flex items-center gap-3 px-3 py-2">
            {r.done ? <CircleCheck size={15} className="shrink-0 text-add" /> : <TriangleAlert size={15} className="shrink-0 text-warn" />}
            <div className="min-w-0 flex-1">
              <div className="truncate font-mono text-[12px]" title={r.path}>{r.path}</div>
              <div className={cx('text-[11px]', r.done ? 'text-add' : 'text-warn')}>
                {r.done ? 'Resolved' : r.left ? `${r.left} conflict${r.left > 1 ? 's' : ''}` : 'No conflict markers left'}
              </div>
            </div>
            {!r.done && (
              <>
                <Button size="sm" variant="ghost" title="Open in editor" onClick={() => openInEditor(`${repo.path}/${r.path}`)}><Code2 size={13} /></Button>
                {r.left === 0 ? (
                  <Button size="sm" variant="primary" onClick={() => run('Mark resolved', () => git.stage(repo.path, [r.path]))}>Mark as resolved</Button>
                ) : (
                  <>
                    <Button size="sm" title={`Keep the whole file as it is on ${ours}`} onClick={() => take(r.path, 'ours')}>Use {ours}</Button>
                    <Button size="sm" title={`Take the whole file from ${theirs}`} onClick={() => take(r.path, 'theirs')}>Use {theirs.length > 24 ? 'theirs' : theirs}</Button>
                  </>
                )}
              </>
            )}
          </div>
        ))}
      </div>
    </Modal>
  )
}

export { ErrorText }
