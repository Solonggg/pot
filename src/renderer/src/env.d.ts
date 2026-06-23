/// <reference types="vite/client" />
import type { PotApi } from '@shared/ipc'

declare global {
  interface Window {
    pot: PotApi
  }
}

export {}
