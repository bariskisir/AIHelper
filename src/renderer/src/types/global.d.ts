import type { AiHelperApi } from '@shared/ipc'

declare global {
  interface Window {
    app: AiHelperApi
  }
}
