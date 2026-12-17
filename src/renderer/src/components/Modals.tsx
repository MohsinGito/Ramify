import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, ExternalLink, FolderOpen, LogIn, KeyRound, Lock, Search, Star, Terminal } from 'lucide-react'
import type { DeviceCode, GhRepo } from '@shared/types'
import { git, github } from '../api'
import { ghTarget } from '../actions'
import { CherryPickModal, ConflictsModal, CreateTagModal, DeleteBranchModal, MergeModal, SquashModal, StashModal, SwitchBranchModal } from './BranchModals'
import { ChecksModal, CreatePrModal, ForkModal } from './GitHubModals'
import { AboutModal, RepoSettingsModal, SettingsModal, ShortcutsModal } from './SettingsModals'
import { inLine, useApp, type Modal as ModalT } from '../store'
import { overallPercent } from './Toolbar'
import { Avatar, Button, Field, Input, Modal, Segmented, Spinner, Textarea } from './ui'
import { cx, errMsg, timeAgo } from '../util'

const close = () => useApp.getState().setModal(null)
const sanitizeBranch = (s: string) => s.replace(/\s+/g, '-').replace(/[~^:?*[\\\]@{}]|\.\.|\/\/+/g, '')
const joinPath = (a: string, b: string) => `${a.replace(/[/\\]+$/, '')}/${b}`

function ErrorText({ error }: { error: string | null }) {
  return error ? <div className="mt-3 rounded-md border border-del/30 bg-del/10 px-3 py-2 text-xs whitespace-pre-wrap text-del">{error}</div> : null
}

