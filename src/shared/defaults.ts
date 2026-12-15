import { PAGE_ZOOM_LIMITS, WINDOW_OPACITY_LIMITS } from './constants'
import { DEFAULT_AI_PROVIDERS, DEFAULT_SYSTEM_PROMPTS } from './providers'
import type { AppSettings } from './types'

export const DEFAULT_SETTINGS: AppSettings = {
  settingsRevision: 3,
  uiLanguage: 'en',
  theme: 'system',
  accentColor: 'default',
  navbarPosition: 'top',
  pageZoom: PAGE_ZOOM_LIMITS.default,
  timeFormat: '24-hour',
  aiProviderId: 'chatgpt',
  aiProviders: DEFAULT_AI_PROVIDERS.map((provider) => ({ ...provider })),
  useTextModelForImage: true,
  textSystemPromptPreset: 'text-solver',
  imageSystemPromptPreset: 'image-solver',
  systemPrompts: DEFAULT_SYSTEM_PROMPTS.map((prompt) => ({ ...prompt })),
  alwaysOnTop: false,
  contentProtection: true,
  windowOpacity: WINDOW_OPACITY_LIMITS.default,
  trayIcon: 'default',
  showTaskbar: false,
  showTrayIcon: false,
  minimizeToTrayOnClose: false,
  startMinimized: false,
  autoUpdate: true,
  unattendedUpdates: false,
  telemetryEnabled: true,
  logLevel: 'info',
}
