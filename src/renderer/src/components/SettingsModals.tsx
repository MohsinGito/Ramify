import { useEffect, useRef, useState } from 'react'
import { ExternalLink, FolderOpen, LogIn, Monitor, Moon, Sun, Check } from 'lucide-react'
import type { Identity, Prompts, Settings, UpdateState } from '@shared/types'
import { git } from '../api'
import { ACTIONS } from '../actions'
import { useApp } from '../store'
import { ErrorText } from './BranchModals'
import { Logo } from './Logo'
import { Avatar, Button, Field, Input, Keys, Modal, Segmented, Textarea } from './ui'
import { cx, errMsg } from '../util'

const close = () => useApp.getState().setModal(null)
const REPO_URL = 'https://github.com/MohsinGito/Ramify'

function Switch({ label, sub, on, onChange }: { label: string; sub?: string; on: boolean; onChange(v: boolean): void }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 py-1.5">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 accent-[var(--accent)]" />
      <span>
        <span className="block text-[13px]">{label}</span>
        {sub && <span className="text-xs text-muted">{sub}</span>}
      </span>
    </label>
  )
}

function ProgramPicker({ label, value, found, onChange }: { label: string; value: string | null; found: string[]; onChange(v: string | null): void }) {
  const options = [...new Set([...found, ...(value ? [value] : [])])]
  return (
    <Field label={label} hint={found.length ? undefined : 'None found on this computer. Choose a program yourself.'}>
      <div className="flex gap-2">
        <select
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value || null)}
          className="h-8 flex-1 rounded-md border border-line bg-bg px-2 text-[13px] outline-none focus:border-accent"
        >
          <option value="">Find one automatically</option>
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
        <Button onClick={async () => { const p = await window.ramify.pickProgram(); if (p) onChange(p) }}>Choose…</Button>
      </div>
    </Field>
  )
}

const SECTIONS = ['Accounts', 'Integrations', 'Git', 'Appearance', 'Notifications', 'Prompts', 'Advanced'] as const