// ─── Clone ──────────────────────────────────────────────────────────────────
function CloneModal({ initialUrl }: { initialUrl?: string }) {
  const { token, settings, addRepo, setModal, saveSettings } = useApp()
  const [tab, setTab] = useState<'github' | 'url'>(token && !initialUrl ? 'github' : 'url')
  const [repos, setRepos] = useState<GhRepo[] | null>(null)
  const [q, setQ] = useState('')
  const [url, setUrl] = useState(initialUrl ?? '')
  const [dir, setDir] = useState(settings.cloneDir)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (tab === 'github' && token && !repos) github.repos(token).then(setRepos).catch((e) => setError(errMsg(e)))
  }, [tab, token, repos])
  // Git's own progress line, while the clone runs.
  useEffect(() => {
    if (!busy) return
    const poll = setInterval(() => window.ramify.progress().then(setProgress), 250)
    return () => {
      clearInterval(poll)
      setProgress('')
    }
  }, [busy])

  const name = useMemo(() => url.trim().replace(/\/+$/, '').split(/[/:]/).pop()?.replace(/\.git$/, '') ?? '', [url])
  const dest = name ? joinPath(dir, name) : ''
  const filtered = (repos ?? []).filter((r) => r.full_name.toLowerCase().includes(q.toLowerCase()))

  const clone = async () => {
    if (busy || !url.trim() || !dest) return
    setBusy(true)
    setError(null)
    // "owner/repo" is short for the GitHub repository.
    const full = /^[\w.-]+\/[\w.-]+$/.test(url.trim()) ? `https://github.com/${url.trim().replace(/\.git$/, '')}.git` : url.trim()
    try {
      await inLine(() => git.clone(full, dest, token))
      if (dir !== settings.cloneDir) await saveSettings({ cloneDir: dir })
      await addRepo(dest)
      setModal(null)
      useApp.getState().toast('ok', `Cloned ${name}`)
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Clone a repository"
      onClose={close}
      busy={busy}
      width={580}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!url.trim() || !dest} onClick={clone}>
            {busy ? 'Cloning…' : 'Clone'}
          </Button>
        </>
      }
    >
      <div className="mb-3">
        <Segmented value={tab} onChange={setTab} options={[{ value: 'github', label: 'GitHub' }, { value: 'url', label: 'URL' }]} />
      </div>
      {tab === 'github' ? (
        !token ? (
          <div className="rounded-lg border border-line p-6 text-center text-[13px] text-muted">
            Sign in to browse your repositories.
            <div className="mt-3">
              <Button variant="primary" onClick={() => setModal({ kind: 'account' })}><LogIn size={14} /> Sign in</Button>
            </div>
          </div>
        ) : (
          <>
            <div className="relative mb-2">
              <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
              <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter your repositories" className="pl-7" />
            </div>
            <div className="h-[260px] overflow-y-auto rounded-lg border border-line">
              {!repos && !error && <div className="flex justify-center p-6"><Spinner /></div>}
              {filtered.map((r) => (
                <button
                  key={r.id}
                  onClick={() => setUrl(r.clone_url)}
                  className={cx('flex w-full items-center gap-2.5 border-b border-line/60 px-3 py-2 text-left', url === r.clone_url ? 'bg-accent-soft' : 'hover:bg-hover')}
                >
                  <Avatar name={r.owner.login} url={r.owner.avatar_url} size={20} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[13px]">
                      <span className="truncate">{r.full_name}</span>
                      {r.private && <Lock size={11} className="text-faint" />}
                    </div>
                    {r.description && <div className="truncate text-[11px] text-faint">{r.description}</div>}
                  </div>
                  <span className="flex items-center gap-2 text-[11px] text-faint">
                    {r.language}
                    {r.stargazers_count > 0 && <span className="flex items-center gap-0.5"><Star size={10} />{r.stargazers_count}</span>}
                    <span>{timeAgo(r.updated_at)}</span>
                  </span>
                  {url === r.clone_url && <Check size={14} className="text-accent" />}
                </button>
              ))}
            </div>
          </>
        )
      ) : (
        <Field label="Repository URL" hint="HTTPS or SSH, e.g. https://github.com/owner/repo, git@github.com:owner/repo.git, or just owner/repo">
          <Input autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/owner/repo.git" onKeyDown={(e) => e.key === 'Enter' && clone()} />
        </Field>
      )}
      <div className="mt-4">
        <Field label="Clone into" hint={dest ? <>Will clone to <span className="font-mono">{dest}</span></> : undefined}>
          <div className="flex gap-2">
            <Input value={dir} onChange={(e) => setDir(e.target.value)} />
            <Button onClick={async () => { const d = await window.ramify.pickFolder('Clone into…'); if (d) setDir(d) }}>
              <FolderOpen size={14} /> Browse
            </Button>
          </div>
        </Field>
      </div>
      {busy && (
        <div className="mt-4">
          <div className="h-1 overflow-hidden rounded-full bg-raised">
            <div className="h-full bg-accent transition-[width] duration-300" style={{ width: `${overallPercent(progress) || 0}%` }} />
          </div>
          <div className="mt-1.5 truncate font-mono text-[11px] text-faint">{progress.replace(/^remote:\s*/, '').replace(/\s+/g, ' ') || 'Starting…'}</div>
        </div>
      )}
      <ErrorText error={error} />
    </Modal>
  )
}

