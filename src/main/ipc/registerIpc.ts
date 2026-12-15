import { writeFile } from 'node:fs/promises'
import { APP_AUTHOR_URL } from '@shared/appInfo'
import {
  LOG_LEVELS,
  SESSION_FORMATS,
  SIDEBAR_WIDTH_LIMITS,
  WINDOW_OPACITY_LIMITS,
} from '@shared/constants'
import { IpcChannel } from '@shared/ipc'
import type {
  AiProviderKeySource,
  AiResultEvent,
  AppErrorEvent,
  AppSettingsPatch,
  BootstrapPayload,
  DesktopPlatform,
  OpenAiProviderState,
  ScanImageRequest,
  ScanTextRequest,
  SessionItem,
  SessionSummary,
  SessionUpdatedEvent,
  UpdateStateEvent,
} from '@shared/types'
import { app, type BrowserWindow, dialog, ipcMain, shell, type WebContents } from 'electron'
import { z } from 'zod'
import type { AiProviderService } from '../ai/AiProviderService'
import type { ChatGptService } from '../ai/ChatGptService'
import type { OpenAiCompatibleService } from '../ai/OpenAiCompatibleService'
import type { CredentialStore } from '../credentials/CredentialStore'
import type { Logger } from '../logging/Logger'
import type { OcrService } from '../ocr/OcrService'
import type { ScreenCaptureService } from '../screen/ScreenCaptureService'
import { renderSessions } from '../sessions/SessionExporter'
import type { SessionStore } from '../sessions/SessionStore'
import { settingsPatchSchema, settingsSchema } from '../settings/SettingsSchema'
import type { SettingsStore } from '../settings/SettingsStore'
import type { TrayManager } from '../tray/TrayManager'
import type { UpdateService } from '../updates/UpdateService'
import type { WindowManager } from '../window/WindowManager'

const scanTextSchema = z.object({
  text: z.string().trim().max(200_000).optional().default(''),
  imageDataUrl: z.string().max(50_000_000).optional(),
  settings: settingsSchema,
})
const scanImageSchema = z.object({
  imageDataUrl: z.string().min(1).max(50_000_000),
  text: z.string().trim().max(200_000).optional(),
  settings: settingsSchema,
})
const aiProviderIdSchema = z.string().trim().min(1).max(100)
const aiProviderKeySchema = z.string().trim().min(1).max(2_048)
const sessionIdSchema = z.uuid()
const sessionRenameSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(200),
})
const sessionFormatSchema = z.enum(SESSION_FORMATS)
const dialogTitleSchema = z.string().trim().min(1).max(120)
const scanBoxSchema = z.object({
  left: z.number().finite(),
  top: z.number().finite(),
  width: z.number().positive(),
  height: z.number().positive(),
})
const rendererLogSchema = z.object({
  level: z.enum(LOG_LEVELS),
  module: z.string().trim().min(1).max(100),
  message: z.string().trim().min(1).max(1_000),
  details: z.string().max(8_000).optional(),
})
const sidebarStateSchema = z.object({
  open: z.boolean(),
  width: z.number().int().min(SIDEBAR_WIDTH_LIMITS.min).max(SIDEBAR_WIDTH_LIMITS.max).optional(),
})

const TRUSTED_EXTERNAL_ORIGINS = new Set([
  'https://github.com',
  'https://chatgpt.com',
  'https://auth.openai.com',
  'https://platform.openai.com',
  'https://openrouter.ai',
  'https://deepseek.com',
  APP_AUTHOR_URL,
])

const toDesktopPlatform = (platform: NodeJS.Platform): DesktopPlatform => {
  if (platform === 'darwin' || platform === 'linux') return platform
  return 'win32'
}

