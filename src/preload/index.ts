import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { RamifyBridge, UpdateState } from '@shared/types'

const api: RamifyBridge = {
  invoke: (cmd, args) => ipcRenderer.invoke('core:invoke', cmd, args).catch((e: Error) => {
    // Strip Electron's "Error invoking remote method ..." prefix so users see the real message.
    throw new Error(String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
  }),
  coreVersion: () => ipcRenderer.invoke('core:version'),
  progress: () => ipcRenderer.invoke('core:progress'),
  pickFolder: (title) => ipcRenderer.invoke('dialog:folder', title),
  openExternal: (url) => ipcRenderer.invoke('shell:external', url),
  openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
  showInFolder: (p) => ipcRenderer.invoke('shell:showInFolder', p),
  openInEditor: (p) => ipcRenderer.invoke('shell:editor', p),
  openTerminal: (p) => ipcRenderer.invoke('shell:terminal', p),
  findApps: () => ipcRenderer.invoke('apps:find'),
  pickProgram: () => ipcRenderer.invoke('dialog:program'),
  trashCopies: (repo, files) => ipcRenderer.invoke('trash:copies', repo, files),
  pathForFile: (file) => webUtils.getPathForFile(file),
  notify: (title, body) => void ipcRenderer.invoke('app:notify', title, body),
  log: (line) => void ipcRenderer.invoke('app:log', line),
  showLogs: () => ipcRenderer.invoke('app:showLogs'),
  menuState: (state) => ipcRenderer.send('menu:state', state),
  onMenu: (cb) => {
    const listener = (_e: unknown, action: string) => cb(action)
    ipcRenderer.on('menu', listener)
    return () => ipcRenderer.removeListener('menu', listener)
  },
  onFocus: (cb) => {
    const listener = () => cb()
    ipcRenderer.on('app:focus', listener)
    return () => ipcRenderer.removeListener('app:focus', listener)
  },
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  homeDir: () => ipcRenderer.invoke('os:home'),
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (patch) => ipcRenderer.invoke('settings:set', patch)
  },
  auth: {
    getToken: () => ipcRenderer.invoke('auth:get'),
    setToken: (t) => ipcRenderer.invoke('auth:set', t),
    ghCliToken: () => ipcRenderer.invoke('auth:ghcli')
  },
  update: {
    get: () => ipcRenderer.invoke('update:get'),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.invoke('update:install'),
    on: (listener) => {
      const handler = (_e: unknown, state: UpdateState) => listener(state)
      ipcRenderer.on('update:state', handler)
      return () => ipcRenderer.removeListener('update:state', handler)
    }
  },
  appVersion: process.argv.find((a) => a.startsWith('--ramify-version='))?.slice('--ramify-version='.length) ?? '',
  watch: (p) => ipcRenderer.invoke('repo:watch', p),
  onRepoChanged: (cb) => {
    const listener = () => cb()
    ipcRenderer.on('repo:changed', listener)
    return () => ipcRenderer.removeListener('repo:changed', listener)
  },
  platform: process.platform
}

contextBridge.exposeInMainWorld('ramify', api)
