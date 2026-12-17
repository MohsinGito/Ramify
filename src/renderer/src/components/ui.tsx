import { forwardRef, useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { Check, Loader2, Minus, X } from 'lucide-react'
import { cx, initials } from '../util'

type Variant = 'primary' | 'default' | 'ghost' | 'danger'

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md'; loading?: boolean }>(
  function Button({ variant = 'default', size = 'md', loading, className, children, disabled, ...rest }, ref) {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cx(
          'inline-flex items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50',
          size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-[13px]',
          variant === 'primary' && 'bg-accent text-accent-fg hover:brightness-110',
          variant === 'default' && 'border border-line bg-raised text-fg hover:bg-hover hover:border-line-strong',
          variant === 'ghost' && 'text-muted hover:bg-hover hover:text-fg',
          variant === 'danger' && 'bg-del text-white hover:brightness-110',
          className
        )}
        {...rest}
      >
        {loading && <Loader2 size={14} className="spin" />}
        {children}
      </button>
    )
  }
)

export function IconButton({ title, className, children, active, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      title={title}
      aria-label={title}
      className={cx(
        'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-40',
        active && 'bg-hover text-fg',
        className
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return (
    <input
      ref={ref}
      spellCheck={false}
      className={cx(
        'h-8 w-full rounded-md border border-line bg-bg px-2.5 text-[13px] text-fg placeholder:text-faint outline-none transition-colors focus:border-accent',
        className
      )}
      {...rest}
    />
  )
})

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return (
    <textarea
      ref={ref}
      className={cx(
        'w-full resize-none rounded-md border border-line bg-bg px-2.5 py-2 text-[13px] text-fg placeholder:text-faint outline-none transition-colors focus:border-accent',
        className
      )}
      {...rest}
    />
  )
})

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="block text-xs text-faint">{hint}</span>}
    </label>
  )
}

export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={cx('spin text-muted', className)} />
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line bg-raised px-1 py-px font-mono text-[10px] text-muted">{children}</kbd>
}

export function Badge({ children, tone = 'default', className }: { children: ReactNode; tone?: 'default' | 'accent' | 'info' | 'warn' | 'del' | 'add'; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex max-w-[180px] items-center gap-1 truncate rounded px-1.5 py-px text-[11px] font-medium leading-4',
        tone === 'default' && 'bg-raised text-muted ring-1 ring-line',
        tone === 'accent' && 'bg-accent-soft text-accent',
        tone === 'info' && 'bg-info/12 text-info',
        tone === 'warn' && 'bg-warn/12 text-warn',
        tone === 'del' && 'bg-del/12 text-del',
        tone === 'add' && 'bg-add/12 text-add',
        className
      )}
    >
      {children}
    </span>
  )
}

export function Avatar({ name, url, size = 20 }: { name: string; url?: string | null; size?: number }) {
  const [failed, setFailed] = useState(false)
  if (url && !failed)
    return <img src={url} onError={() => setFailed(true)} width={size} height={size} className="shrink-0 rounded-full" alt="" />
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360
  return (
    <span
      style={{ width: size, height: size, background: `hsl(${h} 45% 35%)`, fontSize: size * 0.42 }}
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
    >
      {initials(name) || '?'}
    </span>
  )
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-raised text-muted ring-1 ring-line">{icon}</div>
      <div className="text-sm font-semibold">{title}</div>
      {children && <div className="max-w-sm text-[13px] text-muted">{children}</div>}
    </div>
  )
}

/**
 * A window over the app. It closes with its buttons or Escape, never by a click outside it (that
 * would throw away what was typed), and not at all while it's `busy`.
 */
export function Modal({ title, onClose, children, footer, width = 480, busy }: {
  title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number; busy?: boolean
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[10vh] backdrop-blur-[2px]">
      <div
        style={{ width }}
        className="pop-in flex max-h-[80vh] max-w-[92vw] flex-col rounded-xl border border-line bg-panel shadow-2xl shadow-black/40"
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div className="text-sm font-semibold">{title}</div>
          <IconButton title="Close" disabled={busy} onClick={onClose}>
            <X size={15} />
          </IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-4 py-3">{footer}</div>}
      </div>
    </div>,
    document.body
  )
}

export interface MenuItem {
  label: string
  icon?: ReactNode
  onClick?: () => void
  danger?: boolean
  disabled?: boolean
  separator?: boolean
}

/** Right-click / dropdown menu positioned at a point and kept on screen. */
export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setPos({ x: Math.min(x, window.innerWidth - r.width - 8), y: Math.min(y, window.innerHeight - r.height - 8) })
  }, [x, y])
  useEffect(() => {
    const close = () => onClose()
    // Escape closes just this menu: it's caught first, so a window underneath stays open.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [onClose])
  return createPortal(
    <div
      ref={ref}
      style={{ left: pos.x, top: pos.y }}
      className="pop-in fixed z-[60] min-w-[200px] rounded-lg border border-line bg-panel p-1 shadow-xl shadow-black/30"
      onMouseDown={(e) => e.stopPropagation()}
    >
      {items.map((it, i) =>
        it.separator ? (
          <div key={i} className="my-1 h-px bg-line" />
        ) : (
          <button
            key={i}
            disabled={it.disabled}
            onClick={() => {
              onClose()
              it.onClick?.()
            }}
            className={cx(
              'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-hover disabled:opacity-40 disabled:hover:bg-transparent',
              it.danger ? 'text-del' : 'text-fg'
            )}
          >
            <span className="flex w-4 justify-center text-muted">{it.icon}</span>
            {it.label}
          </button>
        )
      )}
    </div>,
    document.body
  )
}

export function useContextMenu() {
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)
  const open = (e: { clientX: number; clientY: number; preventDefault(): void }, items: MenuItem[]) => {
    e.preventDefault()
    setMenu({ x: e.clientX, y: e.clientY, items })
  }
  const node = menu ? <ContextMenu {...menu} onClose={() => setMenu(null)} /> : null
  return { open, node }
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-md border border-line bg-bg p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cx('rounded px-2 py-0.5 text-xs font-medium transition-colors', value === o.value ? 'bg-raised text-fg shadow-sm' : 'text-muted hover:text-fg')}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** A tick box with three looks: on, off, and a dash for "partly". */
export function Checkbox({ state, onChange, disabled, title, className }: {
  state: 'on' | 'off' | 'some'
  onChange: (on: boolean) => void
  disabled?: boolean
  title?: string
  className?: string
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === 'some' ? 'mixed' : state === 'on'}
      title={title}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation()
        onChange(state !== 'on')
      }}
      className={cx(
        'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors disabled:cursor-not-allowed disabled:opacity-40',
        state === 'off' ? 'border-line-strong bg-bg hover:border-accent' : 'border-accent bg-accent text-accent-fg',
        className
      )}
    >
      {state === 'on' && <Check size={12} strokeWidth={3} />}
      {state === 'some' && <Minus size={12} strokeWidth={3} />}
    </button>
  )
}

/** A shortcut like "Ctrl Shift P" drawn as keys (Ctrl shows as ⌘ on a Mac). */
export function Keys({ keys }: { keys: string }) {
  const mac = window.ramify.platform === 'darwin'
  return (
    <span className="inline-flex gap-0.5">
      {keys.split(' ').map((k, i) => (
        <Kbd key={i}>{mac ? ({ Ctrl: '⌘', Shift: '⇧', Alt: '⌥', Backspace: '⌫' } as Record<string, string>)[k] ?? k : k}</Kbd>
      ))}
    </span>
  )
}
