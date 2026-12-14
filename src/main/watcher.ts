import { watch, type FSWatcher } from 'node:fs'
import type { WebContents } from 'electron'

let watcher: FSWatcher | null = null
let timer: NodeJS.Timeout | null = null

const IGNORED = /(^|[/\\])(node_modules|target|dist|out|\.cache|\.next|build)([/\\]|$)|\.git[/\\](objects|logs|lfs)/

/** Watch a repository and tell the renderer (debounced) when something changes. */
export function watchRepo(path: string | null, wc: WebContents) {
  watcher?.close()
  watcher = null
  if (!path) return
  try {
    watcher = watch(path, { recursive: true }, (_event, file) => {
      if (file && IGNORED.test(file.toString())) return
      if (file && /\.lock$/.test(file.toString())) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        if (!wc.isDestroyed()) wc.send('repo:changed')
      }, 350)
    })
    watcher.on('error', () => {
      watcher?.close()
      watcher = null
    })
  } catch {
    // Recursive watching can fail on huge trees; the UI also refreshes on focus.
  }
}
