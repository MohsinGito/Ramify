// Builds the Rust core (native/) and copies the shared library to
// native/ramify-core.node so Electron can load it as a Node-API addon.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const nativeDir = join(root, 'native')
const release = process.argv.includes('--release')
const target = process.env.RAMIFY_TARGET // optional cross target, e.g. aarch64-apple-darwin

const args = ['build', ...(release ? ['--release'] : []), ...(target ? ['--target', target] : [])]
console.log(`› cargo ${args.join(' ')}`)
const res = spawnSync('cargo', args, { cwd: nativeDir, stdio: 'inherit', shell: process.platform === 'win32' })
if (res.status !== 0) process.exit(res.status ?? 1)

const libName = {
  linux: 'libramify_core.so',
  darwin: 'libramify_core.dylib',
  win32: 'ramify_core.dll'
}[process.platform]
const outDir = join(nativeDir, 'target', ...(target ? [target] : []), release ? 'release' : 'debug')
const src = join(outDir, libName)
if (!existsSync(src)) {
  console.error(`Built library not found at ${src}`)
  process.exit(1)
}
copyFileSync(src, join(nativeDir, 'ramify-core.node'))
console.log('› native/ramify-core.node ready')