export interface IpcServices {
  settingsStore: SettingsStore
  sessionStore: SessionStore
  credentials: CredentialStore
  chatGpt: ChatGptService
  openAiCompatible: OpenAiCompatibleService
  aiProvider: AiProviderService
  screenCapture: ScreenCaptureService
  ocr: OcrService
  tray: TrayManager
  updater: UpdateService
  logger: Logger
  windowManager: WindowManager
}

export const removeIpcHandlers = (): void => {
  for (const channel of Object.values(IpcChannel)) {
    ipcMain.removeHandler(channel)
  }
  ipcMain.removeAllListeners(IpcChannel.LogWrite)
}

export const registerIpc = (window: BrowserWindow, services: IpcServices): void => {
  removeIpcHandlers()

  const assertSender = (sender: WebContents): void => {
    if (sender.id !== window.webContents.id) throw new Error('Untrusted IPC sender.')
  }

  const send = <T>(channel: IpcChannel, payload: T): void => {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }

  let activeScan: AbortController | null = null

  services.updater.initialize((event: UpdateStateEvent) => send(IpcChannel.UpdateState, event))
  window.on('maximize', () => send(IpcChannel.WindowMaximizedChanged, true))
  window.on('unmaximize', () => send(IpcChannel.WindowMaximizedChanged, false))

  ipcMain.handle(IpcChannel.AppBootstrap, async (event): Promise<BootstrapPayload> => {
    assertSender(event.sender)
    const settings = await services.settingsStore.loadSettings()
    window.setAlwaysOnTop(settings.alwaysOnTop)
    window.webContents.setZoomFactor(settings.pageZoom)
    window.setContentProtection(settings.contentProtection)
    window.setOpacity(settings.windowOpacity)
    window.setSkipTaskbar(!settings.showTaskbar)
    if (process.platform === 'linux') {
      settings.showTrayIcon = false
      settings.minimizeToTrayOnClose = false
      settings.startMinimized = false
      settings.showTaskbar = true
    }
    let sessions = await services.sessionStore.listSessions()
    if (sessions.length === 0) {
      await services.sessionStore.createSession()
      sessions = await services.sessionStore.listSessions()
    }
    const firstSession = sessions[0]
    if (!firstSession) throw new Error('Session workspace could not be initialized.')
    const openAiProviders = settings.aiProviders.filter((provider) => provider.type === 'openai')
    const aiProviderKeys: Record<string, boolean> = {}
    const aiProviderKeySources: Record<string, AiProviderKeySource> = {}
    for (const provider of openAiProviders) {
      const source = await services.credentials.getAiProviderApiKeySource(provider.id)
      aiProviderKeys[provider.id] = source !== null
      if (source) aiProviderKeySources[provider.id] = source
    }
    return {
      settings,
      sessions,
      currentSession: await services.sessionStore.getSession(firstSession.id),
      chatGpt: services.chatGpt.getState(),
      aiProviderKeys,
      aiProviderKeySources,
      platform: toDesktopPlatform(process.platform),
      version: app.getVersion(),
      sidebar: services.windowManager.getSidebarState(),
    }
  })

  ipcMain.handle(IpcChannel.SettingsSave, async (event, input: unknown) => {
    assertSender(event.sender)
    const patch = settingsPatchSchema.parse(input) as AppSettingsPatch
    if (process.platform === 'linux') {
      delete patch.showTrayIcon
      delete patch.minimizeToTrayOnClose
      delete patch.startMinimized
      delete patch.showTaskbar
    }
    const saved = await services.settingsStore.updateSettings(patch)
    window.setAlwaysOnTop(saved.alwaysOnTop)
    window.setContentProtection(saved.contentProtection)
    window.setOpacity(saved.windowOpacity)
    window.setSkipTaskbar(!saved.showTaskbar)
    window.webContents.setZoomFactor(saved.pageZoom)
    services.tray.applySettings(saved)
    services.updater.applySettings(saved)
    services.logger.setLevel(saved.logLevel)
    return saved
  })

  const getOpenAiProvider = async (providerId: string) => {
    const settings = await services.settingsStore.loadSettings()
    const provider = settings.aiProviders.find((candidate) => candidate.id === providerId)
    if (!provider) throw new Error('AI provider could not be found.')
    if (provider.type !== 'openai') throw new Error('This AI provider does not use an API key.')
    return { settings, provider }
  }

  ipcMain.handle(
    IpcChannel.AiProviderKeySave,
    async (event, providerIdInput: unknown, keyInput: unknown) => {
      assertSender(event.sender)
      const providerId = aiProviderIdSchema.parse(providerIdInput)
      const apiKey = aiProviderKeySchema.parse(keyInput)
      const { provider } = await getOpenAiProvider(providerId)
      const connection = { providerId, baseUrl: provider.baseUrl, apiKey }
      const models = await services.openAiCompatible.fetchModels(connection)
      const balance = await services.openAiCompatible.fetchBalance(connection)
      await services.credentials.saveAiProviderApiKey(providerId, apiKey)
      return {
        providerId,
        hasApiKey: true,
        models,
        balance,
      } satisfies OpenAiProviderState
    },
  )

  ipcMain.handle(IpcChannel.AiProviderKeyGet, async (event, providerIdInput: unknown) => {
    assertSender(event.sender)
    return services.credentials.getAiProviderApiKey(aiProviderIdSchema.parse(providerIdInput))
  })

  ipcMain.handle(IpcChannel.AiProviderKeyDelete, async (event, providerIdInput: unknown) => {
    assertSender(event.sender)
    const providerId = aiProviderIdSchema.parse(providerIdInput)
    await services.credentials.deleteAiProviderApiKey(providerId)
    return services.credentials.getAiProviderApiKeySource(providerId)
  })

  ipcMain.handle(IpcChannel.AiProviderRefresh, async (event, providerIdInput: unknown) => {
    assertSender(event.sender)
    const providerId = aiProviderIdSchema.parse(providerIdInput)
    const { provider } = await getOpenAiProvider(providerId)
    const apiKey = await services.credentials.getAiProviderApiKey(providerId)
    if (!apiKey) {
      return {
        providerId,
        hasApiKey: false,
        models: [],
        balance: [],
      } satisfies OpenAiProviderState
    }
    const connection = { providerId, baseUrl: provider.baseUrl, apiKey }
    const models = await services.openAiCompatible.fetchModels(connection)
    const balance = await services.openAiCompatible.fetchBalance(connection)
    return {
      providerId,
      hasApiKey: true,
      models,
      balance,
    } satisfies OpenAiProviderState
  })

  ipcMain.handle(IpcChannel.AiProviderDelete, async (event, providerIdInput: unknown) => {
    assertSender(event.sender)
    const providerId = aiProviderIdSchema.parse(providerIdInput)
    const settings = await services.settingsStore.loadSettings()
    const provider = settings.aiProviders.find((candidate) => candidate.id === providerId)
    if (!provider) return settings
    if (provider.isSystem) throw new Error('System AI providers cannot be removed.')
    const remainingProviders = settings.aiProviders.filter(
      (candidate) => candidate.id !== providerId,
    )
    const updated = await services.settingsStore.updateSettings({
      aiProviders: remainingProviders,
      aiProviderId: settings.aiProviderId === providerId ? 'chatgpt' : settings.aiProviderId,
    })
    await services.credentials.removeAiProvider(providerId)
    return updated
  })

  ipcMain.handle(IpcChannel.ChatGptSignIn, async (event) => {
    assertSender(event.sender)
    await services.chatGpt.signIn()
  })

  ipcMain.handle(IpcChannel.ChatGptSignOut, async (event) => {
    assertSender(event.sender)
    return services.chatGpt.signOut()
  })

  ipcMain.handle(IpcChannel.ChatGptRefresh, async (event) => {
    assertSender(event.sender)
    return services.chatGpt.refresh()
  })

  ipcMain.handle(IpcChannel.ScreenSelect, async (event, mode: unknown, repeat: unknown) => {
    assertSender(event.sender)
    if (mode !== 'text' && mode !== 'image') throw new Error('Invalid scan mode.')
    return services.screenCapture.select(mode, repeat === true)
  })

  ipcMain.handle(IpcChannel.ScreenCapture, async (event, boxInput: unknown) => {
    assertSender(event.sender)
    return services.screenCapture.capture(scanBoxSchema.parse(boxInput))
  })

  const runScan = async (
    scanMode: 'text' | 'image',
    request: ScanTextRequest | ScanImageRequest,
  ): Promise<void> => {
    const scanSettings = request.settings
    const imageDataUrl = request.imageDataUrl
    const text = 'text' in request ? (request.text ?? '') : ''
    let input = text.trim()
    if (scanMode === 'text' && imageDataUrl) {
      try {
        const recognized = await services.ocr.recognize(imageDataUrl)
        if (recognized) input = recognized
      } catch (error) {
        services.logger.error('IPC', 'OCR recognition failed.', error)
      }
    }
    const promptText = scanMode === 'image' ? text.trim() || 'Analyze this image.' : ''
    const model = await services.aiProvider.resolveModelForScan(scanSettings, scanMode)
    const item: SessionItem = {
      id: crypto.randomUUID(),
      scanMode,
      provider: services.aiProvider.getActiveProviderId(scanSettings),
      model,
      thinkingLevel: services.aiProvider.resolveThinkingLevel(scanSettings, scanMode),
      verbosity: services.aiProvider.resolveVerbosity(scanSettings),
      systemPromptPreset:
        scanMode === 'text'
          ? scanSettings.textSystemPromptPreset
          : scanSettings.imageSystemPromptPreset,
      systemPromptText: services.aiProvider.resolveSystemPrompt(scanSettings, scanMode),
      input: scanMode === 'image' ? text.trim() : input,
      output: '',
      ...(imageDataUrl ? { imageDataUrl } : {}),
      createdAt: new Date().toISOString(),
    }
    const session = await services.sessionStore.createSession()
    services.logger.info(
      `IPC:${scanMode === 'text' ? 'AiScanText' : 'AiScanImage'}`,
      'Executing scan request.',
      {
        provider: item.provider,
        model: item.model,
        thinkingLevel: item.thinkingLevel,
        inputLength: item.input.length,
        hasImage: Boolean(imageDataUrl),
      },
    )
    send<SessionUpdatedEvent>(IpcChannel.SessionUpdated, {
      sessions: await services.sessionStore.listSessions(),
      currentSession: session,
    })
    send<AiResultEvent>(IpcChannel.AiResult, {
      sessionId: session.id,
      itemId: item.id,
      delta: '',
      isComplete: false,
      inputText: item.input,
    })
    const controller = new AbortController()
    activeScan = controller
    try {
      const output = await services.aiProvider.streamScan(
        scanSettings,
        scanMode,
        scanMode === 'image' ? promptText : input || '.',
        scanMode === 'image' ? imageDataUrl : undefined,
        {
          onDelta: (delta) =>
            send<AiResultEvent>(IpcChannel.AiResult, {
              sessionId: session.id,
              itemId: item.id,
              delta,
              isComplete: false,
            }),
          signal: controller.signal,
        },
      )
      item.output = output
      const updated = await services.sessionStore.setSessionItem(session.id, item)
      send<AiResultEvent>(IpcChannel.AiResult, {
        sessionId: session.id,
        itemId: item.id,
        delta: '',
        isComplete: true,
      })
      send<SessionUpdatedEvent>(IpcChannel.SessionUpdated, {
        sessions: await services.sessionStore.listSessions(),
        currentSession: updated,
      })
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') {
        item.output = item.output || '(cancelled)'
        await services.sessionStore.setSessionItem(session.id, item)
        send<AiResultEvent>(IpcChannel.AiResult, {
          sessionId: session.id,
          itemId: item.id,
          delta: '',
          isComplete: true,
        })
        send<SessionUpdatedEvent>(IpcChannel.SessionUpdated, {
          sessions: await services.sessionStore.listSessions(),
        })
        return
      }
      const message = error instanceof Error ? error.message : 'The scan could not be completed.'
      services.logger.error('IPC', 'Scan request failed.', error)
      send<AppErrorEvent>(IpcChannel.AppError, {
        context: 'scan',
        message,
        recoverable: true,
      })
      throw error
    } finally {
      if (activeScan === controller) activeScan = null
    }
  }

  ipcMain.handle(IpcChannel.AiScanText, async (event, input: unknown) => {
    assertSender(event.sender)
    return runScan('text', scanTextSchema.parse(input))
  })

  ipcMain.handle(IpcChannel.AiScanImage, async (event, input: unknown) => {
    assertSender(event.sender)
    return runScan('image', scanImageSchema.parse(input))
  })

  ipcMain.handle(IpcChannel.AiCancel, async (event) => {
    assertSender(event.sender)
    activeScan?.abort()
    activeScan = null
  })

  ipcMain.handle(IpcChannel.SessionList, async (event): Promise<SessionSummary[]> => {
    assertSender(event.sender)
    return services.sessionStore.listSessions()
  })

  ipcMain.handle(IpcChannel.SessionCreate, async (event) => {
    assertSender(event.sender)
    const session = await services.sessionStore.createSession()
    send<SessionUpdatedEvent>(IpcChannel.SessionUpdated, {
      sessions: await services.sessionStore.listSessions(),
      currentSession: session,
    })
    return session
  })

  ipcMain.handle(IpcChannel.SessionGet, async (event, input: unknown) => {
    assertSender(event.sender)
    return services.sessionStore.getSession(sessionIdSchema.parse(input))
  })

  ipcMain.handle(IpcChannel.SessionRename, async (event, input: unknown) => {
    assertSender(event.sender)
    const { id, title } = sessionRenameSchema.parse(input)
    const session = await services.sessionStore.renameSession(id, title)
    send<SessionUpdatedEvent>(IpcChannel.SessionUpdated, {
      sessions: await services.sessionStore.listSessions(),
      currentSession: session,
    })
    return session
  })

  ipcMain.handle(IpcChannel.SessionDelete, async (event, input: unknown) => {
    assertSender(event.sender)
    const sessions = await services.sessionStore.deleteSession(sessionIdSchema.parse(input))
    send<SessionUpdatedEvent>(IpcChannel.SessionUpdated, { sessions })
    return sessions
  })

  ipcMain.handle(IpcChannel.SessionDeleteAll, async (event) => {
    assertSender(event.sender)
    const sessions = await services.sessionStore.deleteAllSessions()
    send<SessionUpdatedEvent>(IpcChannel.SessionUpdated, { sessions })
    return sessions
  })

  ipcMain.handle(
    IpcChannel.SessionExport,
    async (event, idInput: unknown, formatInput: unknown, dialogTitleInput: unknown) => {
      assertSender(event.sender)
      const format = sessionFormatSchema.parse(formatInput)
      const dialogTitle = dialogTitleSchema.parse(dialogTitleInput)
      const sessions = idInput
        ? [await services.sessionStore.getSession(sessionIdSchema.parse(idInput))]
        : await Promise.all(
            (await services.sessionStore.listSessions()).map((session) =>
              services.sessionStore.getSession(session.id),
            ),
          )
      const firstTitle = sessions[0]?.title ?? 'session'
      const defaultName =
        sessions.length === 1 ? firstTitle.replace(/[<>:"/\\|?*]/g, '-') : 'all-sessions'
      const result = await dialog.showSaveDialog(window, {
        title: dialogTitle,
        defaultPath: `${defaultName}.${format}`,
        filters: [{ name: format.toUpperCase(), extensions: [format] }],
      })
      if (result.canceled || !result.filePath) return false
      await writeFile(result.filePath, renderSessions(sessions, format), 'utf8')
      return true
    },
  )

  ipcMain.handle(IpcChannel.WindowAlwaysOnTop, (event, enabled: unknown) => {
    assertSender(event.sender)
    if (typeof enabled !== 'boolean') throw new Error('Invalid window preference.')
    window.setAlwaysOnTop(enabled)
  })

  ipcMain.handle(IpcChannel.WindowSetOpacity, (event, input: unknown) => {
    assertSender(event.sender)
    const opacity = Number(input)
    if (!Number.isFinite(opacity)) throw new Error('Invalid window opacity.')
    const clamped = Math.min(
      WINDOW_OPACITY_LIMITS.max,
      Math.max(WINDOW_OPACITY_LIMITS.min, opacity),
    )
    window.setOpacity(clamped)
    return clamped
  })

  ipcMain.handle(IpcChannel.WindowGetOpacity, (event) => {
    assertSender(event.sender)
    return window.getOpacity()
  })

  ipcMain.handle(IpcChannel.WindowMinimize, (event) => {
    assertSender(event.sender)
    window.minimize()
  })

  ipcMain.handle(IpcChannel.WindowToggleMaximize, (event) => {
    assertSender(event.sender)
    if (window.isMaximized()) {
      window.unmaximize()
      return false
    }
    window.maximize()
    return true
  })

  ipcMain.handle(IpcChannel.WindowClose, (event) => {
    assertSender(event.sender)
    window.close()
  })

  ipcMain.handle(IpcChannel.WindowIsMaximized, (event) => {
    assertSender(event.sender)
    return window.isMaximized()
  })

  ipcMain.handle(IpcChannel.WindowSidebarStateSet, (event, input: unknown) => {
    assertSender(event.sender)
    services.windowManager.setSidebarState(sidebarStateSchema.parse(input))
  })

  ipcMain.handle(IpcChannel.ThemeSet, (event, theme: unknown) => {
    assertSender(event.sender)
    if (theme !== 'light' && theme !== 'dark') throw new Error('Invalid theme.')
    if (process.platform === 'darwin') {
      window.setTitleBarOverlay({
        color: theme === 'dark' ? '#1f1f1f' : '#f4f4f4',
        symbolColor: theme === 'dark' ? '#ffffff99' : '#00000099',
        height: 42,
      })
    }
  })

  ipcMain.handle(IpcChannel.ShellOpenExternal, async (event, input: unknown) => {
    assertSender(event.sender)
    if (typeof input !== 'string') throw new Error('Invalid external URL.')
    const url = new URL(input)
    if (!TRUSTED_EXTERNAL_ORIGINS.has(url.origin)) throw new Error('This URL is not allowed.')
    await shell.openExternal(url.toString())
  })

  ipcMain.handle(IpcChannel.LogsOpenDirectory, async (event) => {
    assertSender(event.sender)
    const error = await shell.openPath(services.logger.getLogsDirectory())
    if (error) throw new Error(error)
  })

  ipcMain.on(IpcChannel.LogWrite, (event, input: unknown) => {
    assertSender(event.sender)
    const parsed = rendererLogSchema.safeParse(input)
    if (!parsed.success) return
    services.logger.writeRenderer({
      level: parsed.data.level,
      module: parsed.data.module,
      message: parsed.data.message,
      ...(parsed.data.details === undefined ? {} : { details: parsed.data.details }),
    })
  })

  ipcMain.handle(IpcChannel.UpdatesCheck, async (event) => {
    assertSender(event.sender)
    await services.updater.checkForUpdates()
  })

  ipcMain.handle(IpcChannel.UpdatesInstall, async (event) => {
    assertSender(event.sender)
    await services.updater.quitAndInstall()
  })
}