// ─── Create ─────────────────────────────────────────────────────────────────
function CreateModal({ path }: { path?: string }) {
  const { settings, addRepo, token, user } = useApp()
  const [name, setName] = useState(path ? (path.split(/[/\\]/).pop() ?? '') : '')
  const [description, setDescription] = useState('')
  const [dir, setDir] = useState(path ? path.replace(/[/\\][^/\\]*$/, '') : settings.cloneDir)
  const [readme, setReadme] = useState(true)
  const [ignoreList, setIgnoreList] = useState<string[]>([])
  const [licenses, setLicenses] = useState<{ key: string; name: string }[]>([])
  const [ignore, setIgnore] = useState('')
  const [license, setLicense] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dest = name.trim() ? joinPath(dir, name.trim()) : ''

  // GitHub has the .gitignore and license templates; without sign-in these two lists are hidden.
  useEffect(() => {
    if (!token) return
    github.gitignoreTemplates(token).then(setIgnoreList).catch(() => {})
    github.licenses(token).then(setLicenses).catch(() => {})
  }, [token])

  const create = async () => {
    if (busy || !dest) return
    setBusy(true)
    setError(null)
    try {
      await git.init(dest)
      if (readme) await git.writeFile(dest, 'README.md', `# ${name.trim()}\n${description.trim() ? `\n${description.trim()}\n` : ''}`)
      if (ignore && token) await git.writeFile(dest, '.gitignore', (await github.gitignore(token, ignore)).source)
      if (license && token) {
        const text = (await github.license(token, license)).body
        const holder = user?.name ?? user?.login ?? ''
        await git.writeFile(dest, 'LICENSE', text.replace(/\[year\]|\[yyyy\]/g, String(new Date().getFullYear())).replace(/\[fullname\]|\[name of copyright owner\]/g, holder))
      }
      if (readme || ignore || license) {
        await git.stageAll(dest)
        await git.commit(dest, 'Initial commit')
      }
      await addRepo(dest)
      close()
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Create a new repository"
      onClose={close}
      busy={busy}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!dest} onClick={create}>Create repository</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value.replace(/[/\\]/g, ''))} placeholder="my-project" onKeyDown={(e) => e.key === 'Enter' && create()} />
        </Field>
        <Field label="Description (optional)">
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What it's for, in a sentence" />
        </Field>
        <Field label="Location" hint={dest && <span className="font-mono">{dest}</span>}>
          <div className="flex gap-2">
            <Input value={dir} onChange={(e) => setDir(e.target.value)} />
            <Button onClick={async () => { const d = await window.ramify.pickFolder(); if (d) setDir(d) }}>
              <FolderOpen size={14} /> Browse
            </Button>
          </div>
        </Field>
        <label className="flex cursor-pointer items-center gap-2 text-[13px]">
          <input type="checkbox" checked={readme} onChange={(e) => setReadme(e.target.checked)} className="accent-[var(--accent)]" />
          Start with a README
        </label>
        {token && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Git ignore">
              <select value={ignore} onChange={(e) => setIgnore(e.target.value)} className="h-8 w-full rounded-md border border-line bg-bg px-2 text-[13px] outline-none focus:border-accent">
                <option value="">None</option>
                {ignoreList.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="License">
              <select value={license} onChange={(e) => setLicense(e.target.value)} className="h-8 w-full rounded-md border border-line bg-bg px-2 text-[13px] outline-none focus:border-accent">
                <option value="">None</option>
                {licenses.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
              </select>
            </Field>
          </div>
        )}
      </div>
      <ErrorText error={error} />
    </Modal>
  )
}

