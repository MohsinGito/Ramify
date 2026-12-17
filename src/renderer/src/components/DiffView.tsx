import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { FileWarning, Binary, FileText, ChevronsUpDown, Copy, Undo2, Expand, CornerDownLeft } from 'lucide-react'
import type { DiffLine, FileDiff, Hunk, ImagePair } from '@shared/types'
import type { DiffView } from '../api'
import { git } from '../api'
import { useApp } from '../store'
import { Empty, Segmented, Spinner, useContextMenu, type MenuItem } from './ui'
import { cx, splitPath } from '../util'

const sign = { add: '+', del: '-', ctx: ' ', meta: '' } as const
const WHOLE_FILE = 1_000_000

/** A changed line's id for picking: `-<old line>` or `+<new line>`. */
export const lineKey = (l: DiffLine) => (l.kind === 'del' ? `-${l.oldNo}` : `+${l.newNo}`)
const isChange = (l: DiffLine) => l.kind === 'add' || l.kind === 'del'

/** Ticking and throwing away single lines (the Changes screen only). */
export interface Picking {
  /** Whether this changed line is ticked for the next commit. */
  picked(key: string): boolean
  toggle(keys: string[], on: boolean): void
  discard(keys: string[], what: string): void
}

/** The diff's display options: whitespace from Settings, context grown by the expand arrows. */
export function useDiffView(resetKey: unknown) {
  const ignoreWhitespace = useApp((s) => s.settings.hideWhitespace)
  const [context, setContext] = useState(3)
  useEffect(() => setContext(3), [resetKey])
  const view: DiffView = { ignoreWhitespace, context }
  return {
    view,
    expand: () => setContext((c) => (c >= WHOLE_FILE ? c : c + 20)),
    expandAll: () => setContext(WHOLE_FILE)
  }
}

/** Runs of changed lines inside a hunk ("blocks"), by the index of their first line. */
function blocksOf(hunk: Hunk): Map<number, string[]> {
  const out = new Map<number, string[]>()
  let start = -1
  hunk.lines.forEach((l, i) => {
    if (isChange(l)) {
      if (start < 0) {
        start = i
        out.set(i, [])
      }
      out.get(start)!.push(lineKey(l))
    } else start = -1
  })
  return out
}

interface PickState {
  picked(l: DiffLine): boolean
  down(l: DiffLine, e: React.MouseEvent): void
  enter(l: DiffLine): void
  block(keys: string[]): void
  blockState(keys: string[]): 'all' | 'some' | 'none'
  /** `l` is the line that was right-clicked, or null for the block bar. */
  menu(l: DiffLine | null, block: string[], e: React.MouseEvent): void
}

type Picked = { on: boolean; keys: Set<string> }

/** Click, drag and right-click handling for line picking. */
function usePickState(picking?: Picking): { pick: PickState | null; node: React.ReactNode } {
  const [drag, setDrag] = useState<Picked | null>(null)
  const dragRef = useRef(drag)
  dragRef.current = drag
  const pickingRef = useRef(picking)
  pickingRef.current = picking
  const menu = useContextMenu()

  useEffect(() => {
    if (!drag) return
    const up = () => {
      const d = dragRef.current
      setDrag(null)
      if (d) pickingRef.current?.toggle([...d.keys], d.on)
    }
    window.addEventListener('mouseup', up)
    return () => window.removeEventListener('mouseup', up)
  }, [drag])

  if (!picking) return { pick: null, node: null }
  const isPicked = (k: string) => (drag?.keys.has(k) ? drag.on : picking.picked(k))
  return {
    node: menu.node,
    pick: {
      picked: (l: DiffLine) => isPicked(lineKey(l)),
      down: (l: DiffLine, e: React.MouseEvent) => {
        if (e.button !== 0) return
        e.preventDefault()
        setDrag({ on: !isPicked(lineKey(l)), keys: new Set([lineKey(l)]) })
      },
      enter: (l: DiffLine) => {
        if (drag && !drag.keys.has(lineKey(l))) setDrag({ on: drag.on, keys: new Set([...drag.keys, lineKey(l)]) })
      },
      block: (keys: string[]) => picking.toggle(keys, !keys.every(isPicked)),
      blockState: (keys: string[]) => {
        const n = keys.filter(isPicked).length
        return n === keys.length ? 'all' : n ? 'some' : 'none'
      },
      menu: (l: DiffLine | null, block: string[], e: React.MouseEvent) => {
        const what = block.length === 1 ? 'this line' : `these ${block.length} lines`
        const items: MenuItem[] = l
          ? [{ label: l.kind === 'add' ? 'Discard added line…' : 'Discard removed line…', icon: <Undo2 size={14} />, danger: true, onClick: () => picking.discard([lineKey(l)], 'this line') }]
          : [{ label: `Discard ${what}…`, icon: <Undo2 size={14} />, danger: true, onClick: () => picking.discard(block, what) }]
        menu.open(e, items)
      }
    }
  }
}

