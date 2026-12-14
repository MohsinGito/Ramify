import mark from '../assets/mark-mono.png'

/** Ramify's branching mark, tinted with the theme accent (mint in dark, emerald in light). */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <span
      aria-hidden
      style={{
        width: size,
        height: size,
        background: 'var(--accent)',
        WebkitMaskImage: `url(${mark})`,
        maskImage: `url(${mark})`,
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        maskPosition: 'center'
      }}
      className="inline-block shrink-0"
    />
  )
}
