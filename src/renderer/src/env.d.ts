/// <reference types="vite/client" />
import type { PocketApi } from '@shared/ipc'

declare global {
  interface Window {
    pocket: PocketApi
  }
}

export {}
