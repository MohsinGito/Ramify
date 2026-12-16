import { app, Menu, shell, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import type { MenuState } from '@shared/types'
import { REPO_URL } from './branding'

type Need = keyof MenuState

/**
 * The app menu. Every Ramify action is here with its shortcut; a click sends the action's id to the
 * window, which runs the same code as the matching button. Items that don't apply right now are
 * greyed out (the window sends `menu:state` whenever that changes).
 */
export function setMenu(win: BrowserWindow, state: MenuState | null) {
  const isMac = process.platform === 'darwin'
  const can = (needs: Need[]) => !!state && needs.every((n) => state[n])
  const item = (label: string, action: string, accelerator?: string, needs: Need[] = []): MenuItemConstructorOptions => ({
    label,
    accelerator,
    enabled: needs.length === 0 || can(needs),
    click: () => win.webContents.send('menu', action)
  })
  const sep: MenuItemConstructorOptions = { type: 'separator' }

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: 'Ramify',
            submenu: [
              item('About Ramify', 'about'),
              sep,
              item('Settings…', 'settings', 'CmdOrCtrl+,'),
              sep,
              { role: 'services' },
              sep,
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              sep,
              { role: 'quit' }
            ]
          } satisfies MenuItemConstructorOptions
        ]
      : []),
    {
      label: 'File',
      submenu: [
        item('New repository…', 'new-repo', 'CmdOrCtrl+N'),
        item('Add local repository…', 'add-local', 'CmdOrCtrl+O'),
        item('Clone repository…', 'clone', 'CmdOrCtrl+Shift+O'),
        ...(isMac ? [] : [sep, item('Settings…', 'settings', 'CmdOrCtrl+,')]),
        sep,
        isMac ? { role: 'close' } : { role: 'quit' }
      ]
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        item('Changes', 'view-changes', 'CmdOrCtrl+1', ['repo']),
        item('History', 'view-history', 'CmdOrCtrl+2', ['repo']),
        item('Branches', 'view-branches', 'CmdOrCtrl+3', ['repo']),
        item('Stashes', 'view-stashes', 'CmdOrCtrl+4', ['repo']),
        item('Pull requests', 'view-pulls', 'CmdOrCtrl+5', ['repo']),
        item('Issues', 'view-issues', 'CmdOrCtrl+6', ['repo']),
        sep,
        item('Show repository list', 'repo-list', 'CmdOrCtrl+T'),
        item('Show branch list', 'branch-list', 'CmdOrCtrl+B', ['repo']),
        item('Go to commit summary', 'focus-summary', 'CmdOrCtrl+G', ['repo']),
        item('Command palette', 'palette', 'CmdOrCtrl+K'),
        sep,
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        sep,
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : ([sep, { role: 'reload', accelerator: '' }, { role: 'toggleDevTools' }] as MenuItemConstructorOptions[]))
      ]
    },
    {
      label: 'Repository',
      submenu: [
        item('Push', 'push', 'CmdOrCtrl+P', ['repo', 'remote']),
        item('Pull', 'pull', 'CmdOrCtrl+Shift+P', ['repo', 'remote']),
        item('Fetch', 'fetch', 'CmdOrCtrl+Shift+T', ['repo', 'remote']),
        sep,
        item('View on GitHub', 'view-github', 'CmdOrCtrl+Shift+G', ['repo', 'github']),
        item('Open in terminal', 'terminal', 'CmdOrCtrl+`', ['repo']),
        item(isMac ? 'Show in Finder' : 'Show in folder', 'folder', 'CmdOrCtrl+Shift+F', ['repo']),
        item('Open in editor', 'editor', 'CmdOrCtrl+Shift+A', ['repo']),
        sep,
        item('Create issue on GitHub…', 'new-issue', 'CmdOrCtrl+I', ['repo', 'github']),
        sep,
        item('Repository settings…', 'repo-settings', undefined, ['repo']),
        item('Remove…', 'remove-repo', undefined, ['repo'])
      ]
    },
    {
      label: 'Branch',
      submenu: [
        item('New branch…', 'new-branch', 'CmdOrCtrl+Shift+N', ['repo']),
        item('Rename…', 'rename-branch', 'CmdOrCtrl+Shift+R', ['repo', 'branch']),
        item('Delete…', 'delete-branch', 'CmdOrCtrl+Shift+D', ['repo', 'branch']),
        sep,
        item('Discard all changes…', 'discard-all', 'CmdOrCtrl+Shift+Backspace', ['repo', 'changes']),
        item('Stash all changes', 'stash-all', 'CmdOrCtrl+Shift+S', ['repo', 'changes']),
        item('Show stashes', 'view-stashes', 'CmdOrCtrl+H', ['repo']),
        sep,
        item('Update from default branch', 'update-default', 'CmdOrCtrl+Shift+U', ['repo', 'branch', 'remote']),
        item('Compare to branch', 'compare', 'CmdOrCtrl+Shift+B', ['repo']),
        item('Merge into current branch…', 'merge', 'CmdOrCtrl+Shift+M', ['repo', 'branch']),
        item('Squash and merge into current branch…', 'squash-merge', 'CmdOrCtrl+Shift+H', ['repo', 'branch']),
        item('Rebase current branch…', 'rebase', 'CmdOrCtrl+Shift+E', ['repo', 'branch']),
        sep,
        item('Compare on GitHub', 'compare-github', 'CmdOrCtrl+Shift+C', ['repo', 'github', 'branch']),
        item('View branch on GitHub', 'view-branch-github', undefined, ['repo', 'github', 'branch']),
        item('Create or view pull request', 'pull-request', 'CmdOrCtrl+R', ['repo', 'github', 'branch']),
        item('Preview pull request…', 'preview-pr', 'CmdOrCtrl+Alt+P', ['repo', 'github', 'branch'])
      ]
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        item('Keyboard shortcuts', 'shortcuts', 'CmdOrCtrl+/'),
        item('Show logs', 'logs'),
        sep,
        { label: 'Ramify on GitHub', click: () => shell.openExternal(REPO_URL) },
        { label: 'Release notes', click: () => shell.openExternal(`${REPO_URL}/releases`) },
        { label: 'Report an issue', click: () => shell.openExternal(`${REPO_URL}/issues/new`) },
        ...(isMac ? [] : [sep, item('About Ramify', 'about')])
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