function Gutter({ n, line, pick, tone }: { n: number | null; line?: DiffLine; pick: PickState | null; tone?: string | false }) {
  const active = pick && line && isChange(line)
  const picked = active && pick.picked(line)
  return (
    <td
      onMouseDown={active ? (e) => pick.down(line, e) : undefined}
      onMouseEnter={active ? () => pick.enter(line) : undefined}
      onContextMenu={active ? (e) => pick.menu(line, [lineKey(line)], e) : undefined}
      title={active ? (picked ? 'In the next commit. Click to leave it out.' : 'Left out. Click to include it.') : undefined}
      className={cx(
        'gutter w-[1%] min-w-[44px] px-2 text-right align-top font-mono text-[11px] text-faint select-none',
        active && 'cursor-pointer',
        tone,
        picked && 'gutter-picked'
      )}
    >
      {n ?? ''}
    </td>
  )
}

/** The thin bar left of a block of changes: ticks or unticks the whole block. */
function BlockBar({ keys, pick, rows }: { keys: string[] | undefined; pick: PickState | null; rows: number }) {
  if (!pick) return null
  if (!keys) return null
  const state = pick.blockState(keys)
  return (
    <td
      rowSpan={rows}
      onClick={() => pick.block(keys)}
      onContextMenu={(e) => {
        e.preventDefault()
        pick.menu(null, keys, e)
      }}
      title={state === 'all' ? 'Leave this block out of the next commit' : 'Put this whole block in the next commit'}
      className={cx('block-bar w-[6px] min-w-[6px] cursor-pointer p-0', state === 'all' && 'block-all', state === 'some' && 'block-some')}
    />
  )
}

function MetaRow({ text, cols }: { text: string; cols: number }) {
  return (
    <tr>
      <td colSpan={cols} className="px-3 font-mono text-[11px] text-faint italic">
        <CornerDownLeft size={11} className="mr-1 inline" />
        {/newline/i.test(text) ? 'No newline at end of file' : text.replace(/^\\\s*/, '')}
      </td>
    </tr>
  )
}

function HunkHeader({ hunk, cols, onExpand }: { hunk: Hunk; cols: number; onExpand?: () => void }) {
  return (
    <tr className="bg-info/6">
      <td colSpan={cols} className="px-3 py-1 font-mono text-[11px] text-info/80">
        {onExpand && (
          <button onClick={onExpand} title="Show more lines around this change" className="mr-2 inline-flex items-center rounded px-1 align-middle text-info hover:bg-info/15">
            <ChevronsUpDown size={12} />
          </button>
        )}
        {hunk.header}
      </td>
    </tr>
  )
}

function UnifiedHunk({ hunk, pick, onExpand }: { hunk: Hunk; pick: PickState | null; onExpand?: () => void }) {
  const blocks = useMemo(() => blocksOf(hunk), [hunk])
  const cols = pick ? 4 : 3
  let inBlock = false
  return (
    <>
      <HunkHeader hunk={hunk} cols={cols} onExpand={onExpand} />
      {hunk.lines.map((l, i) => {
        if (l.kind === 'meta') return <MetaRow key={i} text={l.text} cols={cols} />
        const keys = blocks.get(i)
        const startsBlock = !!keys
        if (startsBlock) inBlock = true
        else if (!isChange(l)) inBlock = false
        return (
          <tr key={i} className={cx(l.kind === 'add' && 'diff-add', l.kind === 'del' && 'diff-del')}>
            {pick && (startsBlock ? <BlockBar keys={keys} pick={pick} rows={keys!.length} /> : !inBlock && <td className="w-[6px] min-w-[6px] p-0" />)}
            <Gutter n={l.oldNo} line={l} pick={pick} />
            <Gutter n={l.newNo} line={l} pick={pick} />
            <td className="px-2 font-mono text-[12px] leading-[20px] whitespace-pre-wrap break-all">
              <span className={cx('mr-2 inline-block w-2 select-none', l.kind === 'add' ? 'text-add' : l.kind === 'del' ? 'text-del' : 'text-faint')}>{sign[l.kind]}</span>
              {l.text || ' '}
            </td>
          </tr>
        )
      })}
    </>
  )
}

