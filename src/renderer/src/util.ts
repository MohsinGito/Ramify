export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

export function timeAgo(secs: number | string): string {
  const t = typeof secs === 'string' ? Date.parse(secs) / 1000 : secs
  const d = Date.now() / 1000 - t
  if (d < 60) return 'just now'
  const units: [number, string][] = [
    [31536000, 'y'],
    [2592000, 'mo'],
    [604800, 'w'],
    [86400, 'd'],
    [3600, 'h'],
    [60, 'm']
  ]
  for (const [s, u] of units) if (d >= s) return `${Math.floor(d / s)}${u} ago`
  return 'just now'
}

export const fullDate = (secs: number) => new Date(secs * 1000).toLocaleString()

export const shortSha = (sha: string) => sha.slice(0, 7)

export function splitPath(p: string): { dir: string; name: string } {
  const i = p.lastIndexOf('/')
  return i < 0 ? { dir: '', name: p } : { dir: p.slice(0, i + 1), name: p.slice(i + 1) }
}

/** Whether two plain values hold the same data. */
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Deterministic hue for an author/lane so colors are stable. */
export const LANE_COLORS = ['#3ee6a8', '#6aa8ff', '#f2b84b', '#e879f9', '#f0646c', '#22d3ee', '#a3e635', '#fb923c']
export const laneColor = (i: number) => LANE_COLORS[i % LANE_COLORS.length]

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
}
