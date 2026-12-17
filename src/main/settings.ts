import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Settings } from '@shared/types'

const dir = () => app.getPath('userData')
const settingsFile = () => join(dir(), 'settings.json')
const tokenFile = () => join(dir(), 'github-token.bin')

const defaults = (): Settings => ({
  repos: [],
  activeRepo: null,
  theme: 'dark',
  githubClientId: process.env.RAMIFY_GITHUB_CLIENT_ID ?? '',
  cloneDir: join(homedir(), 'Projects'),
  showAllBranches: false,
  diffMode: 'unified',
  hideWhitespace: false,
  tabSize: 4,
  switchBehavior: 'ask',
  recentBranches: {},
  unpushedTags: {},
  forkBehavior: {},
  notifications: true,
  backgroundFetch: true,
  signedOut: false,
  prompts: { discard: true, forcePush: true, removeRepo: true, abort: true },
  editor: null,
  terminal: null
})

let cache: Settings | null = null

function writeAtomic(file: string, data: string | Buffer) {
  mkdirSync(dir(), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, data, { mode: 0o600 })
  renameSync(tmp, file)
}

export function getSettings(): Settings {
  if (cache) return cache
  let stored: Partial<Settings> = {}
  try {
    if (existsSync(settingsFile())) stored = JSON.parse(readFileSync(settingsFile(), 'utf8'))
  } catch {
    // corrupt settings: fall back to defaults
  }
  cache = { ...defaults(), ...stored }
  return cache
}

export function setSettings(patch: Partial<Settings>): Settings {
  cache = { ...getSettings(), ...patch }
  writeAtomic(settingsFile(), JSON.stringify(cache, null, 2))
  return cache
}

/** The GitHub token is encrypted with the OS keychain (libsecret / KWallet / Keychain / DPAPI). */
export function getToken(): string | null {
  try {
    if (!existsSync(tokenFile())) return null
    const buf = readFileSync(tokenFile())
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString('utf8')
  } catch {
    return null
  }
}

export function setToken(token: string | null) {
  if (!token) {
    rmSync(tokenFile(), { force: true })
    return
  }
  const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(token) : Buffer.from(token, 'utf8')
  writeAtomic(tokenFile(), data)
}