/** Pair deletions with additions so a split view lines up changed lines side by side. */
function pairLines(lines: DiffLine[]): [DiffLine | null, DiffLine | null][] {
  const rows: [DiffLine | null, DiffLine | null][] = []
  let i = 0
  while (i < lines.length) {
    const l = lines[i]
    if (l.kind === 'ctx') {
      rows.push([l, l])
      i++
    } else if (l.kind === 'meta') {
      i++
    } else {
      const dels: DiffLine[] = []
      const adds: DiffLine[] = []
      while (i < lines.length && lines[i].kind === 'del') dels.push(lines[i++])
      while (i < lines.length && lines[i].kind === 'add') adds.push(lines[i++])
      for (let k = 0; k < Math.max(dels.length, adds.length); k++) rows.push([dels[k] ?? null, adds[k] ?? null])
    }
  }
  return rows
}

function SplitCell({ line, side, pick }: { line: DiffLine | null; side: 'old' | 'new'; pick: PickState | null }) {
  if (!line) return <td colSpan={2} className="bg-raised/40" />
  const changed = line.kind !== 'ctx'
  const tone = changed && (side === 'old' ? 'diff-del' : 'diff-add')
  return (
    <>
      <Gutter n={side === 'old' ? line.oldNo : line.newNo} line={changed ? line : undefined} pick={pick} tone={tone} />
      <td className={cx('w-1/2 px-2 font-mono text-[12px] leading-[20px] whitespace-pre-wrap break-all', tone)}>{line.text || ' '}</td>
    </>
  )
}

function SplitHunk({ hunk, pick, onExpand }: { hunk: Hunk; pick: PickState | null; onExpand?: () => void }) {
  const rows = useMemo(() => pairLines(hunk.lines), [hunk])
  // Runs of changed rows ("blocks"), by the index of their first row: how many rows, and their lines.
  const blocks = useMemo(() => {
    const out = new Map<number, { rows: number; keys: string[] }>()
    let start = -1
    rows.forEach(([a, b], i) => {
      const changed = [a, b].filter((l): l is DiffLine => !!l && isChange(l))
      if (!changed.length) return void (start = -1)
      if (start < 0) out.set((start = i), { rows: 0, keys: [] })
      const block = out.get(start)!
      block.rows++
      block.keys.push(...changed.map(lineKey))
    })
    return out
  }, [rows])
  let inBlock = 0
  return (
    <>
      <HunkHeader hunk={hunk} cols={pick ? 5 : 4} onExpand={onExpand} />
      {rows.map(([a, b], i) => {
        const block = blocks.get(i)
        if (block) inBlock = block.rows
        const bar = pick && (block ? <BlockBar keys={block.keys} pick={pick} rows={block.rows} /> : inBlock <= 0 && <td className="w-[6px] min-w-[6px] p-0" />)
        inBlock--
        return (
          <tr key={i}>
            {bar}
            <SplitCell line={a} side="old" pick={pick} />
            <SplitCell line={b} side="new" pick={pick} />
          </tr>
        )
      })}
    </>
  )
}

const IMAGE = /\.(png|jpe?g|gif|webp|bmp|ico|avif)$/i
const mime = (file: string) => {
  const ext = file.split('.').pop()!.toLowerCase()
  return ext === 'jpg' ? 'image/jpeg' : ext === 'ico' ? 'image/x-icon' : `image/${ext}`
}

/** Where the two versions of a file come from, for showing pictures. `newRev` null = working tree. */
export interface Revs { oldRev: string; newRev: string | null }

function Picture({ data, file, label }: { data: string | null; file: string; label: string }) {
  const [size, setSize] = useState<string | null>(null)
  const kb = data ? Math.round((data.length * 3) / 4 / 1024) : 0
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-2">
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className="checkerboard flex min-h-[120px] w-full items-center justify-center rounded-lg border border-line p-3">
        {data ? (
          <img src={`data:${mime(file)};base64,${data}`} alt={label} onLoad={(e) => setSize(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)} className="max-h-[60vh] max-w-full object-contain" />
        ) : (
          <span className="text-xs text-faint">None</span>
        )}
      </div>
      {data && <div className="font-mono text-[11px] text-faint">{size && `${size} · `}{kb} KB</div>}
    </div>
  )
}

function ImageDiff({ diff, revs }: { diff: FileDiff; revs: Revs }) {
  const path = useApp((s) => s.repo?.path)
  // A picture in the working folder can change at any time, so it's read again after each refresh.
  const tick = useApp((s) => (revs.newRev === null ? s.tick : 0))
  const [pair, setPair] = useState<ImagePair | null>(null)
  useEffect(() => {
    if (!path) return
    let alive = true
    git.image(path, diff.path, diff.oldPath, revs.oldRev, revs.newRev).then((p) => alive && setPair((old) => (old && old.old === p.old && old.new === p.new ? old : p))).catch(() => alive && setPair({ old: null, new: null }))
    return () => {
      alive = false
    }
  }, [path, diff.path, diff.oldPath, revs.oldRev, revs.newRev, tick])
  if (!pair) return <div className="flex justify-center p-8"><Spinner /></div>
  return (
    <div className="flex gap-4 p-4">
      <Picture data={pair.old} file={diff.oldPath ?? diff.path} label="Before" />
      <Picture data={pair.new} file={diff.path} label="After" />
    </div>
  )
}

