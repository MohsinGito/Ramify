import { CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { useApp } from '../store'
import { cx } from '../util'

export function Toasts() {
  const { toasts, dismiss } = useApp()
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-[70] flex w-[380px] flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cx(
            'pop-in pointer-events-auto flex gap-2.5 rounded-lg border bg-panel p-3 shadow-xl shadow-black/30',
            t.kind === 'error' ? 'border-del/40' : 'border-line'
          )}
        >
          {t.kind === 'ok' && <CheckCircle2 size={16} className="mt-px shrink-0 text-accent" />}
          {t.kind === 'error' && <XCircle size={16} className="mt-px shrink-0 text-del" />}
          {t.kind === 'info' && <Info size={16} className="mt-px shrink-0 text-info" />}
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium">{t.title}</div>
            {t.detail && <pre className="selectable mt-1 max-h-40 overflow-y-auto font-mono text-[11px] whitespace-pre-wrap text-muted">{t.detail}</pre>}
          </div>
          <button onClick={() => dismiss(t.id)} className="h-fit text-faint hover:text-fg">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}