export function SettingsModal({ section: initial }: { section?: string }) {
  const { settings, saveSettings, repo, user, setModal, signOut } = useApp()
  const [section, setSection] = useState<(typeof SECTIONS)[number]>((SECTIONS.find((s) => s.toLowerCase() === initial) ?? 'Accounts'))
  const [identity, setIdentity] = useState<Identity>({ name: '', email: '', local: false })
  const [defaultBranch, setDefaultBranch] = useState('')
  const [clientId, setClientId] = useState(settings.githubClientId)
  const [cloneDir, setCloneDir] = useState(settings.cloneDir)
  const [apps, setApps] = useState<{ editors: string[]; terminals: string[] }>({ editors: [], terminals: [] })
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    git.identity('').then(setIdentity).catch(() => {})
    git.getGlobal('init.defaultBranch').then((b) => setDefaultBranch(b ?? 'main')).catch(() => {})
    window.ramify.findApps().then(setApps)
  }, [])

  const save = async (patch?: Partial<Settings>) => {
    setError(null)
    try {
      if (patch) await saveSettings(patch)
      setSaved(true)
      setTimeout(() => setSaved(false), 1500)
    } catch (e) {
      setError(errMsg(e))
    }
  }
  const saveGit = async () => {
    setError(null)
    try {
      if (identity.name?.trim() && identity.email?.trim()) await git.setIdentity(repo?.path ?? '', identity.name.trim(), identity.email.trim())
      await git.setGlobal('init.defaultBranch', defaultBranch)
      await save()
    } catch (e) {
      setError(errMsg(e))
    }
  }
  const prompt = (key: keyof Prompts, v: boolean) => save({ prompts: { ...settings.prompts, [key]: v } })

  return (
    <Modal title="Settings" onClose={close} width={720}>
      <div className="-m-4 flex min-h-[420px]">
        <nav className="w-44 shrink-0 border-r border-line p-2">
          {SECTIONS.map((s) => (
            <button key={s} onClick={() => setSection(s)} className={cx('block w-full rounded-md px-2.5 py-1.5 text-left text-[13px]', section === s ? 'bg-accent-soft font-medium text-fg' : 'text-muted hover:bg-hover hover:text-fg')}>
              {s}
            </button>
          ))}
        </nav>
        <div className="min-w-0 flex-1 space-y-4 p-5">
          {section === 'Accounts' &&
            (user ? (
              <div className="flex items-center gap-3">
                <Avatar name={user.login} url={user.avatar_url} size={44} />
                <div className="flex-1">
                  <div className="text-[14px] font-semibold">{user.name ?? user.login}</div>
                  <div className="text-xs text-muted">@{user.login} on GitHub</div>
                </div>
                <Button variant="danger" onClick={signOut}>Sign out</Button>
              </div>
            ) : (
              <div>
                <p className="mb-3 text-[13px] text-muted">Sign in to clone your repositories, open pull requests and see checks.</p>
                <Button variant="primary" onClick={() => setModal({ kind: 'account' })}><LogIn size={14} /> Sign in to GitHub</Button>
              </div>
            ))}

          {section === 'Integrations' && (
            <>
              <ProgramPicker label="Editor" value={settings.editor} found={apps.editors} onChange={(editor) => save({ editor })} />
              <ProgramPicker label="Terminal" value={settings.terminal} found={apps.terminals} onChange={(terminal) => save({ terminal })} />
            </>
          )}

          {section === 'Git' && (
            <>
              <p className="text-xs text-muted">Used for every repository, unless one has its own (Repository → Repository settings).</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Name"><Input value={identity.name ?? ''} onChange={(e) => setIdentity({ ...identity, name: e.target.value })} /></Field>
                <Field label="Email"><Input value={identity.email ?? ''} onChange={(e) => setIdentity({ ...identity, email: e.target.value })} /></Field>
              </div>
              <Field label="Default branch name for new repositories">
                <Input value={defaultBranch} onChange={(e) => setDefaultBranch(e.target.value)} placeholder="main" />
              </Field>
              <Button variant="primary" onClick={saveGit}>{saved ? <><Check size={14} /> Saved</> : 'Save'}</Button>
            </>
          )}

          {section === 'Appearance' && (
            <>
              <div className="text-xs font-medium text-muted">Theme</div>
              <div className="grid grid-cols-3 gap-3">
                {([['dark', 'Dark', <Moon key="d" size={16} />], ['light', 'Light', <Sun key="l" size={16} />], ['system', 'System', <Monitor key="s" size={16} />]] as const).map(([v, label, icon]) => (
                  <button key={v} onClick={() => save({ theme: v })} className={cx('overflow-hidden rounded-lg border-2 text-left', settings.theme === v ? 'border-accent' : 'border-line hover:border-line-strong')}>
                    <div className={cx('flex h-16 gap-1 p-2', v === 'light' ? 'light bg-panel' : v === 'dark' ? 'bg-bg' : 'bg-raised')}>
                      <span className="w-1/3 rounded bg-hover" />
                      <span className="flex flex-1 flex-col gap-1">
                        <span className="h-2 w-3/4 rounded bg-line-strong" />
                        <span className="h-2 w-1/2 rounded bg-accent" />
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 px-2 py-1.5 text-xs">{icon} {label}</div>
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[13px]">Diff layout</span>
                <Segmented value={settings.diffMode} onChange={(diffMode) => save({ diffMode })} options={[{ value: 'unified', label: 'Unified' }, { value: 'split', label: 'Split' }]} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[13px]">Tab size in diffs</span>
                <Segmented value={String(settings.tabSize)} onChange={(v) => save({ tabSize: Number(v) })} options={['2', '4', '8'].map((v) => ({ value: v, label: v }))} />
              </div>
            </>
          )}

          {section === 'Notifications' && (
            <Switch
              label="Show notifications"
              sub="When checks fail or someone reviews a pull request on the branch you're on."
              on={settings.notifications}
              onChange={(notifications) => save({ notifications })}
            />
          )}

          {section === 'Prompts' && (
            <>
              <p className="text-xs text-muted">Ask "are you sure?" before:</p>
              <Switch label="Discarding changes" on={settings.prompts.discard} onChange={(v) => prompt('discard', v)} />
              <Switch label="Force pushing" on={settings.prompts.forcePush} onChange={(v) => prompt('forcePush', v)} />
              <Switch label="Removing a repository from the list" on={settings.prompts.removeRepo} onChange={(v) => prompt('removeRepo', v)} />
              <Switch label="Stopping a merge, rebase or cherry-pick" on={settings.prompts.abort} onChange={(v) => prompt('abort', v)} />
              <div className="pt-2">
                <div className="mb-1.5 text-[13px]">When switching branch with uncommitted changes</div>
                <Segmented
                  value={settings.switchBehavior}
                  onChange={(switchBehavior) => save({ switchBehavior })}
                  options={[{ value: 'ask', label: 'Ask me' }, { value: 'leave', label: 'Leave them on the branch' }, { value: 'bring', label: 'Bring them along' }]}
                />
              </div>
            </>
          )}

          {section === 'Advanced' && (
            <>
              <Switch
                label="Check for new commits in the background"
                sub="Ramify fetches every few minutes while it's open, so the counts on the sync button stay fresh."
                on={settings.backgroundFetch}
                onChange={(backgroundFetch) => save({ backgroundFetch })}
              />
              <Field label="Clone folder">
                <div className="flex gap-2">
                  <Input value={cloneDir} onChange={(e) => { setCloneDir(e.target.value); save({ cloneDir: e.target.value.trim() }) }} />
                  <Button onClick={async () => { const d = await window.ramify.pickFolder(); if (d) { setCloneDir(d); save({ cloneDir: d }) } }}><FolderOpen size={14} /></Button>
                </div>
              </Field>
              <Field label="GitHub OAuth App client ID" hint={<>Optional, enables "Sign in with your browser". Create an OAuth App with <b>Device Flow</b> on at github.com/settings/developers.</>}>
                <Input value={clientId} onChange={(e) => { setClientId(e.target.value); save({ githubClientId: e.target.value.trim() }) }} placeholder="Ov23li…" />
              </Field>
            </>
          )}
          <ErrorText error={error} />
        </div>
      </div>
    </Modal>
  )
}

export function RepoSettingsModal() {
  const { repo, settings, saveSettings, refresh } = useApp()
  const [section, setSection] = useState('Remote')
  const [url, setUrl] = useState(repo?.remoteUrl ?? '')
  const [ignore, setIgnore] = useState<string | null>(null)
  const savedIgnore = useRef('')
  const [identity, setIdentity] = useState<Identity | null>(null)
  const [local, setLocal] = useState(false)
  const [fork, setFork] = useState(repo ? (settings.forkBehavior[repo.path] ?? 'contribute') : 'contribute')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!repo) return
    git.readFile(repo.path, '.gitignore').then((text) => {
      savedIgnore.current = text
      setIgnore(text)
    }).catch(() => setIgnore(''))
    git.identity(repo.path).then((i) => {
      setIdentity(i)
      setLocal(i.local)
    })
  }, [repo?.path])
  if (!repo) return null
  const sections = ['Remote', 'Ignored files', 'Git config', ...(repo.upstreamGithub ? ['Fork behavior'] : [])]
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      if (repo.remote && url.trim() && url.trim() !== repo.remoteUrl) await git.setRemoteUrl(repo.path, repo.remote, url.trim())
      if (!repo.remote && url.trim()) await git.addRemote(repo.path, 'origin', url.trim())
      // Only when it was edited: saving something else mustn't create an empty .gitignore.
      if (ignore !== null && ignore !== savedIgnore.current) await git.writeFile(repo.path, '.gitignore', ignore)
      if (identity) {
        if (local && identity.name?.trim() && identity.email?.trim()) await git.setIdentity(repo.path, identity.name.trim(), identity.email.trim(), true)
        else if (!local && identity.local) await git.useGlobalIdentity(repo.path)
      }
      if (repo.upstreamGithub) await saveSettings({ forkBehavior: { ...settings.forkBehavior, [repo.path]: fork } })
      await refresh()
      close()
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={`Repository settings · ${repo.name}`} onClose={close} busy={busy} width={680} footer={<><Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>Save</Button></>}>
      <div className="-m-4 flex min-h-[340px]">
        <nav className="w-40 shrink-0 border-r border-line p-2">
          {sections.map((s) => (
            <button key={s} onClick={() => setSection(s)} className={cx('block w-full rounded-md px-2.5 py-1.5 text-left text-[13px]', section === s ? 'bg-accent-soft font-medium text-fg' : 'text-muted hover:bg-hover hover:text-fg')}>
              {s}
            </button>
          ))}
        </nav>
        <div className="min-w-0 flex-1 space-y-3 p-5">
          {section === 'Remote' && (
            <Field label={`Address of ${repo.remote ?? 'origin'}`} hint="Where this repository pushes and pulls.">
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/owner/repo.git" />
            </Field>
          )}
          {section === 'Ignored files' && (
            <Field label=".gitignore" hint="One pattern per line. Files that match never show up as changes.">
              <Textarea rows={12} value={ignore ?? ''} onChange={(e) => setIgnore(e.target.value)} className="font-mono text-xs" placeholder={'node_modules/\n*.log'} />
            </Field>
          )}
          {section === 'Git config' && identity && (
            <>
              <Switch label="Use my global name and email" sub="The ones in Settings → Git." on={!local} onChange={(v) => setLocal(!v)} />
              <Switch label="Use a different name and email just for this repository" on={local} onChange={setLocal} />
              {local && (
                <div className="grid grid-cols-2 gap-3 pl-7">
                  <Field label="Name"><Input value={identity.name ?? ''} onChange={(e) => setIdentity({ ...identity, name: e.target.value })} /></Field>
                  <Field label="Email"><Input value={identity.email ?? ''} onChange={(e) => setIdentity({ ...identity, email: e.target.value })} /></Field>
                </div>
              )}
            </>
          )}
          {section === 'Fork behavior' && repo.upstreamGithub && (
            <>
              <p className="text-[13px] text-muted">This repository is a fork of {repo.upstreamGithub.owner}/{repo.upstreamGithub.repo}. Where should pull requests and issues go?</p>
              <Switch label="To the parent project" sub={`${repo.upstreamGithub.owner}/${repo.upstreamGithub.repo}`} on={fork === 'contribute'} onChange={() => setFork('contribute')} />
              <Switch label="To my fork" sub={repo.github ? `${repo.github.owner}/${repo.github.repo}` : undefined} on={fork === 'own'} onChange={() => setFork('own')} />
            </>
          )}
          <ErrorText error={error} />
        </div>
      </div>
    </Modal>
  )
}

