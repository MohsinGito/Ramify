import { app, BrowserWindow, dialog, ipcMain, shell, nativeTheme } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { loadCore } from './native'
import { getSettings, setSettings, getToken, setToken } from './settings'
import { watchRepo } from './watcher'
import { startAutoUpdates } from './updater'
import { applyBranding, applyIdentity, iconPath } from './branding'

let win: BrowserWindow | null = null

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'Ramify',
    backgroundColor: '#0b0d12',
    autoHideMenuBar: true,
    icon: iconPath(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      additionalArguments: [`--ramify-version=${app.getVersion()}`]
    }
  })
  const shot = process.env.RAMIFY_SCREENSHOT
  if (shot) {
    // Dev/docs helper: render offscreen, save a PNG, quit. `RAMIFY_SCREENSHOT=out.png npm start`
    win.webContents.on('console-message', (e) => console.log(`[renderer] ${e.message}`))
    win.webContents.once('did-finish-load', () =>
      setTimeout(async () => {
        if (process.env.RAMIFY_SCREENSHOT_JS) {
          await win!.webContents.executeJavaScript(process.env.RAMIFY_SCREENSHOT_JS).catch((e) => console.log(e))
          await new Promise((r) => setTimeout(r, 1200))
        }
        const img = await win!.webContents.capturePage()
        writeFileSync(shot, img.toPNG())
        app.quit()
      }, Number(process.env.RAMIFY_SCREENSHOT_DELAY ?? 2500))
    )
  } else {
    win.once('ready-to-show', () => win?.show())
  }

  // Links open in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('http://localhost') && !url.startsWith('file://')) e.preventDefault()
  })
  win.on('focus', () => win?.webContents.send('repo:changed'))

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

/** Run the first command that exists from a list of candidates. */
function launchFirst(candidates: [string, string[]][], cwd: string): Promise<string | null> {
  return new Promise((resolve) => {
    const tryNext = (i: number) => {
      if (i >= candidates.length) return resolve(null)
      const [cmd, args] = candidates[i]
      const child = spawn(cmd, args, { cwd, detached: true, stdio: 'ignore' })
      child.once('error', () => tryNext(i + 1))
      child.once('spawn', () => {
        child.unref()
        resolve(cmd)
      })
    }
    tryNext(0)
  })
}

function registerIpc() {
  const core = loadCore()

  ipcMain.handle('core:invoke', (_e, cmd: string, args?: Record<string, unknown>) => core.invoke(cmd, args ?? {}))
  ipcMain.handle('core:version', () => core.coreVersion())
  ipcMain.handle('core:progress', () => core.progress())

  ipcMain.handle('dialog:folder', async (_e, title?: string) => {
    const r = await dialog.showOpenDialog(win!, { title: title ?? 'Choose a folder', properties: ['openDirectory', 'createDirectory'] })
    return r.canceled ? null : r.filePaths[0]
  })
  ipcMain.handle('shell:external', (_e, url: string) => {
    if (/^https?:\/\//.test(url)) return shell.openExternal(url)
  })
  ipcMain.handle('shell:openPath', (_e, p: string) => shell.openPath(p).then(() => undefined))
  ipcMain.handle('shell:showInFolder', (_e, p: string) => shell.showItemInFolder(p))
  ipcMain.handle('shell:editor', (_e, p: string) => {
    const fromEnv = process.env.RAMIFY_EDITOR ? [[process.env.RAMIFY_EDITOR, ['.']] as [string, string[]]] : []
    return launchFirst(
      [...fromEnv, ['code', ['.']], ['codium', ['.']], ['cursor', ['.']], ['zed', ['.']], ['subl', ['.']], ['gnome-text-editor', ['.']]],
      p
    )
  })
  ipcMain.handle('shell:terminal', (_e, p: string) => {
    const list: [string, string[]][] =
      process.platform === 'darwin'
        ? [['open', ['-a', 'Terminal', p]]]
        : process.platform === 'win32'
          ? [['wt', ['-d', p]], ['cmd', ['/c', 'start', 'cmd']]]
          : [
              ['ptyxis', ['--new-window', '--working-directory', p]],
              ['gnome-terminal', ['--working-directory', p]],
              ['konsole', ['--workdir', p]],
              ['kitty', ['--directory', p]],
              ['alacritty', ['--working-directory', p]],
              ['wezterm', ['start', '--cwd', p]],
              ['xfce4-terminal', ['--working-directory', p]],
              ['x-terminal-emulator', []]
            ]
    return launchFirst(list, p)
  })
  ipcMain.handle('os:home', () => homedir())

  ipcMain.handle('settings:get', () => getSettings())
  ipcMain.handle('settings:set', (_e, patch) => {
    const s = setSettings(patch)
    nativeTheme.themeSource = s.theme
    return s
  })

  ipcMain.handle('auth:get', () => getToken())
  ipcMain.handle('auth:set', (_e, t: string | null) => setToken(t))
  ipcMain.handle(
    'auth:ghcli',
    () =>
      new Promise<string | null>((resolve) =>
        execFile('gh', ['auth', 'token'], { timeout: 5000 }, (err, stdout) => resolve(err ? null : stdout.trim() || null))
      )
  )

  ipcMain.handle('repo:watch', (e, p: string | null) => watchRepo(p, e.sender))
}

applyIdentity()
if (process.env.RAMIFY_USER_DATA) app.setPath('userData', process.env.RAMIFY_USER_DATA)
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  app.whenReady().then(() => {
    nativeTheme.themeSource = getSettings().theme
    applyBranding()
    registerIpc()
    createWindow()
    startAutoUpdates()
    app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow())
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