// ─── Account ────────────────────────────────────────────────────────────────
function AccountModal() {
  const { user, settings, signIn, signOut, setModal } = useApp()
  const [ghToken, setGhToken] = useState<string | null>(null)
  const [pat, setPat] = useState('')
  const [device, setDevice] = useState<DeviceCode | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const cancelled = useRef(false)

  useEffect(() => {
    if (!user) window.ramify.auth.ghCliToken().then(setGhToken)
    return () => {
      cancelled.current = true
    }
  }, [user])

  const attempt = async (label: string, token: string) => {
    setBusy(label)
    setError(null)
    try {
      await signIn(token)
      useApp.getState().toast('ok', 'Signed in to GitHub')
      close()
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(null)
    }
  }

  const startDevice = async () => {
    setError(null)
    setBusy('device')
    try {
      const d = await github.deviceStart(settings.githubClientId)
      setDevice(d)
      window.ramify.openExternal(d.verification_uri)
      let interval = d.interval
      const deadline = Date.now() + d.expires_in * 1000
      while (!cancelled.current && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, interval * 1000))
        const r = await github.devicePoll(settings.githubClientId, d.device_code)
        if (r.status === 'ok' && r.token) return attempt('device', r.token)
        if (r.status === 'slow_down') interval += 5
        if (r.status === 'error') throw new Error(r.error)
      }
      if (!cancelled.current) throw new Error('The code expired. Try again.')
    } catch (e) {
      setError(errMsg(e))
      setDevice(null)
      setBusy(null)
    }
  }

  if (user)
    return (
      <Modal title="GitHub account" onClose={close} footer={<Button variant="danger" onClick={async () => { await signOut(); close() }}>Sign out</Button>}>
        <div className="flex items-center gap-3">
          <Avatar name={user.login} url={user.avatar_url} size={48} />
          <div>
            <div className="text-[15px] font-semibold">{user.name ?? user.login}</div>
            <button className="text-[13px] text-muted hover:text-accent" onClick={() => window.ramify.openExternal(user.html_url)}>
              @{user.login} <ExternalLink size={11} className="inline" />
            </button>
          </div>
        </div>
        <p className="mt-4 text-xs text-faint">Your token is encrypted with your system keyring and only used to talk to GitHub and to authenticate HTTPS pushes.</p>
      </Modal>
    )

  return (
    <Modal title="Sign in to GitHub" onClose={close} busy={busy === 'gh' || busy === 'pat'} width={500}>
      <div className="space-y-3">
        {ghToken && (
          <button
            onClick={() => attempt('gh', ghToken)}
            className="flex w-full items-center gap-3 rounded-lg border border-accent/40 bg-accent-soft p-3 text-left hover:brightness-110"
          >
            <Terminal size={18} className="text-accent" />
            <div className="flex-1">
              <div className="text-[13px] font-semibold">Use your GitHub CLI login</div>
              <div className="text-xs text-muted">You're already signed in with <span className="font-mono">gh</span>. One click.</div>
            </div>
            {busy === 'gh' && <Spinner />}
          </button>
        )}

        <div className="rounded-lg border border-line p-3">
          <div className="flex items-center gap-3">
            <LogIn size={18} className="text-muted" />
            <div className="flex-1">
              <div className="text-[13px] font-semibold">Sign in with your browser</div>
              <div className="text-xs text-muted">
                {settings.githubClientId ? 'Authorize Ramify on github.com with a one-time code.' : 'Needs a GitHub OAuth App client ID in Settings.'}
              </div>
            </div>
            {settings.githubClientId ? (
              <Button size="sm" loading={busy === 'device' && !device} disabled={!!device} onClick={startDevice}>Continue</Button>
            ) : (
              <Button size="sm" onClick={() => setModal({ kind: 'settings', section: 'advanced' })}>Settings</Button>
            )}
          </div>
          {device && (
            <div className="mt-3 flex items-center gap-3 rounded-md bg-bg p-3">
              <span className="font-mono text-xl font-bold tracking-[0.2em] text-accent">{device.user_code}</span>
              <Button size="sm" variant="ghost" onClick={() => { navigator.clipboard.writeText(device.user_code); setCopied(true) }}>
                {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy'}
              </Button>
              <div className="flex-1" />
              <Spinner />
              <span className="text-xs text-muted">Waiting for approval…</span>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-line p-3">
          <div className="mb-2 flex items-center gap-3">
            <KeyRound size={18} className="text-muted" />
            <div className="flex-1">
              <div className="text-[13px] font-semibold">Personal access token</div>
              <div className="text-xs text-muted">
                Create one with <span className="font-mono">repo</span> scope at{' '}
                <button className="text-accent hover:underline" onClick={() => window.ramify.openExternal('https://github.com/settings/tokens/new?scopes=repo,read:org,workflow&description=Ramify')}>
                  github.com/settings/tokens
                </button>
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <Input type="password" value={pat} onChange={(e) => setPat(e.target.value)} placeholder="ghp_…" onKeyDown={(e) => e.key === 'Enter' && pat && attempt('pat', pat.trim())} />
            <Button variant="primary" disabled={!pat.trim()} loading={busy === 'pat'} onClick={() => attempt('pat', pat.trim())}>Sign in</Button>
          </div>
        </div>
      </div>
      <ErrorText error={error} />
    </Modal>
  )
}

// ─── Branches ───────────────────────────────────────────────────────────────
function NewBranchModal({ from }: { from?: string }) {
  const { repo, run } = useApp()
  const [name, setName] = useState('')
  const [checkout, setCheckout] = useState(true)
  if (!repo) return null
  const create = async () => {
    if (!name) return
    close()
    await run('Create branch', () => git.createBranch(repo.path, name, from, checkout), `Created ${name}`)
  }
  return (
    <Modal
      title="Create a branch"
      onClose={close}
      footer={
        <>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={!name} onClick={create}>Create branch</Button>
        </>
      }
    >
      <Field label="Name" hint={<>Based on <span className="font-mono">{from ? (from.length === 40 ? from.slice(0, 7) : from) : repo.branch}</span></>}>
        <Input autoFocus value={name} onChange={(e) => setName(sanitizeBranch(e.target.value))} placeholder="feature/my-change" onKeyDown={(e) => e.key === 'Enter' && create()} />
      </Field>
      <label className="mt-3 flex cursor-pointer items-center gap-2 text-[13px]">
        <input type="checkbox" checked={checkout} onChange={(e) => setCheckout(e.target.checked)} className="accent-[var(--accent)]" />
        Switch to the new branch
      </label>
    </Modal>
  )
}

function RenameBranchModal({ name: from }: { name: string }) {
  const { repo, run } = useApp()
  const [name, setName] = useState(from)
  if (!repo) return null
  const go = async () => {
    if (!name || name === from) return
    close()
    await run('Rename branch', () => git.renameBranch(repo.path, from, name), `Renamed to ${name}`)
  }
  return (
    <Modal title={`Rename ${from}`} onClose={close} footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" disabled={!name || name === from} onClick={go}>Rename</Button></>}>
      <Field label="New name">
        <Input autoFocus value={name} onChange={(e) => setName(sanitizeBranch(e.target.value))} onKeyDown={(e) => e.key === 'Enter' && go()} />
      </Field>
    </Modal>
  )
}

// ─── GitHub: PR / issue / publish ───────────────────────────────────────────
function NewIssueModal() {
  const { repo, token } = useApp()
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const gh = ghTarget(repo)
  if (!gh || !token) return null
  const create = async () => {
    setBusy(true)
    try {
      const i = await github.createIssue(token, gh.owner, gh.repo, { title, body })
      useApp.getState().toast('ok', `Created issue #${i.number}`)
      useApp.setState((s) => ({ githubRev: s.githubRev + 1 }))
      close()
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={`New issue in ${gh.owner}/${gh.repo}`} onClose={close} busy={busy} width={560} footer={<><Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button><Button variant="primary" loading={busy} disabled={!title.trim()} onClick={create}>Create issue</Button></>}>
      <div className="space-y-3">
        <Field label="Title"><Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Description"><Textarea rows={8} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      </div>
      <ErrorText error={error} />
    </Modal>
  )
}

function PublishModal() {
  const { repo, token, setModal } = useApp()
  const [name, setName] = useState(repo?.name ?? '')
  const [description, setDescription] = useState('')
  const [priv, setPriv] = useState(true)
  const [org, setOrg] = useState('')
  const [orgs, setOrgs] = useState<{ login: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (token) github.orgs(token).then(setOrgs).catch(() => {})
  }, [token])
  if (!repo) return null
  if (!token)
    return (
      <Modal title="Publish repository" onClose={close}>
        <p className="text-[13px] text-muted">Sign in to GitHub to publish this repository.</p>
        <Button className="mt-3" variant="primary" onClick={() => setModal({ kind: 'account' })}><LogIn size={14} /> Sign in</Button>
      </Modal>
    )
  const publish = async () => {
    setBusy(true)
    setError(null)
    try {
      const gh = await github.createRepo(token, { name, description, private: priv, org })
      await git.addRemote(repo.path, 'origin', gh.clone_url)
      await useApp.getState().refresh()
      // If the push fails, its own message says why; the repository is on GitHub and can be pushed again.
      if (repo.unborn || (await useApp.getState().push())) useApp.getState().toast('ok', `Published to ${gh.full_name}`)
      else useApp.getState().toast('info', `${gh.full_name} is on GitHub, but still empty`, 'Use the Publish branch button to try the push again.')
      // Unless the push opened another window (the fork offer), this one is done.
      if (useApp.getState().modal?.kind === 'publish') close()
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Publish to GitHub" onClose={close} busy={busy} footer={<><Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button><Button variant="primary" loading={busy} disabled={!name.trim()} onClick={publish}>Publish repository</Button></>}>
      <div className="space-y-3">
        <Field label="Name"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Description"><Input value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        {orgs.length > 0 && (
          <Field label="Organization">
            <select value={org} onChange={(e) => setOrg(e.target.value)} className="h-8 w-full rounded-md border border-line bg-bg px-2 text-[13px] outline-none focus:border-accent">
              <option value="">None (your own account)</option>
              {orgs.map((o) => <option key={o.login} value={o.login}>{o.login}</option>)}
            </select>
          </Field>
        )}
        <label className="flex cursor-pointer items-center gap-2 text-[13px]">
          <input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} className="accent-[var(--accent)]" />
          Keep this repository private
        </label>
      </div>
      <ErrorText error={error} />
    </Modal>
  )
}