export function DiffBody({ diff, picking, revs, onExpand, onExpandAll }: {
  diff: FileDiff
  picking?: Picking
  revs?: Revs
  onExpand?: () => void
  onExpandAll?: () => void
}) {
  const { diffMode: mode, tabSize } = useApp((s) => s.settings)
  const { pick, node } = usePickState(picking)
  const menu = useContextMenu()
  if (diff.binary && revs && IMAGE.test(diff.path)) return <ImageDiff diff={diff} revs={revs} />
  if (diff.binary)
    return <Empty icon={<Binary size={20} />} title="Binary file">This file isn't text, so there's no line-by-line diff.</Empty>
  if (diff.tooLarge)
    return (
      <Empty icon={<FileWarning size={20} />} title="Diff too large">
        {diff.additions + diff.deletions} changed lines. Open the file in your editor to review it.
      </Empty>
    )
  if (diff.hunks.length === 0)
    return <Empty icon={<FileText size={20} />} title="No content changes">Only the file mode or name changed, the file is empty, or the only changes are whitespace.</Empty>
  const textMenu = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('.gutter, .block-bar')) return
    menu.open(e, [
      { label: 'Copy', icon: <Copy size={14} />, disabled: !window.getSelection()?.toString(), onClick: () => navigator.clipboard.writeText(window.getSelection()?.toString() ?? '') },
      ...(onExpandAll ? [{ label: 'Expand whole file', icon: <Expand size={14} />, onClick: onExpandAll }] : [])
    ])
  }
  return (
    <>
      <table className="selectable w-full border-collapse" style={{ tabSize }} onContextMenu={textMenu}>
        <tbody>
          {diff.hunks.map((h, i) => (
            <Fragment key={i}>{mode === 'split' ? <SplitHunk hunk={h} pick={pick} onExpand={onExpand} /> : <UnifiedHunk hunk={h} pick={pick} onExpand={onExpand} />}</Fragment>
          ))}
        </tbody>
      </table>
      {node}
      {menu.node}
    </>
  )
}

export function DiffHeader({ diff, extra }: { diff: FileDiff; extra?: React.ReactNode }) {
  const { settings, saveSettings } = useApp()
  const { dir, name } = splitPath(diff.path)
  return (
    <div className="flex h-10 shrink-0 items-center gap-3 border-b border-line bg-panel px-3">
      <div className="min-w-0 flex-1 truncate font-mono text-[12px]" title={diff.path}>
        {diff.oldPath && <span className="text-faint">{diff.oldPath} → </span>}
        <span className="text-faint">{dir}</span>
        <span className="font-semibold">{name}</span>
      </div>
      <span className="font-mono text-[11px]">
        <span className="text-add">+{diff.additions}</span> <span className="text-del">−{diff.deletions}</span>
      </span>
      {extra}
      <label
        className="flex cursor-pointer items-center gap-1.5 text-xs text-muted hover:text-fg"
        title="Hide changes that only add or remove spaces. Picking single lines is off while this is on."
      >
        <input type="checkbox" checked={settings.hideWhitespace} onChange={(e) => saveSettings({ hideWhitespace: e.target.checked })} className="accent-[var(--accent)]" />
        Hide whitespace
      </label>
      <Segmented
        value={settings.diffMode}
        onChange={(diffMode) => saveSettings({ diffMode })}
        options={[
          { value: 'unified', label: 'Unified' },
          { value: 'split', label: 'Split' }
        ]}
      />
    </div>
  )
}

export function DiffPane({ diff, loading, placeholder, picking, revs, onExpand, onExpandAll }: {
  diff: FileDiff | null
  loading: boolean
  placeholder: React.ReactNode
  picking?: Picking
  revs?: Revs
  onExpand?: () => void
  onExpandAll?: () => void
}) {
  if (loading && !diff)
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    )
  if (!diff) return <>{placeholder}</>
  return (
    <div className="flex h-full min-w-0 flex-col">
      <DiffHeader diff={diff} />
      <div className="min-h-0 flex-1 overflow-auto">
        <DiffBody diff={diff} picking={picking} revs={revs} onExpand={onExpand} onExpandAll={onExpandAll} />
      </div>
    </div>
  )
}
