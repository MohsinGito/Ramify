import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowUp, Download, FolderGit2, GitBranchPlus, History, Moon, RefreshCw, Search, Settings, FileDiff, GitBranch, Archive, GitPullRequest, CircleDot, Code2, TerminalSquare } from 'lucide-react'
import { git } from '../api'
import { useApp, type View } from '../store'
import { Kbd } from './ui'
import { cx } from '../util'

interface Cmd {
  id: string
  label: string
  hint?: string
  icon: React.ReactNode
  run(): void
}

export function Palette({ onClose }: { onClose(): void }) {
  const s = useApp()
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)

  const commands = useMemo<Cmd[]>(() => {
    const repo = s.repo
    const view = (v: View, label: string, icon: React.ReactNode, key: string): Cmd => ({ id: 'view:' + v, label: `Go to ${label}`, hint: key, icon, run: () => s.setView(v) })
    const list: Cmd[] = []
    if (repo) {
      list.push(
        view('changes', 'Changes', <FileDiff size={14} />, 'Ctrl 1'),
        view('history', 'History', <History size={14} />, 'Ctrl 2'),
        view('branches', 'Branches', <GitBranch size={14} />, 'Ctrl 3'),
        view('stashes', 'Stashes', <Archive size={14} />, 'Ctrl 4'),
        view('pulls', 'Pull requests', <GitPullRequest size={14} />, 'Ctrl 5'),
        view('issues', 'Issues', <CircleDot size={14} />, 'Ctrl 6'),
        { id: 'fetch', label: 'Fetch', icon: <RefreshCw size={14} />, hint: 'Ctrl Shift F', run: () => s.run('Fetch', () => git.fetch(repo.path, s.token)) },
        { id: 'pull', label: 'Pull', icon: <ArrowDown size={14} />, hint: 'Ctrl Shift L', run: () => s.run('Pull', () => git.pull(repo.path, s.token), 'Pulled') },
        { id: 'push', label: 'Push', icon: <ArrowUp size={14} />, hint: 'Ctrl Shift P', run: () => s.run('Push', () => git.push(repo.path, s.token), 'Pushed') },
        { id: 'branch', label: 'New branch…', icon: <GitBranchPlus size={14} />, hint: 'Ctrl Shift N', run: () => s.setModal({ kind: 'newBranch' }) },
        { id: 'editor', label: 'Open in editor', icon: <Code2 size={14} />, run: () => window.ramify.openInEditor(repo.path) },
        { id: 'terminal', label: 'Open in terminal', icon: <TerminalSquare size={14} />, run: () => window.ramify.openTerminal(repo.path) }
      )
    }
    list.push(
      { id: 'clone', label: 'Clone repository…', icon: <Download size={14} />, run: () => s.setModal({ kind: 'clone' }) },
      { id: 'add', label: 'Add local repository…', icon: <FolderGit2 size={14} />, run: async () => { const d = await window.ramify.pickFolder(); if (d) s.addRepo(d) } },
      { id: 'theme', label: `Switch to ${s.settings.theme === 'light' ? 'dark' : 'light'} theme`, icon: <Moon size={14} />, run: () => s.saveSettings({ theme: s.settings.theme === 'light' ? 'dark' : 'light' }) },
      { id: 'settings', label: 'Settings', icon: <Settings size={14} />, hint: 'Ctrl ,', run: () => s.setModal({ kind: 'settings' }) }
    )
    for (const r of s.settings.repos) {
      if (r !== repo?.path) list.push({ id: 'repo:' + r, label: `Switch to ${r.split(/[/\\]/).pop()}`, hint: r, icon: <FolderGit2 size={14} />, run: () => s.openRepo(r) })
    }
    return list
  }, [s])

  const filtered = useMemo(() => {
    const t = q.toLowerCase().trim()
    if (!t) return commands
    // Simple subsequence fuzzy match.
    return commands.filter((c) => {
      let i = 0
      for (const ch of c.label.toLowerCase()) if (ch === t[i]) i++
      return i === t.length
    })
  }, [commands, q])

  useEffect(() => setHi(0), [q])

  const exec = (c?: Cmd) => {
    if (!c) return
    onClose()
    c.run()
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-center bg-black/40 pt-[14vh]" onMouseDown={onClose}>
      <div className="pop-in h-fit w-[560px] max-w-[92vw] overflow-hidden rounded-xl border border-line bg-panel shadow-2xl shadow-black/50" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search size={15} className="text-faint" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, filtered.length - 1)) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)) }
              else if (e.key === 'Enter') exec(filtered[hi])
              else if (e.key === 'Escape') onClose()
            }}
            placeholder="Type a command or repository…"
            className="h-11 flex-1 bg-transparent text-[14px] outline-none placeholder:text-faint"
          />
          <Kbd>Esc</Kbd>
        </div>
        <div className="max-h-[360px] overflow-y-auto p-1">
          {filtered.length === 0 && <div className="p-4 text-center text-xs text-faint">No matching commands</div>}
          {filtered.map((c, i) => (
            <button
              key={c.id}
              onMouseEnter={() => setHi(i)}
              onClick={() => exec(c)}
              className={cx('flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px]', i === hi && 'bg-hover')}
            >
              <span className="text-muted">{c.icon}</span>
              <span className="flex-1 truncate">{c.label}</span>
              {c.hint && <span className="max-w-[220px] truncate font-mono text-[11px] text-faint">{c.hint}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body
  )
}
