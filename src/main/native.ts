import { app } from 'electron'
import { join } from 'node:path'

interface Core {
  invoke(cmd: string, args: unknown): Promise<unknown>
  coreVersion(): string
  progress(): string
}

let core: Core | null = null

/** Load the Rust core (a Node-API addon) once. */
export function loadCore(): Core {
  if (core) return core
  const file = app.isPackaged
    ? join(process.resourcesPath, 'native', 'ramify-core.node')
    : join(app.getAppPath(), 'native', 'ramify-core.node')
  const mod = { exports: {} as Core }
  process.dlopen(mod, file)
  core = mod.exports
  return core
}
