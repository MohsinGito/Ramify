import { BrowserWindow, type WebContents } from 'electron'
import { lstatSync, watch, type FSWatcher } from 'node:fs'
import { join } from 'node:path'
import { loadCore } from './native'

// Mac and Windows: one watch covers the whole folder, so busy folders are only dropped after their
// events arrive. On Linux, folders Git ignores are never watched at all.
const IGNORED = /(^|[/\\])(node_modules|target|dist|out|\.cache|\.next|build)([/\\]|$)|\.git[/\\](objects|logs|lfs)/
// Git's own lock files come and go with every Git command. Project files like `Cargo.lock` still count.
const GIT_LOCK = /(^|[/\\])\.git[/\\].*\.lock$/
const IGNORE_FILE = /(^|[/\\])(\.gitignore|info[/\\]exclude)$/

const watches = new Map<string, FSWatcher>() // folder → its watch
let session = 0 // goes up each time a repository is opened, so late work for the old one is dropped
let poller: NodeJS.Timeout | null = null
let timer: NodeJS.Timeout | null = null

function stop() {
  for (const w of watches.values()) w.close()
  watches.clear()
  if (poller) clearInterval(poller)
  poller = null
}

/** Watch a repository and tell the renderer (debounced) when something changes. */
export function watchRepo(path: string | null, wc: WebContents) {
  const mine = ++session
  stop()
  if (!path) return
  const changed = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => wc.isDestroyed() || wc.send('repo:changed'), 350)
  }
  // Never stop silently: say why in the log, then check every few seconds while the window is in front.
  const fail = (why: string) => {
    if (mine !== session) return
    stop()
    console.error(`[watcher] ${why} Checking for changes every 3 seconds instead.`)
    poller = setInterval(() => {
      if (wc.isDestroyed()) stop()
      else if (BrowserWindow.fromWebContents(wc)?.isFocused()) wc.send('repo:changed')
    }, 3000)
  }
  if (process.platform === 'linux') return watchFolders(path, mine, changed, fail)
  try {
    const w = watch(path, { recursive: true }, (_event, file) => {
      if (!file || !(IGNORED.test(file) || GIT_LOCK.test(file))) changed()
    })
    w.on('error', (e) => fail(`Watching ${path} stopped: ${e.message}.`))
    watches.set(path, w)
  } catch (e) {
    fail(`Can't watch ${path}: ${(e as Error).message}.`)
  }
}

/**
 * Linux gives each user a fixed number of watches, one per folder, shared by every app. So watch only
 * the folders Git cares about (the core asks Git), and update that list when folders come and go or
 * a `.gitignore` changes.
 */
function watchFolders(root: string, mine: number, changed: () => void, fail: (why: string) => void) {
  const unreadable = new Set<string>()
  let want: string[] = []
  let running = false
  let again = false
  let wait: NodeJS.Timeout | null = null
  const soon = () => {
    if (wait) clearTimeout(wait)
    wait = setTimeout(sync, 300)
  }
  const isDir = (p: string) => {
    try {
      return lstatSync(p).isDirectory()
    } catch {
      return false
    }
  }

  function add(dir: string) {
    try {
      const w = watch(dir, (event, name) => {
        const file = name ? join(dir, name) : dir
        if (GIT_LOCK.test(file)) return
        changed()
        // A folder appeared or went away, or what Git ignores changed: update the watched folders.
        if (IGNORE_FILE.test(file) || (event === 'rename' && watches.has(file) !== isDir(file))) soon()
      })
      w.on('error', (e) => fail(`Watching ${dir} stopped: ${e.message}.`))
      watches.set(dir, w)
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      if (code === 'ENOENT' || code === 'ENOTDIR') return // gone before its watch started
      if (code !== 'EACCES') throw e
      if (!unreadable.has(dir)) console.error(`[watcher] Can't read ${dir}, so changes in it won't show up by themselves.`)
      unreadable.add(dir)
    }
  }

  // One sync at a time; one asked for during another runs once more afterwards.
  async function sync() {
    if (running) {
      again = true
      return
    }
    running = true
    try {
      do {
        again = false
        want = (await loadCore().invoke('watch.folders', { path: root })) as string[]
        if (mine !== session || poller) return
        const keep = new Set(want)
        for (const [dir, w] of watches) {
          if (keep.has(dir)) continue
          w.close()
          watches.delete(dir)
        }
        for (const dir of want) if (!watches.has(dir)) add(dir)
        changed() // files may have appeared before their folder was watched
      } while (again)
    } catch (e) {
      const err = e as NodeJS.ErrnoException
      fail(
        err.code === 'ENOSPC'
          ? `Linux's limit on watched folders was reached: this project needs ${want.length}. ` +
              'To raise it: sudo sysctl fs.inotify.max_user_watches=524288.'
          : `Can't watch ${root}: ${err.message}.`
      )
    } finally {
      running = false
    }
  }
  void sync()
}
