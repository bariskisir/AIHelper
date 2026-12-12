/**
 * Defines serializable AIHelper domain models and cross-process application contracts.
 */

/** Lists AI provider protocol types; OpenAI-compatible providers use API keys. */
export const AI_PROVIDER_TYPES = ['chatgpt', 'openai'] as const
/** Identifies the built-in AI providers that cannot be deleted. */
export const SYSTEM_AI_PROVIDER_IDS = ['chatgpt', 'openrouter', 'deepseek'] as const
export const APP_LOCALES = ['en', 'tr', 'de', 'fr', 'pt', 'zh', 'es', 'ru', 'ja', 'ko'] as const
export const THEME_MODES = ['system', 'light', 'dark'] as const
export const NAVBAR_POSITIONS = ['left', 'top'] as const
/** Defines the supported page zoom range and control increment. */
export const PAGE_ZOOM_LIMITS = { min: 0.5, max: 2, step: 0.1, default: 1 } as const
/** Defines the supported window opacity range, slider step, and default. */
export const WINDOW_OPACITY_LIMITS = { min: 0.1, max: 1, step: 0.1, default: 1 } as const
/** Identifies the selectable system tray icon styles. */
export const TRAY_ICON_PRESETS = ['default', 'bluetooth', 'weather'] as const
export type TrayIconPreset = (typeof TRAY_ICON_PRESETS)[number]
export const TIME_FORMATS = ['24-hour', '12-hour'] as const
export const EXPORT_FORMATS = ['txt', 'json'] as const
export const LOG_LEVELS = ['error', 'warn', 'info', 'debug', 'verbose'] as const
export const SCAN_MODES = ['text', 'image'] as const
export const VERBOSITY_LEVELS = ['low', 'medium', 'high'] as const
export const SERVICE_TIERS = ['normal', 'fast'] as const
export const THINKING_LEVELS = ['off', 'low', 'medium', 'high', 'xhigh'] as const

export type AiProviderType = (typeof AI_PROVIDER_TYPES)[number]
export type SystemAiProviderId = (typeof SYSTEM_AI_PROVIDER_IDS)[number]
export type AppLocale = (typeof APP_LOCALES)[number]
export type ThemeMode = (typeof THEME_MODES)[number]
export type NavbarPosition = (typeof NAVBAR_POSITIONS)[number]
export type TimeFormat = (typeof TIME_FORMATS)[number]
export type ExportFormat = (typeof EXPORT_FORMATS)[number]
export type LogLevel = (typeof LOG_LEVELS)[number]
export type ScanMode = (typeof SCAN_MODES)[number]
export type VerbosityLevel = (typeof VERBOSITY_LEVELS)[number]
export type ServiceTier = (typeof SERVICE_TIERS)[number]
export type ThinkingLevel = (typeof THINKING_LEVELS)[number]
export type DesktopPlatform = 'win32' | 'darwin' | 'linux'

/** A user-defined or built-in system prompt used to instruct the AI during scans. */
export interface SystemPrompt {
  id: string
  name: string
  text: string
  isBuiltIn: boolean
  type?: 'text' | 'image' | undefined
}

/** Optional USD pricing per one million tokens reported by an OpenAI-compatible provider. */
export interface AiModelPricing {
  prompt: number | null
  completion: number | null
}

/** Describes an available AI model with its capabilities and reasoning variants. */
export interface AiModel {
  id: string
  displayName: string
  description: string
  isDefault: boolean
  supportsThinking: boolean
  thinkingVariants: { value: string; description: string }[]
  /** Present when the provider reports input/output token pricing. */
  pricing?: AiModelPricing | undefined
}

/** One configured AI provider and its per-scan-mode model preferences. */
export interface AiProviderConfig {
  id: string
  name: string
  type: AiProviderType
  /** System providers ship with the app and cannot be deleted. */
  isSystem: boolean
  /** OpenAI-compatible base URL; empty for ChatGPT-type providers. */
  baseUrl: string
  textModel: string
  imageModel: string
  textThinkingLevel: ThinkingLevel
  imageThinkingLevel: ThinkingLevel
  verbosity: VerbosityLevel
  /** Only sent for ChatGPT-type providers. */
  serviceTier: ServiceTier
}

