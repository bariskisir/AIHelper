import { type AiHelperApi, IpcChannel } from '@shared/ipc'
import type {
  AiResultEvent,
  AppErrorEvent,
  ChatGptState,
  SessionUpdatedEvent,
  ShortcutAction,
  UpdateStateEvent,
} from '@shared/types'
import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron'

const subscribe = <T>(channel: IpcChannel, listener: (payload: T) => void): (() => void) => {
  const handler = (_event: IpcRendererEvent, payload: T): void => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: AiHelperApi = {
  bootstrap: () => ipcRenderer.invoke(IpcChannel.AppBootstrap),
  saveSettings: (patch) => ipcRenderer.invoke(IpcChannel.SettingsSave, patch),
  saveApiKey: (providerId, apiKey) =>
    ipcRenderer.invoke(IpcChannel.AiProviderKeySave, providerId, apiKey),
  getApiKey: (providerId) => ipcRenderer.invoke(IpcChannel.AiProviderKeyGet, providerId),
  deleteApiKey: (providerId) => ipcRenderer.invoke(IpcChannel.AiProviderKeyDelete, providerId),
  refreshAiProvider: (providerId) => ipcRenderer.invoke(IpcChannel.AiProviderRefresh, providerId),
  deleteAiProvider: (providerId) => ipcRenderer.invoke(IpcChannel.AiProviderDelete, providerId),
  signInChatGpt: () => ipcRenderer.invoke(IpcChannel.ChatGptSignIn),
  signOutChatGpt: () => ipcRenderer.invoke(IpcChannel.ChatGptSignOut),
  refreshChatGpt: () => ipcRenderer.invoke(IpcChannel.ChatGptRefresh),
  requestScreenSelection: (mode, repeat = false) =>
    ipcRenderer.invoke(IpcChannel.ScreenSelect, mode, repeat),
  captureScreen: (box) => ipcRenderer.invoke(IpcChannel.ScreenCapture, box),
  sendSelection: (result) => ipcRenderer.send(IpcChannel.ScreenSelection, result),
  scanText: (request) => ipcRenderer.invoke(IpcChannel.AiScanText, request),
  scanImage: (request) => ipcRenderer.invoke(IpcChannel.AiScanImage, request),
  cancelScan: () => ipcRenderer.invoke(IpcChannel.AiCancel),
  listSessions: () => ipcRenderer.invoke(IpcChannel.SessionList),
  createSession: () => ipcRenderer.invoke(IpcChannel.SessionCreate),
  renameSession: (id, title) => ipcRenderer.invoke(IpcChannel.SessionRename, { id, title }),
  getSession: (id) => ipcRenderer.invoke(IpcChannel.SessionGet, id),
  deleteSession: (id) => ipcRenderer.invoke(IpcChannel.SessionDelete, id),
  deleteAllSessions: () => ipcRenderer.invoke(IpcChannel.SessionDeleteAll),
  exportSession: (id, format, dialogTitle) =>
    ipcRenderer.invoke(IpcChannel.SessionExport, id, format, dialogTitle),
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke(IpcChannel.WindowAlwaysOnTop, enabled),
  setWindowOpacity: (opacity) => ipcRenderer.invoke(IpcChannel.WindowSetOpacity, opacity),
  getWindowOpacity: () => ipcRenderer.invoke(IpcChannel.WindowGetOpacity),
  minimizeWindow: () => ipcRenderer.invoke(IpcChannel.WindowMinimize),
  toggleMaximizeWindow: () => ipcRenderer.invoke(IpcChannel.WindowToggleMaximize),
  closeWindow: () => ipcRenderer.invoke(IpcChannel.WindowClose),
  isWindowMaximized: () => ipcRenderer.invoke(IpcChannel.WindowIsMaximized),
  setSidebarState: (state) => ipcRenderer.invoke(IpcChannel.WindowSidebarStateSet, state),
  setTheme: (theme) => ipcRenderer.invoke(IpcChannel.ThemeSet, theme),
  openExternal: (url) => ipcRenderer.invoke(IpcChannel.ShellOpenExternal, url),
  openLogsDirectory: () => ipcRenderer.invoke(IpcChannel.LogsOpenDirectory),
  writeLog: (entry) => ipcRenderer.send(IpcChannel.LogWrite, entry),
  checkForUpdates: () => ipcRenderer.invoke(IpcChannel.UpdatesCheck),
  installUpdate: () => ipcRenderer.invoke(IpcChannel.UpdatesInstall),
  onAiResult: (listener) => subscribe<AiResultEvent>(IpcChannel.AiResult, listener),
  onSessionUpdated: (listener) =>
    subscribe<SessionUpdatedEvent>(IpcChannel.SessionUpdated, listener),
  onChatGptState: (listener) => subscribe<ChatGptState>(IpcChannel.ChatGptState, listener),
  onError: (listener) => subscribe<AppErrorEvent>(IpcChannel.AppError, listener),
  onUpdateState: (listener) => subscribe<UpdateStateEvent>(IpcChannel.UpdateState, listener),
  onWindowMaximizedChange: (listener) =>
    subscribe<boolean>(IpcChannel.WindowMaximizedChanged, listener),
  onSettingsOpenRequested: (listener) =>
    subscribe<void>(IpcChannel.SettingsOpenRequested, listener),
  onShortcut: (listener) => subscribe<ShortcutAction>(IpcChannel.Shortcut, listener),
}

contextBridge.exposeInMainWorld('app', api)
