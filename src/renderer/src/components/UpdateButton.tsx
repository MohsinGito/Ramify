import { ArrowDown, RotateCw, AlertTriangle } from 'lucide-react'
import { useApp } from '../store'
import { Button, Modal } from './ui'

/** A small download ring, filled to `percent`. */
function Ring({ percent }: { percent: number }) {
  const r = 7
  const length = 2 * Math.PI * r
  return (
    <svg viewBox="0 0 18 18" className="h-[18px] w-[18px] -rotate-90" aria-hidden>
      <circle cx="9" cy="9" r={r} fill="none" strokeWidth="2" stroke="var(--line-strong)" />
      <circle
        cx="9"
        cy="9"
        r={r}
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
        stroke="var(--accent)"
        strokeDasharray={length}
        strokeDashoffset={length * (1 - Math.max(0.03, percent / 100))}
        className="transition-[stroke-dashoffset] duration-300"
      />
    </svg>
  )
}

/**
 * Shown only when a new version is out: Update downloads it (never on its own), a ring shows the
 * download, then Restart asks before restarting. The app's quit installs a downloaded update too.
 */
export function UpdateButton() {
  const state = useApp((s) => s.update)
  if (state.kind === 'none') return null

  if (state.kind === 'available' || state.kind === 'error')
    return (
      <Button
        size="sm"
        variant="primary"
        title={state.kind === 'error' ? `Download failed: ${state.message}. Click to retry.` : `Ramify ${state.version} is out`}
        onClick={() => window.ramify.update.download()}
      >
        {state.kind === 'error' ? <AlertTriangle size={13} /> : <ArrowDown size={13} />} Update
      </Button>
    )

  if (state.kind === 'downloading')
    return (
      <span title={`Downloading Ramify ${state.version} · ${state.percent}%`} role="progressbar" aria-valuenow={state.percent} className="flex h-7 w-7 items-center justify-center">
        <Ring percent={state.percent} />
      </span>
    )

  return (
    <Button size="sm" variant="primary" title={`Ramify ${state.version} is downloaded`} onClick={() => useApp.setState({ updateLater: null })}>
      <RotateCw size={13} /> Restart
    </Button>
  )
}

/** "Restart now?" once an update has downloaded. After Later it stays away until Restart is clicked. */
export function UpdatePrompt() {
  const state = useApp((s) => s.update)
  const later = useApp((s) => s.updateLater)
  if (state.kind !== 'ready' || later === state.version) return null
  const notNow = () => useApp.setState({ updateLater: state.version })
  return (
    <Modal
      title={`Ramify ${state.version} is ready`}
      onClose={notNow}
      width={400}
      footer={
        <>
          <Button variant="ghost" onClick={notNow}>Later</Button>
          <Button variant="primary" onClick={() => window.ramify.update.install()}>
            <RotateCw size={14} /> Restart now
          </Button>
        </>
      }
    >
      <p className="text-[13px] text-muted">Restart now to update, or it installs the next time you quit Ramify.</p>
    </Modal>
  )
}
