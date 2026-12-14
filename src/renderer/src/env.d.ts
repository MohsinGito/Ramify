import type { RamifyBridge } from '@shared/types'

declare global {
  interface Window {
    ramify: RamifyBridge
  }
}
export {}
