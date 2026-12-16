import { app, BrowserWindow, dialog, ipcMain, shell, nativeTheme, Notification } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join, relative, resolve } from 'node:path'
import type { MenuState } from '@shared/types'
import { loadCore } from './native'
import { getSettings, setSettings, getToken, setToken } from './settings'
import { watchRepo } from './watcher'
import { checkForUpdates, startAutoUpdates } from './updater'
import { applyBranding, applyIdentity, iconPath } from './branding'
import { setMenu } from './menu'

/** Append a line to Ramify's log file (Help → Show logs). */
export function log(line: string) {
  try {
    mkdirSync(app.getPath('logs'), { recursive: true })
    appendFileSync(join(app.getPath('logs'), 'ramify.log'), `${new Date().toISOString()} ${line}\n`)
  } catch {
    // Logging must never break the app.
  }
}

const consoleError = console.error
console.error = (...args: unknown[]) => {
  log(args.map(String).join(' '))
  consoleError(...args)
}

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
    autoHideMenuBar: false,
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
  win.on('focus', () => {
    win?.webContents.send('repo:changed')
    win?.webContents.send('app:focus')
  })
  setMenu(win, null)

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

const EDITORS = ['code', 'codium', 'cursor', 'windsurf', 'zed', 'subl', 'kate', 'gnome-text-editor', 'gedit']
const TERMINALS =
  process.platform === 'darwin'
    ? ['Terminal', 'iTerm']
    : process.platform === 'win32'
      ? ['wt', 'cmd']
      : ['ptyxis', 'gnome-terminal', 'konsole', 'kitty', 'alacritty', 'wezterm', 'xfce4-terminal', 'x-terminal-emulator']

/** Is this program on the PATH? */
function onPath(cmd: string): boolean {
  if (cmd.includes('/') || cmd.includes('\\')) return existsSync(cmd)
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : ['']
  return (process.env.PATH ?? '').split(delimiter).some((d) => d && exts.some((x) => existsSync(join(d, cmd + x))))
}

/** How to open a folder in a terminal program. */
function terminalArgs(cmd: string, p: string): [string, string[]] {
  const name = cmd.split(/[/\\]/).pop()?.replace(/\.exe$/, '') ?? cmd
  if (process.platform === 'darwin') return ['open', ['-a', cmd, p]]
  const args: Record<string, string[]> = {
    ptyxis: ['--new-window', '--working-directory', p],
    'gnome-terminal': ['--working-directory', p],
    konsole: ['--workdir', p],
    kitty: ['--directory', p],
    alacritty: ['--working-directory', p],
    wezterm: ['start', '--cwd', p],
    'xfce4-terminal': ['--working-directory', p],
    wt: ['-d', p],
    cmd: ['/c', 'start', 'cmd']
  }
  return [cmd, args[name] ?? []]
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
  // `p` is a folder or a file: the editor opens it, working in its folder.
  ipcMain.handle('shell:editor', (_e, p: string) => {
    const cwd = existsSync(p) && statSync(p).isDirectory() ? p : dirname(p)
    const chosen = getSettings().editor ?? process.env.RAMIFY_EDITOR
    const list = chosen ? [chosen] : EDITORS
    return launchFirst(list.map((c) => [c, [p]] as [string, string[]]), cwd)
  })
  ipcMain.handle('shell:terminal', (_e, p: string) => {
    const chosen = getSettings().terminal
    return launchFirst((chosen ? [chosen] : TERMINALS).map((t) => terminalArgs(t, p)), p)
  })
  ipcMain.handle('apps:find', () => ({
    editors: EDITORS.filter(onPath),
    terminals: process.platform === 'darwin' ? TERMINALS : TERMINALS.filter(onPath)
  }))
  ipcMain.handle('dialog:program', async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'Choose a program', properties: ['openFile'] })
    return r.canceled ? null : r.filePaths[0]
  })
  // Before changes are thrown away, a dated copy of the files goes to the Trash.
  ipcMain.handle('trash:copies', async (_e, repo: string, files: string[]) => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    // Not the temp folder: on Linux that's often a memory disk, which can't be moved to the Trash.
    const dir = join(app.getPath('userData'), `Ramify discarded changes ${stamp}`)
    let copied = 0
    for (const f of files) {
      const src = resolve(repo, f)
      if (relative(resolve(repo), src).startsWith('..') || !existsSync(src)) continue
      cpSync(src, join(dir, f), { recursive: true })
      copied++
    }
    if (copied) await shell.trashItem(dir)
  })
  ipcMain.handle('app:notify', (_e, title: string, body: string) => {
    if (!Notification.isSupported()) return
    const n = new Notification({ title, body, icon: iconPath() })
    n.on('click', () => {
      win?.show()
      win?.focus()
      win?.webContents.send('menu', 'checks')
    })
    n.show()
  })
  ipcMain.handle('app:log', (_e, line: string) => log(line))
  ipcMain.handle('app:showLogs', async () => {
    mkdirSync(app.getPath('logs'), { recursive: true })
    await shell.openPath(app.getPath('logs'))
  })
  ipcMain.on('menu:state', (_e, state: MenuState) => win && setMenu(win, state))
  ipcMain.handle('update:check', () => checkForUpdates())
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
