/// <reference types="vite/client" />
import type { AuralisApi } from '@shared/api'

declare global {
  interface Window {
    auralis: AuralisApi
  }
}

export {}
