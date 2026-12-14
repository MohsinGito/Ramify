import { app, Menu, shell, type MenuItemConstructorOptions } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const APP_ID = 'io.github.MohsinGito.Ramify'
const REPO_URL = 'https://github.com/MohsinGito/Ramify'

/** The app icon: bundled next to the asar when packaged, from resources/ in development. */
export function iconPath(): string {
  return app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(app.getAppPath(), 'resources', 'icon.png')
}

/**
 * Identity that has to be set before `ready`: name, Windows AppUserModelID (taskbar grouping,
 * notifications), and in development a Linux desktop entry so docks show Ramify's icon instead of
 * Electron's.
 */
export function applyIdentity() {
  app.setName('Ramify')
  if (process.platform === 'win32') app.setAppUserModelId(APP_ID)
  if (process.platform === 'linux' && !app.isPackaged) installDevDesktopEntry()
}

/** Things that need `ready`: About panel, dock icon (macOS dev), and the app menu. */
export function applyBranding() {
  app.setAboutPanelOptions({
    applicationName: 'Ramify',
    applicationVersion: app.getVersion(),
    copyright: 'Copyright © 2026 MohsinGito',
    website: REPO_URL,
    iconPath: iconPath()
  })
  if (process.platform === 'darwin' && !app.isPackaged) app.dock?.setIcon(iconPath())
  Menu.setApplicationMenu(buildMenu())
}

/**
 * Wayland/X11 docks match windows to a .desktop file by app_id. A dev run would otherwise show the
 * generic Electron icon, so it gets its own hidden entry (a separate id, so it never shadows an
 * installed Ramify).
 */
function installDevDesktopEntry() {
  const id = `${APP_ID}.Dev`
  try {
    app.setDesktopName(`${id}.desktop`)
    const dir = join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'applications')
    const file = join(dir, `${id}.desktop`)
    const entry = [
      '[Desktop Entry]',
      'Type=Application',
      'Name=Ramify (dev)',
      `Icon=${iconPath()}`,
      `Exec="${process.execPath}" "${app.getAppPath()}"`,
      `StartupWMClass=${id}`,
      'NoDisplay=true',
      ''
    ].join('\n')
    if (existsSync(file) && readFileSync(file, 'utf8') === entry) return
    mkdirSync(dir, { recursive: true })
    writeFileSync(file, entry)
  } catch {
    // Cosmetic only.
  }
}

function buildMenu(): Menu {
  const isMac = process.platform === 'darwin'
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: 'Ramify',
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' }
            ]
          } satisfies MenuItemConstructorOptions
        ]
      : []),
    { label: 'File', submenu: [isMac ? { role: 'close' } : { role: 'quit' }] },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        ...(app.isPackaged ? [] : ([{ role: 'toggleDevTools' }] as MenuItemConstructorOptions[])),
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Ramify on GitHub', click: () => shell.openExternal(REPO_URL) },
        { label: 'Release notes', click: () => shell.openExternal(`${REPO_URL}/releases`) },
        { label: 'Report an issue', click: () => shell.openExternal(`${REPO_URL}/issues/new`) },
        ...(isMac ? [] : ([{ type: 'separator' }, { role: 'about', label: 'About Ramify' }] as MenuItemConstructorOptions[]))
      ]
    }
  ]
  return Menu.buildFromTemplate(template)
}
