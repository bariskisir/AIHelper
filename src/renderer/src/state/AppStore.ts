import { SIDEBAR_WIDTH_LIMITS } from '@shared/constants'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import type {
  AiProviderKeySource,
  AiResultEvent,
  AppSettings,
  BootstrapPayload,
  ChatGptState,
  DesktopPlatform,
  OpenAiProviderState,
  ScanMode,
  SessionDocument,
  SessionSummary,
  UpdateStateEvent,
} from '@shared/types'

export type AppPage = 'workspace' | 'settings'
export type SettingsSection = 'general' | 'provider' | 'prompts' | 'window' | 'system' | 'about'
export type ScanStatus = 'idle' | 'scanning' | 'cancelling'

export interface ScanState {
  status: ScanStatus
  mode: ScanMode | null
  output: string
  inputText: string
  imageDataUrl: string | null
  sessionId: string | null
  itemId: string | null
}

export interface AppState {
  initialized: boolean
  page: AppPage
  settingsSection: SettingsSection
  settings: AppSettings
  platform: DesktopPlatform
  version: string
  chatGpt: ChatGptState
  aiProviderKeys: Record<string, boolean>
  aiProviderKeySources: Record<string, AiProviderKeySource>
  openAiProviders: Record<string, OpenAiProviderState>
  sessions: SessionSummary[]
  currentSession: SessionDocument | null
  scan: ScanState
  update: UpdateStateEvent
  sessionsSidebarOpen: boolean
  sessionsSidebarWidth: number
  settingsSidebarCollapsed: boolean
}

export const EMPTY_SCAN_STATE: ScanState = {
  status: 'idle',
  mode: null,
  output: '',
  inputText: '',
  imageDataUrl: null,
  sessionId: null,
  itemId: null,
}

const INITIAL_CHAT_GPT_STATE: ChatGptState = {
  status: 'signed-out',
  accountEmail: null,
  limitLabel: null,
  usageWindows: [],
  models: [],
  error: null,
}

export const createInitialAppState = (): AppState => ({
  initialized: false,
  page: 'workspace',
  settingsSection: 'general',
  settings: structuredClone(DEFAULT_SETTINGS),
  platform: 'win32',
  version: '0.0.0',
  chatGpt: structuredClone(INITIAL_CHAT_GPT_STATE),
  aiProviderKeys: {},
  aiProviderKeySources: {},
  openAiProviders: {},
  sessions: [],
  currentSession: null,
  scan: { ...EMPTY_SCAN_STATE },
  update: { state: 'idle' },
  sessionsSidebarOpen: false,
  sessionsSidebarWidth: SIDEBAR_WIDTH_LIMITS.default,
  settingsSidebarCollapsed: false,
})

export class AppStore {
  private state: AppState
  private readonly listeners = new Set<() => void>()

  public constructor(initialState: AppState = createInitialAppState()) {
    this.state = initialState
  }

  public getState = (): AppState => this.state

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  public hydrate(payload: BootstrapPayload): void {
    if (this.state.initialized) return
    this.update({
      ...this.state,
      initialized: true,
      settings: payload.settings,
      platform: payload.platform,
      version: payload.version,
      chatGpt: payload.chatGpt,
      aiProviderKeys: payload.aiProviderKeys,
      aiProviderKeySources: payload.aiProviderKeySources,
      sessions: payload.sessions,
      currentSession: payload.currentSession,
      sessionsSidebarOpen: payload.sidebar?.open ?? this.state.sessionsSidebarOpen,
      sessionsSidebarWidth:
        payload.sidebar?.width !== undefined
          ? Math.min(
              SIDEBAR_WIDTH_LIMITS.max,
              Math.max(SIDEBAR_WIDTH_LIMITS.min, Math.round(payload.sidebar.width)),
            )
          : this.state.sessionsSidebarWidth,
    })
  }

  public setPage(page: AppPage): void {
    if (this.state.page === page) return
    this.update({
      ...this.state,
      page,
    })
  }

  public setSettingsSection(section: SettingsSection): void {
    if (this.state.settingsSection === section) return
    this.update({ ...this.state, settingsSection: section })
  }

  public setSettings(settings: AppSettings): void {
    this.update({ ...this.state, settings })
  }

  public setChatGptState(chatGpt: ChatGptState): void {
    this.update({ ...this.state, chatGpt })
  }

