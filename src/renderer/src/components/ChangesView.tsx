import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, CheckCheck, Copy, EyeOff, FileCode2, FolderOpen, Minus, Plus, Sparkles, Undo2, X, Archive, GitCommitHorizontal } from 'lucide-react'
import type { ChangeKind, FileDiff, FileStatus, Identity } from '@shared/types'
import { git } from '../api'
import { useApp } from '../store'
import { DiffPane } from './DiffView'
import { Button, Empty, IconButton, Kbd, Textarea, useContextMenu } from './ui'
import { cx, errMsg, shortSha, splitPath } from '../util'

const KIND: Record<ChangeKind, { letter: string; cls: string; label: string }> = {
  added: { letter: 'A', cls: 'text-add bg-add/12', label: 'Added' },
  untracked: { letter: 'U', cls: 'text-add bg-add/12', label: 'Untracked' },
  modified: { letter: 'M', cls: 'text-warn bg-warn/12', label: 'Modified' },
  deleted: { letter: 'D', cls: 'text-del bg-del/12', label: 'Deleted' },
  renamed: { letter: 'R', cls: 'text-info bg-info/12', label: 'Renamed' },
  copied: { letter: 'C', cls: 'text-info bg-info/12', label: 'Copied' },
  typechange: { letter: 'T', cls: 'text-info bg-info/12', label: 'Type changed' }
}

export function KindBadge({ kind, conflicted }: { kind: ChangeKind | null; conflicted?: boolean }) {
  if (conflicted) return <span title="Conflicted" className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-del/15 font-mono text-[10px] font-bold text-del">!</span>
  const k = KIND[kind ?? 'modified']
  return <span title={k.label} className={cx('flex h-4 w-4 shrink-0 items-center justify-center rounded font-mono text-[10px] font-bold', k.cls)}>{k.letter}</span>
}

interface RowProps {
  file: FileStatus
  staged: boolean
  selected: boolean
  onSelect(): void
  onToggle(): void
  onMenu(e: React.MouseEvent): void
}

function FileRow({ file, staged, selected, onSelect, onToggle, onMenu }: RowProps) {
  const { dir, name } = splitPath(file.path)
  const kind = staged ? file.staged : file.unstaged
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onDoubleClick={onToggle}
      onContextMenu={onMenu}
      onKeyDown={(e) => {
        if (e.key === ' ') {
          e.preventDefault()
          onToggle()
        }
      }}
      className={cx('group flex h-7 cursor-default items-center gap-2 px-3 outline-none', selected ? 'bg-accent-soft' : 'hover:bg-hover')}
      title={file.path}
    >
      <KindBadge kind={kind} conflicted={file.conflicted && !staged} />
      <span className="min-w-0 flex-1 truncate text-[12.5px]">
        <span className={cx(kind === 'deleted' && 'line-through opacity-70')}>{name}</span>
        {dir && <span className="ml-1.5 text-[11px] text-faint">{dir.replace(/\/$/, '')}</span>}
      </span>
      <button
        onClick={(e) => {
          e.stopPropagation()
          onToggle()
        }}
        title={staged ? 'Unstage' : file.conflicted ? 'Mark as resolved' : 'Stage'}
        className="hidden h-5 w-5 items-center justify-center rounded text-muted group-hover:flex hover:bg-line-strong hover:text-fg"
      >
        {staged ? <Minus size={13} /> : file.conflicted ? <Check size={13} /> : <Plus size={13} />}
      </button>
    </div>
  )
}

function Section({ title, count, action, children }: { title: string; count: number; action?: React.ReactNode; children: React.ReactNode }) {
  if (count === 0) return null
  return (
    <div className="pb-1">
      <div className="sticky top-0 z-10 flex h-8 items-center gap-2 bg-panel/95 px-3 backdrop-blur">
        <span className="text-[11px] font-semibold tracking-wider text-faint uppercase">{title}</span>
        <span className="rounded-full bg-raised px-1.5 text-[10px] font-semibold text-muted">{count}</span>
        <div className="flex-1" />
        {action}
      </div>
      {children}
    </div>
  )
}