/** Built-in ChatGPT provider entry used as the safe fallback for scans. */
export const DEFAULT_CHATGPT_PROVIDER: AiProviderConfig = {
  id: 'chatgpt',
  name: 'ChatGPT',
  type: 'chatgpt',
  isSystem: true,
  baseUrl: '',
  textModel: '',
  imageModel: '',
  textThinkingLevel: 'low',
  imageThinkingLevel: 'low',
  verbosity: 'low',
  serviceTier: 'normal',
}

/** Built-in providers seeded into every settings document. */
export const DEFAULT_AI_PROVIDERS: AiProviderConfig[] = [
  DEFAULT_CHATGPT_PROVIDER,
  {
    id: 'openrouter',
    name: 'OpenRouter',
    type: 'openai',
    isSystem: true,
    baseUrl: 'https://openrouter.ai/api/v1',
    textModel: '',
    imageModel: '',
    textThinkingLevel: 'low',
    imageThinkingLevel: 'low',
    verbosity: 'low',
    serviceTier: 'normal',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    type: 'openai',
    isSystem: true,
    baseUrl: 'https://api.deepseek.com',
    textModel: '',
    imageModel: '',
    textThinkingLevel: 'low',
    imageThinkingLevel: 'low',
    verbosity: 'low',
    serviceTier: 'normal',
  },
]

/** Returns true when the identifier belongs to a non-deletable built-in provider. */
export const isSystemAiProviderId = (id: string): id is SystemAiProviderId =>
  (SYSTEM_AI_PROVIDER_IDS as readonly string[]).includes(id)

/** Provider-neutral account balance amount and billing unit. */
export interface ApiBalance {
  amount: number
  units: string
}

/** Renderer-safe state of one OpenAI-type provider: key presence, catalog, and balance. */
export interface OpenAiProviderState {
  providerId: string
  hasApiKey: boolean
  models: AiModel[]
  balance: ApiBalance[]
  error?: string | undefined
}

/** A single rate-limit window with usage percentage and display label. */
export interface ChatGptUsageWindow {
  label: string
  percent: number
  resetAt: number
}

/** Renderer-safe snapshot of the current ChatGPT authentication and model state. */
export interface ChatGptState {
  status: 'signed-out' | 'signing-in' | 'signed-in' | 'error'
  accountEmail: string | null
  limitLabel: string | null
  usageWindows: ChatGptUsageWindow[]
  models: AiModel[]
  error?: string | null | undefined
}

/** Persisted application-wide user preferences including model and theme settings. */
export interface AppSettings {
  settingsRevision: 2
  uiLanguage: AppLocale
  theme: ThemeMode
  navbarPosition: NavbarPosition
  pageZoom: number
  timeFormat: TimeFormat
  /** Collapses the settings category menu to an icon-only rail. */
  settingsMenuCollapsed: boolean
  /** Identifier of the AI provider used for scans. */
  aiProviderId: string
  /** Ordered system and custom AI providers with per-mode model preferences. */
  aiProviders: AiProviderConfig[]
  /** Reuses the text model for image scans unless a separate image model is configured. */
  useTextModelForImage: boolean
  textSystemPromptPreset: string
  textCustomSystemPrompt: string
  imageSystemPromptPreset: string
  imageCustomSystemPrompt: string
  systemPrompts: SystemPrompt[]
  compactMode: boolean
  alwaysOnTop: boolean
  contentProtection: boolean
  windowOpacity: number
  trayIcon: TrayIconPreset
  showTaskbar: boolean
  showTrayIcon: boolean
  minimizeToTrayOnClose: boolean
  startMinimized: boolean
  autoUpdate: boolean
  telemetryEnabled: boolean
  logLevel: LogLevel
}

export type AppSettingsPatch = Partial<Omit<AppSettings, 'settingsRevision'>>

