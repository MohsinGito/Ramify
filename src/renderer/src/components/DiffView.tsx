import { Fragment, useMemo } from 'react'
import { FileWarning, Binary, FileText } from 'lucide-react'
import type { DiffLine, FileDiff, Hunk } from '@shared/types'
import { useApp } from '../store'
import { Empty, Segmented, Spinner } from './ui'
import { cx, splitPath } from '../util'

const sign = { add: '+', del: '-', ctx: ' ', meta: '' } as const

function LineNo({ n }: { n: number | null }) {
  return <td className="gutter w-[1%] min-w-[44px] px-2 text-right align-top font-mono text-[11px] text-faint select-none">{n ?? ''}</td>
}

function UnifiedHunk({ hunk }: { hunk: Hunk }) {
  return (
    <>
      <tr className="bg-info/6">
        <td colSpan={3} className="px-3 py-1 font-mono text-[11px] text-info/80">{hunk.header}</td>
      </tr>
      {hunk.lines.map((l, i) =>
        l.kind === 'meta' ? (
          <tr key={i}>
            <td colSpan={3} className="px-3 font-mono text-[11px] text-faint italic">{l.text}</td>
          </tr>
        ) : (
          <tr key={i} className={cx(l.kind === 'add' && 'diff-add', l.kind === 'del' && 'diff-del')}>
            <LineNo n={l.oldNo} />
            <LineNo n={l.newNo} />
            <td className="px-2 font-mono text-[12px] leading-[20px] whitespace-pre-wrap break-all">
              <span className={cx('mr-2 inline-block w-2 select-none', l.kind === 'add' ? 'text-add' : l.kind === 'del' ? 'text-del' : 'text-faint')}>{sign[l.kind]}</span>
              {l.text || ' '}
            </td>
          </tr>
        )
      )}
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

function SplitCell({ line, side }: { line: DiffLine | null; side: 'old' | 'new' }) {
  if (!line) return <td colSpan={2} className="bg-raised/40" />
  const changed = line.kind !== 'ctx'
  return (
    <>
      <td className={cx('gutter w-[1%] min-w-[44px] px-2 text-right align-top font-mono text-[11px] text-faint select-none', changed && (side === 'old' ? 'diff-del' : 'diff-add'))}>
        {side === 'old' ? line.oldNo : line.newNo}
      </td>
      <td className={cx('w-1/2 px-2 font-mono text-[12px] leading-[20px] whitespace-pre-wrap break-all', changed && (side === 'old' ? 'diff-del' : 'diff-add'))}>{line.text || ' '}</td>
    </>
  )
}

function SplitHunk({ hunk }: { hunk: Hunk }) {
  const rows = useMemo(() => pairLines(hunk.lines), [hunk])
  return (
    <>
      <tr className="bg-info/6">
        <td colSpan={4} className="px-3 py-1 font-mono text-[11px] text-info/80">{hunk.header}</td>
      </tr>
      {rows.map(([a, b], i) => (
        <tr key={i}>
          <SplitCell line={a} side="old" />
          <SplitCell line={b} side="new" />
        </tr>
      ))}
    </>
  )
}

export function DiffBody({ diff }: { diff: FileDiff }) {
  const mode = useApp((s) => s.settings.diffMode)
  if (diff.binary)
    return <Empty icon={<Binary size={20} />} title="Binary file">This file isn't text, so there's no line-by-line diff.</Empty>
  if (diff.tooLarge)
    return (
      <Empty icon={<FileWarning size={20} />} title="Diff too large">
        {diff.additions + diff.deletions} changed lines. Open the file in your editor to review it.
      </Empty>
    )
  if (diff.hunks.length === 0)
    return <Empty icon={<FileText size={20} />} title="No content changes">Only the file mode or name changed, or the file is empty.</Empty>
  return (
    <table className="selectable w-full border-collapse">
      <tbody>
        {diff.hunks.map((h, i) => (
          <Fragment key={i}>{mode === 'split' ? <SplitHunk hunk={h} /> : <UnifiedHunk hunk={h} />}</Fragment>
        ))}
      </tbody>
    </table>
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

export function DiffPane({ diff, loading, placeholder }: { diff: FileDiff | null; loading: boolean; placeholder: React.ReactNode }) {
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
        <DiffBody diff={diff} />
      </div>
    </div>
  )
}