export function AboutModal() {
  const [core, setCore] = useState('')
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<UpdateState | null>(null)
  useEffect(() => {
    window.ramify.coreVersion().then(setCore)
  }, [])
  const check = async () => {
    setChecking(true)
    setResult(await window.ramify.checkForUpdates().catch((e): UpdateState => ({ kind: 'error', version: '', message: errMsg(e) })))
    setChecking(false)
  }
  return (
    <Modal title="About Ramify" onClose={close} width={420}>
      <div className="flex flex-col items-center gap-2 py-2 text-center">
        <Logo size={56} />
        <div className="text-lg font-semibold">Ramify</div>
        <div className="text-[13px] text-muted">Version {window.ramify.appVersion}</div>
        <div className="font-mono text-[11px] text-faint">{core}</div>
        <button className="mt-1 flex items-center gap-1 text-xs text-accent hover:underline" onClick={() => window.ramify.openExternal(`${REPO_URL}/releases`)}>
          Release notes <ExternalLink size={11} />
        </button>
        <Button className="mt-3" loading={checking} onClick={check}>Check for updates</Button>
        {result && (
          <div className="text-xs text-muted">
            {result.kind === 'none' ? "You're on the newest version." : result.kind === 'error' ? "Couldn't check for updates. Try again later." : `Ramify ${result.version} is out. Use the Update button at the top of the repository list.`}
          </div>
        )}
      </div>
    </Modal>
  )
}

export function ShortcutsModal() {
  const extra = [
    { label: 'Command palette', keys: 'Ctrl K' },
    { label: 'Commit', keys: 'Ctrl Enter' },
    { label: 'Tick or untick highlighted files', keys: 'Space' }
  ]
  return (
    <Modal title="Keyboard shortcuts" onClose={close} width={520}>
      <div className="divide-y divide-line/60">
        {[...extra, ...ACTIONS.filter((a) => a.keys)].map((a) => (
          <div key={a.label} className="flex items-center justify-between py-1.5 text-[13px]">
            <span>{a.label}</span>
            <Keys keys={a.keys!} />
          </div>
        ))}
      </div>
    </Modal>
  )
}