export const DEFAULT_SETTINGS: AppSettings = {
  settingsRevision: 2,
  uiLanguage: 'en',
  theme: 'system',
  navbarPosition: 'top',
  pageZoom: PAGE_ZOOM_LIMITS.default,
  timeFormat: '24-hour',
  settingsMenuCollapsed: false,
  aiProviderId: 'chatgpt',
  aiProviders: DEFAULT_AI_PROVIDERS.map((provider) => ({ ...provider })),
  useTextModelForImage: true,
  textSystemPromptPreset: 'text-solver',
  textCustomSystemPrompt: '',
  imageSystemPromptPreset: 'image-solver',
  imageCustomSystemPrompt: '',
  systemPrompts: [
    {
      id: 'text-solver',
      name: 'Solver',
      text: 'You are a careful problem solver. Read the selected content, solve accurately, and give the final answer clearly.',
      isBuiltIn: true,
      type: 'text',
    },
    {
      id: 'image-solver',
      name: 'Solver',
      text: 'You are a careful image problem solver. Analyze the selected image area, solve math accurately, interpret charts, diagrams, UI, or other image content when present, and give the key answer concisely and clearly.',
      isBuiltIn: true,
      type: 'image',
    },
  ],
  compactMode: false,
  alwaysOnTop: false,
  contentProtection: true,
  windowOpacity: WINDOW_OPACITY_LIMITS.default,
  trayIcon: 'default',
  showTaskbar: true,
  showTrayIcon: false,
  minimizeToTrayOnClose: false,
  startMinimized: false,
  autoUpdate: true,
  telemetryEnabled: true,
  logLevel: 'info',
}

/** A single AI scan result stored within a session. */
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

/** A complete session document containing zero or one scan results. */
export interface SessionDocument {
  id: string
  title: string
  isDefaultTitle: boolean
  createdAt: string
  updatedAt: string
  item?: SessionItem | null | undefined
}

/** Lightweight session metadata shown in the sidebar list. */
export interface SessionSummary {
  id: string
  title: string
  isDefaultTitle: boolean
  createdAt: string
  updatedAt: string
  hasItem: boolean
  preview: string
  /** Scan type of the stored result, or null while the session is still empty. */
  scanMode: ScanMode | null
}

/** Stores the left sessions sidebar collapse state and runtime compact mode persisted with window geometry. */
export interface SidebarState {
  /** Whether the left sessions sidebar is expanded. */
  open: boolean
  /** Whether the runtime compact mode is active. */
  compact: boolean
}

/** Initial payload sent to the renderer on application startup. */
export interface BootstrapPayload {
  settings: AppSettings
  sessions: SessionSummary[]
  currentSession: SessionDocument
  chatGpt: ChatGptState
  /** Whether each OpenAI-type provider has a saved API key. */
  aiProviderKeys: Record<string, boolean>
  platform: DesktopPlatform
  version: string
  /** Persisted sidebar and compact-mode state, or null before the first persistence. */
  sidebar: SidebarState | null
}

/** Request shape for initiating a text-based AI scan. */
export interface ScanTextRequest {
  text: string
  imageDataUrl?: string | undefined
  settings: AppSettings
}

/** Request shape for initiating an image-based AI scan. */
export interface ScanImageRequest {
  imageDataUrl: string
  text?: string | undefined
  settings: AppSettings
}

/** Streamed result event emitted during an ongoing AI scan. */
export interface AiResultEvent {
  sessionId: string
  itemId: string
  delta: string
  isComplete: boolean
  inputText?: string | undefined
}

/** Emitted whenever the session list or current session document changes. */
export interface SessionUpdatedEvent {
  sessions: SessionSummary[]
  currentSession?: SessionDocument | undefined
}

/** Error event forwarded from the main process to the renderer. */
export interface AppErrorEvent {
  context?: 'scan' | 'provider' | 'session' | undefined
  message: string
  recoverable: boolean
}

/** Auto-updater state change event. */
export interface UpdateStateEvent {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'up-to-date' | 'error'
  version?: string
  percent?: number
  releaseNotes?: string
  message?: string
  pageUrl?: string
}

