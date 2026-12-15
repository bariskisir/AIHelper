import type {
  ACCENT_COLORS,
  AI_PROVIDER_TYPES,
  APP_LOCALES,
  LOG_LEVELS,
  NAVBAR_POSITIONS,
  RESOLVED_THEMES,
  SCAN_MODES,
  SERVICE_TIERS,
  SESSION_FORMATS,
  SHORTCUT_ACTIONS,
  THEME_MODES,
  THINKING_LEVELS,
  TIME_FORMATS,
  TRAY_ICON_PRESETS,
  VERBOSITY_LEVELS,
} from './constants'

export type AppLocale = (typeof APP_LOCALES)[number]
export type ThemeMode = (typeof THEME_MODES)[number]
export type ResolvedTheme = (typeof RESOLVED_THEMES)[number]
export type NavbarPosition = (typeof NAVBAR_POSITIONS)[number]
export type AccentColor = (typeof ACCENT_COLORS)[number]
export type TimeFormat = (typeof TIME_FORMATS)[number]
export type TrayIconPreset = (typeof TRAY_ICON_PRESETS)[number]
export type SessionFormat = (typeof SESSION_FORMATS)[number]
export type LogLevel = (typeof LOG_LEVELS)[number]
export type ScanMode = (typeof SCAN_MODES)[number]
export type AiProviderType = (typeof AI_PROVIDER_TYPES)[number]
export type ThinkingLevel = (typeof THINKING_LEVELS)[number]
export type VerbosityLevel = (typeof VERBOSITY_LEVELS)[number]
export type ServiceTier = (typeof SERVICE_TIERS)[number]
export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number]
export type DesktopPlatform = 'win32' | 'darwin' | 'linux'

export interface SystemPrompt {
  id: string
  name: string
  text: string
  isBuiltIn: boolean
  type?: 'text' | 'image' | undefined
}

export interface AiModelPricing {
  prompt: number | null
  completion: number | null
}

export interface AiModel {
  id: string
  displayName: string
  description: string
  isDefault: boolean
  supportsThinking: boolean
  thinkingVariants: { value: string; description: string }[]
  pricing?: AiModelPricing | undefined
}

export interface AiProviderConfig {
  id: string
  name: string
  type: AiProviderType
  isSystem: boolean
  baseUrl: string
  textModel: string
  imageModel: string
  textThinkingLevel: ThinkingLevel
  imageThinkingLevel: ThinkingLevel
  verbosity: VerbosityLevel
  serviceTier: ServiceTier
}

export interface ApiBalance {
  amount: number
  units: string
}

export type AiProviderKeySource = 'stored' | 'environment'

export interface OpenAiProviderState {
  providerId: string
  hasApiKey: boolean
  models: AiModel[]
  balance: ApiBalance[]
  error?: string | undefined
}

export interface ChatGptUsageWindow {
  label: string
  percent: number
  resetAt: number
}

export interface ChatGptState {
  status: 'signed-out' | 'signing-in' | 'signed-in' | 'error'
  accountEmail: string | null
  limitLabel: string | null
  usageWindows: ChatGptUsageWindow[]
  models: AiModel[]
  error?: string | null | undefined
}

export interface AppSettings {
  settingsRevision: 3
  uiLanguage: AppLocale
  theme: ThemeMode
  accentColor: AccentColor
  navbarPosition: NavbarPosition
  pageZoom: number
  timeFormat: TimeFormat
  aiProviderId: string
  aiProviders: AiProviderConfig[]
  useTextModelForImage: boolean
  textSystemPromptPreset: string
  imageSystemPromptPreset: string
  systemPrompts: SystemPrompt[]
  alwaysOnTop: boolean
  contentProtection: boolean
  windowOpacity: number
  trayIcon: TrayIconPreset
  showTaskbar: boolean
  showTrayIcon: boolean
  minimizeToTrayOnClose: boolean
  startMinimized: boolean
  autoUpdate: boolean
  unattendedUpdates: boolean
  telemetryEnabled: boolean
  logLevel: LogLevel
}

export type AppSettingsPatch = Partial<Omit<AppSettings, 'settingsRevision'>>

export interface SessionItem {
  id: string
  scanMode: ScanMode
  provider: string
  model: string
  thinkingLevel: string
  verbosity: VerbosityLevel
  systemPromptPreset: string
  systemPromptText: string
  input: string
  output: string
  imageDataUrl?: string | undefined
  createdAt: string
}

export interface SessionDocument {
  id: string
  title: string
  isDefaultTitle: boolean
  createdAt: string
  updatedAt: string
  item?: SessionItem | null | undefined
}

export interface SessionSummary {
  id: string
  title: string
  isDefaultTitle: boolean
  createdAt: string
  updatedAt: string
  hasItem: boolean
  preview: string
  scanMode: ScanMode | null
}

export interface SidebarState {
  open: boolean
  width?: number | undefined
}

export interface BootstrapPayload {
  settings: AppSettings
  sessions: SessionSummary[]
  currentSession: SessionDocument
  chatGpt: ChatGptState
  aiProviderKeys: Record<string, boolean>
  aiProviderKeySources: Record<string, AiProviderKeySource>
  platform: DesktopPlatform
  version: string
  sidebar: SidebarState | null
}

export interface ScanTextRequest {
  text: string
  imageDataUrl?: string | undefined
  settings: AppSettings
}

export interface ScanImageRequest {
  imageDataUrl: string
  text?: string | undefined
  settings: AppSettings
}

export interface AiResultEvent {
  sessionId: string
  itemId: string
  delta: string
  isComplete: boolean
  inputText?: string | undefined
  error?: string | undefined
}

export interface SessionUpdatedEvent {
  sessions: SessionSummary[]
  currentSession?: SessionDocument | undefined
}

export interface AppErrorEvent {
  context?: 'scan' | 'provider' | 'session' | 'screen' | 'window' | undefined
  message: string
  recoverable: boolean
}

export interface UpdateStateEvent {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'up-to-date' | 'error'
  version?: string
  percent?: number
  releaseNotes?: string
  message?: string
  pageUrl?: string
}

export interface RendererLogEntry {
  level: LogLevel
  module: string
  message: string
  details?: string
}

export interface ScreenSelection {
  displayIndex: number
  left: number
  top: number
  width: number
  height: number
}

export interface ScanBox {
  left: number
  top: number
  width: number
  height: number
}
