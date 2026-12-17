import { app, BrowserWindow, ipcMain } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateState } from '@shared/types'

const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000

let state: UpdateState = { kind: 'none' }

/** Help → About → Check for updates. Resolves with where things stand afterwards. */
export async function checkForUpdates(): Promise<UpdateState> {
  if (!app.isPackaged || process.env.RAMIFY_DISABLE_UPDATES === '1') return state
  if (state.kind === 'downloading' || state.kind === 'ready') return state
  try {
    await autoUpdater.checkForUpdates()
  } catch (err) {
    console.error('[updater]', err)
    // Only the answer to this check: the Update button keeps showing what it showed.
    return { kind: 'error', version: '', message: String((err as Error)?.message ?? err) }
  }
  return state
}

/** Tell every window where the update is (the sidebar's Update button and restart prompt). */
function set(next: UpdateState) {
  state = next
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('update:state', state)
}

/**
 * Checks the update feed on startup and every few hours. The feed is the latest GitHub release of
 * the repo under `publish` in electron-builder.yml, which the Release workflow publishes; it's baked
 * into the installed app as `app-update.yml`. A new version shows as an Update button; it downloads
 * (only the changed blocks, where the format allows) when the user clicks it, then the UI offers a
 * restart. A downloaded update also installs on the next quit.
 *
 * Works for the AppImage, .deb, .rpm, Windows installer and (signed) macOS builds. Only runs in
 * packaged builds. `RAMIFY_DISABLE_UPDATES=1` turns it off; `RAMIFY_UPDATE_URL` points it at another
 * feed (e.g. the `dist/` folder from `npm run dist` served over HTTP) to test updates.
 */
export function startAutoUpdates(): void {
  ipcMain.handle('update:get', () => state)
  ipcMain.handle('update:download', () => {
    if (state.kind !== 'available') return
    set({ kind: 'downloading', version: state.version, percent: 0 })
    autoUpdater.downloadUpdate().catch((err: unknown) => {
      console.error('[updater]', err)
      if (state.kind === 'downloading') set({ kind: 'error', version: state.version, message: String((err as Error)?.message ?? err) })
    })
  })
  ipcMain.handle('update:install', () => {
    if (state.kind === 'ready') autoUpdater.quitAndInstall()
  })

  if (!app.isPackaged || process.env.RAMIFY_DISABLE_UPDATES === '1') return

  const feedUrl = process.env.RAMIFY_UPDATE_URL
  if (feedUrl) autoUpdater.setFeedURL({ provider: 'generic', url: feedUrl })

  autoUpdater.logger = console
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('update-available', ({ version }) => {
    if (state.kind === 'none' || state.kind === 'available' || state.kind === 'error') set({ kind: 'available', version })
  })
  autoUpdater.on('download-progress', ({ percent }) => {
    const rounded = Math.floor(percent)
    if (state.kind === 'downloading' && rounded !== state.percent) set({ ...state, percent: rounded })
  })
  autoUpdater.on('update-downloaded', ({ version }) => set({ kind: 'ready', version }))
  autoUpdater.on('error', (err) => console.error('[updater]', err.message))

  const check = () => {
    if (state.kind === 'downloading' || state.kind === 'ready') return
    autoUpdater.checkForUpdates().catch((err: unknown) => console.error('[updater]', err))
  }
  check()
  setInterval(check, CHECK_INTERVAL_MS)
}