/** Log entry sent from the renderer process to the main process logger. */
export interface RendererLogEntry {
  level: LogLevel
  module: string
  message: string
  details?: string
}

/** Typed contract for the preload API exposed to the renderer via contextBridge. */
export interface AiHelperApi {
  bootstrap(): Promise<BootstrapPayload>
  saveSettings(patch: AppSettingsPatch): Promise<AppSettings>
  saveApiKey(apiKey: string): Promise<void>
  getApiKey(): Promise<string | null>
  deleteApiKey(): Promise<void>
  /** Validates one OpenAI-type provider key by fetching models, then persists it. */
  saveAiProviderApiKey(providerId: string, apiKey: string): Promise<OpenAiProviderState>
  /** Reads one OpenAI-type provider key only when explicitly requested by settings. */
  getAiProviderApiKey(providerId: string): Promise<string | null>
  /** Removes one OpenAI-type provider key. */
  deleteAiProviderApiKey(providerId: string): Promise<void>
  /** Fetches models and optional balance for one OpenAI-type provider. */
  refreshAiProvider(providerId: string): Promise<OpenAiProviderState>
  /** Deletes one custom AI provider together with its credentials. */
  deleteAiProvider(providerId: string): Promise<AppSettings>
  signInChatGpt(): Promise<void>
  signOutChatGpt(): Promise<ChatGptState>
  refreshChatGpt(): Promise<ChatGptState>
  requestScreenSelection(mode: ScanMode, repeat?: boolean): Promise<string>
  sendSelection(result: { left: number; top: number; width: number; height: number }): void
  captureScreen(box: { left: number; top: number; width: number; height: number }): Promise<string>
  scanText(request: ScanTextRequest): Promise<SessionItem>
  scanImage(request: ScanImageRequest): Promise<SessionItem>
  cancelScan(): Promise<void>
  listSessions(): Promise<SessionSummary[]>
  createSession(): Promise<SessionDocument>
  renameSession(id: string, title: string): Promise<SessionDocument>
  getSession(id: string): Promise<SessionDocument>
  deleteSession(id: string): Promise<SessionSummary[]>
  deleteAllSessions(): Promise<SessionSummary[]>
  exportSession(id: string | null, format: ExportFormat): Promise<boolean>
  fetchModels(): Promise<AiModel[]>
  setAlwaysOnTop(enabled: boolean): Promise<void>
  /** Applies a live window opacity without persisting it. Returns the applied value. */
  setWindowOpacity(opacity: number): Promise<number>
  /** Reports the current native window opacity. */
  getWindowOpacity(): Promise<number>
  /** Minimizes the main application window. */
  minimizeWindow(): Promise<void>
  /** Toggles maximized state and returns the resulting state. */
  toggleMaximizeWindow(): Promise<boolean>
  /** Closes the main application window through its graceful shutdown path. */
  closeWindow(): Promise<void>
  /** Reports whether the main application window is maximized. */
  isWindowMaximized(): Promise<boolean>
  /** Persists the sessions sidebar collapse state and runtime compact mode with window geometry. */
  setSidebarState(state: SidebarState): Promise<void>
  setTheme(theme: Exclude<ThemeMode, 'system'>): Promise<void>
  openExternal(url: string): Promise<void>
  openLogsDirectory(): Promise<void>
  writeLog(entry: RendererLogEntry): void
  checkForUpdates(): Promise<void>
  installUpdate(): Promise<void>
  onAiResult(listener: (event: AiResultEvent) => void): () => void
  onSessionUpdated(listener: (event: SessionUpdatedEvent) => void): () => void
  onChatGptState(listener: (event: ChatGptState) => void): () => void
  onError(listener: (event: AppErrorEvent) => void): () => void
  onUpdateState(listener: (event: UpdateStateEvent) => void): () => void
  /** Subscribes to native maximize and restore state changes. */
  onWindowMaximizedChange(listener: (maximized: boolean) => void): () => void
  /** Subscribes to settings navigation requested from native desktop UI. */
  onSettingsOpenRequested(listener: () => void): () => void
  onShortcut(listener: (shortcut: string) => void): () => void
}