  public setAiProviderKey(providerId: string, source: AiProviderKeySource | null): void {
    const aiProviderKeySources = { ...this.state.aiProviderKeySources }
    if (source) {
      aiProviderKeySources[providerId] = source
    } else {
      delete aiProviderKeySources[providerId]
    }
    this.update({
      ...this.state,
      aiProviderKeys: { ...this.state.aiProviderKeys, [providerId]: source !== null },
      aiProviderKeySources,
    })
  }

  public setOpenAiProviderState(state: OpenAiProviderState): void {
    this.update({
      ...this.state,
      openAiProviders: { ...this.state.openAiProviders, [state.providerId]: state },
    })
  }

  public clearOpenAiProviderState(providerId: string): void {
    const next = { ...this.state.openAiProviders }
    delete next[providerId]
    this.update({ ...this.state, openAiProviders: next })
  }

  public setSessions(sessions: SessionSummary[]): void {
    this.update({ ...this.state, sessions })
  }

  public addSessionSummary(summary: SessionSummary): void {
    this.update({
      ...this.state,
      sessions: [summary, ...this.state.sessions.filter((item) => item.id !== summary.id)],
    })
  }

  public replaceSessionSummary(summary: SessionSummary): void {
    const index = this.state.sessions.findIndex((item) => item.id === summary.id)
    const next =
      index === -1
        ? [summary, ...this.state.sessions]
        : this.state.sessions.map((item, idx) => (idx === index ? summary : item))
    this.update({ ...this.state, sessions: next })
  }

  public removeSessionSummary(sessionId: string): void {
    this.update({
      ...this.state,
      sessions: this.state.sessions.filter((item) => item.id !== sessionId),
    })
  }

  public setCurrentSession(session: SessionDocument | null): void {
    const resetsScan =
      this.state.scan.status === 'idle' && session?.id !== this.state.scan.sessionId
    this.update({
      ...this.state,
      currentSession: session,
      scan: resetsScan ? { ...EMPTY_SCAN_STATE } : this.state.scan,
    })
  }

  public replaceCurrentSession(session: SessionDocument): void {
    if (this.state.currentSession?.id !== session.id) return
    this.update({ ...this.state, currentSession: session })
  }

  public beginScan(mode: ScanMode, imageDataUrl: string | null = null): void {
    this.update({
      ...this.state,
      scan: {
        status: 'scanning',
        mode,
        output: '',
        inputText: '',
        imageDataUrl,
        sessionId: null,
        itemId: null,
      },
    })
  }

  public setScanCancelling(): void {
    if (this.state.scan.status !== 'scanning') return
    this.update({
      ...this.state,
      scan: { ...this.state.scan, status: 'cancelling' },
    })
  }

  public applyAiResult(event: AiResultEvent): void {
    const scan = this.state.scan
    if (event.isComplete && scan.status === 'idle') return
    this.update({
      ...this.state,
      scan: {
        ...scan,
        status: event.isComplete ? 'idle' : scan.status,
        output: event.delta ? `${scan.output}${event.delta}` : scan.output,
        inputText: event.inputText ?? scan.inputText,
        sessionId: event.sessionId,
        itemId: event.itemId,
      },
    })
  }

  public stopScan(): void {
    if (this.state.scan.status === 'idle') return
    this.update({
      ...this.state,
      scan: { ...this.state.scan, status: 'idle' },
    })
  }

  public setUpdateState(update: UpdateStateEvent): void {
    this.update({ ...this.state, update })
  }

  public setSessionsSidebarOpen(sessionsSidebarOpen: boolean): void {
    if (this.state.sessionsSidebarOpen === sessionsSidebarOpen) return
    this.update({ ...this.state, sessionsSidebarOpen })
  }

  public setSessionsSidebarWidth(width: number): void {
    const sessionsSidebarWidth = Math.min(
      SIDEBAR_WIDTH_LIMITS.max,
      Math.max(SIDEBAR_WIDTH_LIMITS.min, Math.round(width)),
    )
    if (this.state.sessionsSidebarWidth === sessionsSidebarWidth) return
    this.update({ ...this.state, sessionsSidebarWidth })
  }

  public setSettingsSidebarCollapsed(settingsSidebarCollapsed: boolean): void {
    if (this.state.settingsSidebarCollapsed === settingsSidebarCollapsed) return
    this.update({ ...this.state, settingsSidebarCollapsed })
  }

  private update(next: AppState): void {
    this.state = next
    for (const listener of this.listeners) listener()
  }
}

export const appStore = new AppStore()