function CommitBox({ stagedCount, changedCount }: { stagedCount: number; changedCount: number }) {
  const { repo, run, setModal } = useApp()
  const [summary, setSummary] = useState('')
  const [body, setBody] = useState('')
  const [amend, setAmend] = useState(false)
  const [identity, setIdentity] = useState<Identity | null>(null)
  const [last, setLast] = useState<string | null>(null)
  const summaryRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (repo) git.identity(repo.path).then(setIdentity).catch(() => setIdentity(null))
  }, [repo?.path, repo])

  // Keep drafts per repo so switching repos doesn't lose a message.
  const draftKey = repo ? `ramify:draft:${repo.path}` : ''
  useEffect(() => {
    if (!draftKey) return
    const d = JSON.parse(localStorage.getItem(draftKey) ?? '{}')
    setSummary(d.summary ?? '')
    setBody(d.body ?? '')
    setAmend(false)
    setLast(null)
  }, [draftKey])
  useEffect(() => {
    if (draftKey) localStorage.setItem(draftKey, JSON.stringify({ summary, body }))
  }, [draftKey, summary, body])

  if (!repo) return null
  const missingIdentity = identity && (!identity.name || !identity.email)
  const willCommitAll = stagedCount === 0 && changedCount > 0
  const canCommit = (summary.trim().length > 0 || amend) && (stagedCount > 0 || changedCount > 0 || amend) && !missingIdentity

  const toggleAmend = async () => {
    const next = !amend
    setAmend(next)
    if (next && !summary.trim()) {
      const msg = await git.lastMessage(repo.path).catch(() => null)
      if (msg) {
        const [s, ...rest] = msg.split('\n')
        setSummary(s)
        setBody(rest.join('\n').trim())
      }
    }
  }

  const commit = async () => {
    if (!canCommit) return
    const message = body.trim() ? `${summary.trim()}\n\n${body.trim()}` : summary.trim()
    const sha = await run(amend ? 'Amend commit' : 'Commit', async () => {
      if (willCommitAll) await git.stageAll(repo.path)
      return git.commit(repo.path, message, amend)
    })
    if (sha) {
      setSummary('')
      setBody('')
      setAmend(false)
      setLast(sha)
      summaryRef.current?.focus()
    }
  }

  const branch = repo.branch ?? 'HEAD'
  return (
    <div className="shrink-0 border-t border-line bg-panel p-3">
      {last && (
        <div className="mb-2 flex items-center gap-2 rounded-md bg-accent-soft px-2.5 py-1.5 text-xs">
          <GitCommitHorizontal size={14} className="text-accent" />
          <span className="flex-1">
            Committed <span className="font-mono">{shortSha(last)}</span>
          </span>
          <button
            className="flex items-center gap-1 text-muted hover:text-fg"
            onClick={async () => {
              await run('Undo commit', () => git.undo(repo.path), 'Commit undone. Your changes are staged again.')
              setLast(null)
            }}
          >
            <Undo2 size={12} /> Undo
          </button>
          <button className="text-faint hover:text-fg" onClick={() => setLast(null)}>
            <X size={12} />
          </button>
        </div>
      )}
      {missingIdentity && (
        <button onClick={() => setModal({ kind: 'settings' })} className="mb-2 w-full rounded-md border border-warn/30 bg-warn/10 px-2.5 py-1.5 text-left text-xs text-warn">
          Set your Git name and email before committing →
        </button>
      )}
      <div className="relative">
        <input
          ref={summaryRef}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === 'Enter' && commit()}
          placeholder={amend ? 'Amend commit summary' : 'Summary (required)'}
          spellCheck={false}
          className="h-8 w-full rounded-md border border-line bg-bg pr-10 pl-2.5 text-[13px] font-medium outline-none placeholder:font-normal placeholder:text-faint focus:border-accent"
        />
        <span className={cx('pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 font-mono text-[10px]', summary.length > 72 ? 'text-warn' : 'text-faint')}>
          {summary.length > 50 ? 72 - summary.length : ''}
        </span>
      </div>
      <Textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === 'Enter' && commit()}
        placeholder="Description"
        rows={3}
        className="mt-2"
      />
      <div className="mt-2 flex items-center gap-2">
        <label className={cx('flex cursor-pointer items-center gap-1.5 text-xs', repo.unborn ? 'opacity-40' : 'text-muted hover:text-fg')}>
          <input type="checkbox" disabled={repo.unborn} checked={amend} onChange={toggleAmend} className="accent-[var(--accent)]" />
          Amend
        </label>
        <div className="flex-1" />
        <span className="text-[11px] text-faint">
          <Kbd>Ctrl</Kbd> <Kbd>↵</Kbd>
        </span>
      </div>
      <Button variant="primary" className="mt-2 w-full" disabled={!canCommit} onClick={commit}>
        {amend ? (
          <>Amend last commit</>
        ) : willCommitAll ? (
          <>
            <CheckCheck size={14} /> Commit all {changedCount} to <span className="max-w-[120px] truncate font-semibold">{branch}</span>
          </>
        ) : (
          <>
            Commit {stagedCount || ''} to <span className="max-w-[140px] truncate font-semibold">{branch}</span>
          </>
        )}
      </Button>
    </div>
  )
}

