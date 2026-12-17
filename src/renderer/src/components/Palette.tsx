import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowUp, Download, FolderGit2, GitBranchPlus, History, Moon, RefreshCw, Search, Settings, FileDiff, GitBranch, Archive, GitPullRequest, CircleDot, Code2, TerminalSquare, Command, GitMerge, ExternalLink } from 'lucide-react'
import { ACTIONS, runAction } from '../actions'
import { useApp } from '../store'
import { Kbd } from './ui'
import { cx } from '../util'

const ICONS: Record<string, React.ReactNode> = {
  'view-changes': <FileDiff size={14} />,
  'view-history': <History size={14} />,
  'view-branches': <GitBranch size={14} />,
  'view-stashes': <Archive size={14} />,
  'view-pulls': <GitPullRequest size={14} />,
  'view-issues': <CircleDot size={14} />,
  fetch: <RefreshCw size={14} />,
  pull: <ArrowDown size={14} />,
  push: <ArrowUp size={14} />,
  'new-branch': <GitBranchPlus size={14} />,
  merge: <GitMerge size={14} />,
  editor: <Code2 size={14} />,
  terminal: <TerminalSquare size={14} />,
  clone: <Download size={14} />,
  'add-local': <FolderGit2 size={14} />,
  'view-github': <ExternalLink size={14} />,
  settings: <Settings size={14} />
}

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
  const listRef = useRef<HTMLDivElement>(null)
  /** Move the highlight with the keyboard, scrolling it into view. */
  const move = (to: number) => {
    const i = Math.max(0, Math.min(to, filtered.length - 1))
    setHi(i)
    listRef.current?.children[i]?.scrollIntoView({ block: 'nearest' })
  }

  const commands = useMemo<Cmd[]>(() => {
    const repo = s.repo
    const list: Cmd[] = ACTIONS.filter((a) => !a.needs || (a.needs === 'repo' ? repo : repo?.github)).map((a) => ({
      id: a.id,
      label: a.label,
      hint: a.keys,
      icon: ICONS[a.id] ?? <Command size={14} />,
      run: () => runAction(a.id)
    }))
    list.push({ id: 'theme', label: `Switch to ${s.settings.theme === 'light' ? 'dark' : 'light'} theme`, icon: <Moon size={14} />, run: () => s.saveSettings({ theme: s.settings.theme === 'light' ? 'dark' : 'light' }) })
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
              if (e.key === 'ArrowDown') { e.preventDefault(); move(hi + 1) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); move(hi - 1) }
              else if (e.key === 'Enter') exec(filtered[hi])
              else if (e.key === 'Escape') onClose()
            }}
            placeholder="Type a command or repository…"
            className="h-11 flex-1 bg-transparent text-[14px] outline-none placeholder:text-faint"
          />
          <Kbd>Esc</Kbd>
        </div>
        <div ref={listRef} className="max-h-[360px] overflow-y-auto p-1">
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