function ConfirmModal({ m }: { m: Extract<ModalT, { kind: 'confirm' }> }) {
  return (
    <Modal
      title={m.title}
      onClose={close}
      width={440}
      footer={
        <>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          {m.alt && <Button onClick={() => { close(); m.alt!.onClick() }}>{m.alt.label}</Button>}
          <Button autoFocus variant={m.danger ? 'danger' : 'primary'} onClick={() => { close(); m.onConfirm() }}>{m.confirmLabel}</Button>
        </>
      }
    >
      <div className="text-[13px] leading-relaxed text-muted">{m.message}</div>
    </Modal>
  )
}

export function Modals() {
  const modal = useApp((s) => s.modal)
  if (!modal) return null
  switch (modal.kind) {
    case 'clone': return <CloneModal initialUrl={modal.url} />
    case 'create': return <CreateModal path={modal.path} />
    case 'account': return <AccountModal />
    case 'settings': return <SettingsModal section={modal.section} />
    case 'repoSettings': return <RepoSettingsModal />
    case 'about': return <AboutModal />
    case 'shortcuts': return <ShortcutsModal />
    case 'newBranch': return <NewBranchModal from={modal.from} />
    case 'renameBranch': return <RenameBranchModal name={modal.name} />
    case 'deleteBranch': return <DeleteBranchModal name={modal.name} />
    case 'switchBranch': return <SwitchBranchModal name={modal.name} remote={modal.remote} />
    case 'merge': return <MergeModal mode={modal.mode} branch={modal.branch} />
    case 'createPr': return <CreatePrModal />
    case 'newIssue': return <NewIssueModal />
    case 'publish': return <PublishModal />
    case 'fork': return <ForkModal />
    case 'checks': return <ChecksModal />
    case 'conflicts': return <ConflictsModal />
    case 'createTag': return <CreateTagModal sha={modal.sha} />
    case 'squash': return <SquashModal shas={modal.shas} target={modal.target} />
    case 'cherryPick': return <CherryPickModal shas={modal.shas} />
    case 'stash': return <StashModal index={modal.index} />
    case 'confirm': return <ConfirmModal m={modal} />
    case 'palette': return null
  }
}