export function ChangesView() {
  const { repo, status, selected, select, run, setModal } = useApp()
  const [diff, setDiff] = useState<FileDiff | null>(null)
  const [loading, setLoading] = useState(false)
  const menu = useContextMenu()

  const conflicted = useMemo(() => status.filter((f) => f.conflicted), [status])
  const staged = useMemo(() => status.filter((f) => f.staged && !f.conflicted), [status])
  const unstaged = useMemo(() => status.filter((f) => f.unstaged && !f.conflicted), [status])

  // Auto-select the first file so the diff pane is never empty when there's something to show.
  useEffect(() => {
    if (!selected) {
      const first = conflicted[0] ?? unstaged[0] ?? staged[0]
      if (first) select({ path: first.path, staged: !first.unstaged && !first.conflicted && !!first.staged })
    }
  }, [selected, conflicted, unstaged, staged, select])

  // Reload diff when the selection or the file's status changes.
  const statusKey = JSON.stringify(status.find((f) => f.path === selected?.path) ?? null)
  useEffect(() => {
    if (!repo || !selected) {
      setDiff(null)
      return
    }
    let alive = true
    setLoading(true)
    git
      .fileDiff(repo.path, selected.path, selected.staged)
      .then((d) => alive && setDiff(d))
      .catch(() => alive && setDiff(null))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [repo?.path, repo?.headSha, selected?.path, selected?.staged, statusKey, repo])

  const toggle = useCallback(
    async (f: FileStatus, isStaged: boolean) => {
      if (!repo) return
      const files = [f.path, ...(f.oldPath ? [f.oldPath] : [])]
      try {
        if (isStaged) await git.unstage(repo.path, files)
        else await git.stage(repo.path, files)
        if (selected?.path === f.path) select({ path: f.path, staged: !isStaged })
      } catch (e) {
        useApp.getState().toast('error', isStaged ? 'Unstage failed' : 'Stage failed', errMsg(e))
      }
      await useApp.getState().refresh()
    },
    [repo, selected, select]
  )

  const discard = (files: string[]) => {
    if (!repo) return
    setModal({
      kind: 'confirm',
      title: files.length === 1 ? `Discard changes to ${splitPath(files[0]).name}?` : `Discard changes to ${files.length} files?`,
      message: 'This permanently throws away the changes (staged and unstaged). New files are deleted. This cannot be undone.',
      confirmLabel: 'Discard changes',
      danger: true,
      onConfirm: () => run('Discard', () => git.discard(repo.path, files), 'Changes discarded')
    })
  }

  const fileMenu = (e: React.MouseEvent, f: FileStatus, isStaged: boolean) => {
    if (!repo) return
    const full = `${repo.path}/${f.path}`
    const ext = f.path.includes('.') ? `*.${f.path.split('.').pop()}` : null
    menu.open(e, [
      { label: isStaged ? 'Unstage' : 'Stage', icon: isStaged ? <Minus size={14} /> : <Plus size={14} />, onClick: () => toggle(f, isStaged) },
      { label: 'Discard changes…', icon: <Undo2 size={14} />, danger: true, onClick: () => discard([f.path]) },
      { separator: true, label: '' },
      { label: 'Ignore this file', icon: <EyeOff size={14} />, onClick: () => run('Ignore', () => git.ignore(repo.path, f.path)) },
      ...(ext ? [{ label: `Ignore all ${ext} files`, icon: <EyeOff size={14} />, onClick: () => run('Ignore', () => git.ignore(repo.path, ext!)) }] : []),
      { separator: true, label: '' },
      { label: 'Open file', icon: <FileCode2 size={14} />, onClick: () => window.ramify.openPath(full) },
      { label: 'Show in folder', icon: <FolderOpen size={14} />, onClick: () => window.ramify.showInFolder(full) },
      { label: 'Copy path', icon: <Copy size={14} />, onClick: () => navigator.clipboard.writeText(f.path) }
    ])
  }

  if (!repo) return null
  const total = status.length
  const changedCount = unstaged.length + conflicted.length

  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-[340px] shrink-0 flex-col border-r border-line bg-panel">
        <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line px-3">
          <span className="text-[13px] font-semibold">{total === 0 ? 'No changes' : `${total} changed file${total > 1 ? 's' : ''}`}</span>
          <div className="flex-1" />
          <IconButton title="Stash all changes" disabled={total === 0} onClick={() => run('Stash', () => git.stash(repo.path), 'Changes stashed')}>
            <Archive size={14} />
          </IconButton>
          <IconButton title="Discard all changes…" disabled={total === 0} onClick={() => discard(status.map((f) => f.path))}>
            <Undo2 size={14} />
          </IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {total === 0 && (
            <Empty icon={<Sparkles size={20} />} title="Working tree clean">
              Edit some files and they'll show up here, ready to commit.
            </Empty>
          )}
          <Section title="Conflicts" count={conflicted.length}>
            {conflicted.map((f) => (
              <FileRow key={'c' + f.path} file={f} staged={false} selected={selected?.path === f.path && !selected.staged} onSelect={() => select({ path: f.path, staged: false })} onToggle={() => toggle(f, false)} onMenu={(e) => fileMenu(e, f, false)} />
            ))}
          </Section>
          <Section
            title="Staged"
            count={staged.length}
            action={<button className="text-[11px] text-muted hover:text-fg" onClick={() => run('Unstage all', () => git.unstageAll(repo.path))}>Unstage all</button>}
          >
            {staged.map((f) => (
              <FileRow key={'s' + f.path} file={f} staged selected={selected?.path === f.path && selected.staged} onSelect={() => select({ path: f.path, staged: true })} onToggle={() => toggle(f, true)} onMenu={(e) => fileMenu(e, f, true)} />
            ))}
          </Section>
          <Section
            title="Changes"
            count={unstaged.length}
            action={<button className="text-[11px] text-muted hover:text-fg" onClick={() => run('Stage all', () => git.stageAll(repo.path))}>Stage all</button>}
          >
            {unstaged.map((f) => (
              <FileRow key={'u' + f.path} file={f} staged={false} selected={selected?.path === f.path && !selected.staged} onSelect={() => select({ path: f.path, staged: false })} onToggle={() => toggle(f, false)} onMenu={(e) => fileMenu(e, f, false)} />
            ))}
          </Section>
        </div>
        <CommitBox stagedCount={staged.length} changedCount={changedCount} />
      </div>
      <div className="min-w-0 flex-1 bg-bg">
        <DiffPane
          diff={diff}
          loading={loading}
          placeholder={
            <Empty icon={<GitCommitHorizontal size={20} />} title={total ? 'Select a file' : 'Nothing to commit'}>
              {total ? 'Pick a file on the left to see its changes.' : 'Your working tree matches the last commit.'}
            </Empty>
          }
        />
      </div>
      {menu.node}
    </div>
  )
}
