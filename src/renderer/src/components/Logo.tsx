/** Ramify mark: a trunk that ramifies into two branches. */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--accent-soft)" />
      <path d="M11 25V7" stroke="var(--accent)" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M11 19c0-4 10-3 10-8" stroke="var(--accent)" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M11 14c0-2.5 5-2.5 5-5.5" stroke="var(--accent)" strokeWidth="2.2" strokeLinecap="round" opacity=".55" />
      <circle cx="11" cy="25" r="2.8" fill="var(--accent)" />
      <circle cx="21" cy="9.5" r="2.8" fill="var(--accent)" />
      <circle cx="11" cy="7" r="2.8" fill="var(--accent)" />
    </svg>
  )
}
