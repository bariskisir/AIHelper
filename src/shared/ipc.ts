import type {
  AiProviderKeySource,
  AiResultEvent,
  AppErrorEvent,
  AppSettings,
  AppSettingsPatch,
  BootstrapPayload,
  ChatGptState,
  OpenAiProviderState,
  RendererLogEntry,
  ResolvedTheme,
  ScanBox,
  ScanImageRequest,
  ScanTextRequest,
  ScreenSelection,
  SessionDocument,
  SessionFormat,
  SessionSummary,
  SessionUpdatedEvent,
  ShortcutAction,
  SidebarState,
  UpdateStateEvent,
} from './types'

export enum IpcChannel {
  AppBootstrap = 'app:bootstrap',
  SettingsSave = 'settings:save',
  AiProviderKeySave = 'ai-provider:key-save',
  AiProviderKeyGet = 'ai-provider:key-get',
  AiProviderKeyDelete = 'ai-provider:key-delete',
  AiProviderRefresh = 'ai-provider:refresh',
  AiProviderDelete = 'ai-provider:delete',
  ChatGptSignIn = 'chatgpt:sign-in',
  ChatGptSignOut = 'chatgpt:sign-out',
  ChatGptRefresh = 'chatgpt:refresh',
  ScreenSelect = 'screen:select',
  ScreenCapture = 'screen:capture',
  ScreenSelection = 'screen:selection',
  AiScanText = 'ai:scan-text',
  AiScanImage = 'ai:scan-image',
  AiCancel = 'ai:cancel',
  SessionList = 'session:list',
  SessionGet = 'session:get',
  SessionCreate = 'session:create',
  SessionRename = 'session:rename',
  SessionDelete = 'session:delete',
  SessionDeleteAll = 'session:delete-all',
  SessionExport = 'session:export',
  WindowAlwaysOnTop = 'window:always-on-top',
  WindowSetOpacity = 'window:set-opacity',
  WindowGetOpacity = 'window:get-opacity',
  WindowMinimize = 'window:minimize',
  WindowToggleMaximize = 'window:toggle-maximize',
  WindowClose = 'window:close',
  WindowIsMaximized = 'window:is-maximized',
  WindowSidebarStateSet = 'window:sidebar-state-set',
  ThemeSet = 'theme:set',
  ShellOpenExternal = 'shell:open-external',
  LogsOpenDirectory = 'logs:open-directory',
  LogWrite = 'logs:write',
  UpdatesCheck = 'updates:check',
  UpdatesInstall = 'updates:install',
  AiResult = 'event:ai-result',
  SessionUpdated = 'event:session-updated',
  ChatGptState = 'event:chatgpt-state',
  AppError = 'event:error',
  UpdateState = 'event:update-state',
  WindowMaximizedChanged = 'event:window-maximized-changed',
  SettingsOpenRequested = 'event:settings-open-requested',
  Shortcut = 'event:shortcut',
}

export interface AiHelperApi {
  bootstrap(): Promise<BootstrapPayload>
  saveSettings(patch: AppSettingsPatch): Promise<AppSettings>
  saveApiKey(providerId: string, apiKey: string): Promise<OpenAiProviderState>
  getApiKey(providerId: string): Promise<string | null>
  deleteApiKey(providerId: string): Promise<AiProviderKeySource | null>
  refreshAiProvider(providerId: string): Promise<OpenAiProviderState>
  deleteAiProvider(providerId: string): Promise<AppSettings>
  signInChatGpt(): Promise<void>
  signOutChatGpt(): Promise<ChatGptState>
  refreshChatGpt(): Promise<ChatGptState>
  requestScreenSelection(mode: 'text' | 'image', repeat?: boolean): Promise<string | null>
  captureScreen(box: ScanBox): Promise<string>
  sendSelection(result: ScreenSelection | null): void
  scanText(request: ScanTextRequest): Promise<void>
  scanImage(request: ScanImageRequest): Promise<void>
  cancelScan(): Promise<void>
  listSessions(): Promise<SessionSummary[]>
  createSession(): Promise<SessionDocument>
  renameSession(id: string, title: string): Promise<SessionDocument>
  getSession(id: string): Promise<SessionDocument>
  deleteSession(id: string): Promise<SessionSummary[]>
  deleteAllSessions(): Promise<SessionSummary[]>
  exportSession(id: string | null, format: SessionFormat, dialogTitle: string): Promise<boolean>
  setAlwaysOnTop(enabled: boolean): Promise<void>
  setWindowOpacity(opacity: number): Promise<number>
  getWindowOpacity(): Promise<number>
  minimizeWindow(): Promise<void>
  toggleMaximizeWindow(): Promise<boolean>
  closeWindow(): Promise<void>
  isWindowMaximized(): Promise<boolean>
  setSidebarState(state: SidebarState): Promise<void>
  setTheme(theme: ResolvedTheme): Promise<void>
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
  onWindowMaximizedChange(listener: (maximized: boolean) => void): () => void
  onSettingsOpenRequested(listener: () => void): () => void
  onShortcut(listener: (action: ShortcutAction) => void): () => void
}
