import { join } from 'node:path'
import { APP_ID, APP_NAME } from '@shared/appInfo'
import { IpcChannel } from '@shared/ipc'
import { app, BrowserWindow, globalShortcut, Menu } from 'electron'
import { AiProviderService } from '../ai/AiProviderService'
import { ChatGptService } from '../ai/ChatGptService'
import { OpenAiCompatibleService } from '../ai/OpenAiCompatibleService'
import { CredentialStore } from '../credentials/CredentialStore'
import { registerIpc } from '../ipc/registerIpc'
import { Logger } from '../logging/Logger'
import { ensureNodeTrustsSystemCertificates } from '../net/TlsCertificates'
import { OcrService } from '../ocr/OcrService'
import { ScreenCaptureService } from '../screen/ScreenCaptureService'
import { SessionStore } from '../sessions/SessionStore'
import { SettingsStore } from '../settings/SettingsStore'
import { TelemetryService } from '../telemetry/TelemetryService'
import { TrayManager } from '../tray/TrayManager'
import { UpdateService } from '../updates/UpdateService'
import { WindowManager } from '../window/WindowManager'
import { configureApplicationPaths } from './ApplicationPaths'

export const runApplication = (): void => {
  app.setName(APP_NAME)
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null)
  if (process.platform === 'win32') {
    app.setAppUserModelId(app.isPackaged ? APP_ID : APP_NAME)
  }

  const paths = configureApplicationPaths()
  ensureNodeTrustsSystemCertificates()

  const windowManager = new WindowManager(paths.dataRoot)
  const telemetry = new TelemetryService(paths.dataRoot)
  const hasSingleInstanceLock = app.requestSingleInstanceLock()

  let activeLogger: Logger | null = null
  let activeTray: TrayManager | null = null

  const openApplicationWindow = async (): Promise<void> => {
    const settingsStore = new SettingsStore(paths.dataRoot)
    const sessionStore = new SessionStore(paths.dataRoot)
    await Promise.all([settingsStore.initialize(), sessionStore.initialize()])
    const settings = await settingsStore.loadSettings()

    const logger = new Logger(paths.logsRoot, settings.logLevel)
    activeLogger = logger

    void telemetry
      .trackStartup({
        appName: APP_NAME,
        enabled: settings.telemetryEnabled,
        version: app.getVersion(),
        platform: process.platform,
        locale: settings.uiLanguage,
      })
      .catch((error: unknown) => {
        logger.warn('TelemetryService', 'Startup telemetry could not be sent.', error)
      })

    const send = <T>(channel: IpcChannel, payload: T): void => {
      windowManager.getMainWindow()?.webContents.send(channel, payload)
    }

    const credentials = new CredentialStore(join(paths.dataRoot, 'credentials.json'))
    const chatGpt = new ChatGptService(
      credentials,
      {
        onState: (state) => send(IpcChannel.ChatGptState, state),
      },
      logger,
    )
    await chatGpt.initialize()
    const openAiCompatible = new OpenAiCompatibleService(logger)
    const aiProvider = new AiProviderService(chatGpt, openAiCompatible, credentials, logger)
    const ocr = new OcrService()
    const updater = new UpdateService(logger)

    await windowManager.createWindow(
      logger,
      (window) => {
        window.setAlwaysOnTop(settings.alwaysOnTop)
        window.setContentProtection(settings.contentProtection)
        window.setOpacity(settings.windowOpacity)
        window.setSkipTaskbar(process.platform === 'linux' ? false : !settings.showTaskbar)
        activeTray?.dispose()
        const tray = new TrayManager(window, settings, logger)
        activeTray = tray
        const screenCapture = new ScreenCaptureService(window, settingsStore, logger)
        window.on('close', (event) => {
          if (!tray.shouldMinimizeOnClose()) return
          event.preventDefault()
          window.hide()
        })
        registerIpc(window, {
          settingsStore,
          sessionStore,
          credentials,
          chatGpt,
          openAiCompatible,
          aiProvider,
          screenCapture,
          ocr,
          tray,
          updater,
          logger,
          windowManager,
        })
        registerShortcuts(window, logger)
      },
      settings.showTrayIcon && settings.startMinimized,
    )

    logger.info('Application', 'AI Helper desktop started.', {
      version: app.getVersion(),
      platform: process.platform,
    })

    if (settings.autoUpdate && app.isPackaged) {
      void updater.checkForUpdates().catch((error: unknown) => {
        logger.warn('Application', 'Startup update check failed.', error)
      })
    }
  }

  const registerShortcuts = (window: BrowserWindow, logger: Logger): void => {
    globalShortcut.unregister('CommandOrControl+Shift+I')
    const register = (accelerator: string, action: string): void => {
      if (globalShortcut.isRegistered(accelerator)) return
      const registered = globalShortcut.register(accelerator, () => {
        if (!window.isDestroyed()) window.webContents.send(IpcChannel.Shortcut, action)
      })
      if (!registered) {
        logger.warn('Application', `Global shortcut could not be registered: ${accelerator}`)
      }
    }
    register('CommandOrControl+Shift+T', 'scan-text')
    register('CommandOrControl+Shift+Y', 'scan-image')
    register('CommandOrControl+Shift+1', 'repeat-text')
    register('CommandOrControl+Shift+2', 'repeat-image')
  }

  const reopenApplicationWindow = (): void => {
    void openApplicationWindow().catch((error: unknown) => {
      activeLogger?.error('Application', 'Application window could not be reopened.', error)
    })
  }

  process.on('uncaughtException', (error) =>
    activeLogger?.error('Application', 'Uncaught exception.', error),
  )
  process.on('unhandledRejection', (error) =>
    activeLogger?.error('Application', 'Unhandled rejection.', error),
  )

  if (!hasSingleInstanceLock) {
    app.quit()
    return
  }

  app.on('second-instance', () => {
    const window = windowManager.getMainWindow()
    if (!window) return
    window.show()
    if (window.isMinimized()) window.restore()
    window.focus()
  })

  void app
    .whenReady()
    .then(async () => {
      await openApplicationWindow()
      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) reopenApplicationWindow()
      })
    })
    .catch((error: unknown) => {
      activeLogger?.error('Application', 'Application initialization failed.', error)
      app.quit()
    })

  app.on('before-quit', () => {
    globalShortcut.unregisterAll()
    activeTray?.prepareToQuit()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
