import type { AppSettings, ScanMode } from '@shared/types'
import { useCallback, useMemo } from 'react'
import { createRendererLogger } from '@renderer/services/RendererLogger'
import { appStore } from '@renderer/state/AppStore'
import { useAppSelector } from '@renderer/state/useAppStore'
import { useToast } from '@renderer/ui/Toast'
import { useTranslation } from './useTranslation'

const logger = createRendererLogger('ScanCommands')

export const useScanCommands = () => {
  const settings = useAppSelector((state) => state.settings)
  const chatGpt = useAppSelector((state) => state.chatGpt)
  const aiProviderKeys = useAppSelector((state) => state.aiProviderKeys)
  const scanStatus = useAppSelector((state) => state.scan.status)
  const { showError } = useToast()
  const { t } = useTranslation()

  const ensureReady = useCallback(
    (current: AppSettings): boolean => {
      const provider =
        current.aiProviders.find((candidate) => candidate.id === current.aiProviderId) ??
        current.aiProviders[0]
      if (!provider) {
        showError(t('errors.aiProviderRequired'))
        return false
      }
      if (provider.type === 'chatgpt') {
        const state = appStore.getState().chatGpt
        if (state.status !== 'signed-in') {
          showError(t('errors.chatGptRequired'))
          return false
        }
        return true
      }
      if (!appStore.getState().aiProviderKeys[provider.id]) {
        showError(t('errors.aiProviderKeyRequired'))
        return false
      }
      return true
    },
    [showError, t],
  )

  const runSelection = useCallback(
    async (mode: ScanMode, repeat = false): Promise<void> => {
      if (appStore.getState().scan.status !== 'idle') return
      const current = appStore.getState().settings
      if (!ensureReady(current)) return
      try {
        const imageDataUrl = await window.app.requestScreenSelection(mode, repeat)
        if (!imageDataUrl) return
        appStore.beginScan(mode, imageDataUrl)
        if (mode === 'text') {
          await window.app.scanText({ text: '', imageDataUrl, settings: current })
        } else {
          await window.app.scanImage({ imageDataUrl, settings: current })
        }
      } catch (error) {
        logger.error('Screen selection scan failed.', error)
        appStore.stopScan()
      }
    },
    [ensureReady],
  )

  const scanManual = useCallback(
    async (text: string): Promise<void> => {
      const input = text.trim()
      if (!input || appStore.getState().scan.status !== 'idle') return
      const current = appStore.getState().settings
      if (!ensureReady(current)) return
      appStore.beginScan('text')
      try {
        await window.app.scanText({ text: input, settings: current })
      } catch (error) {
        logger.error('Manual text scan failed.', error)
        appStore.stopScan()
      }
    },
    [ensureReady],
  )

  const cancelScan = useCallback(async (): Promise<void> => {
    appStore.setScanCancelling()
    try {
      await window.app.cancelScan()
    } catch (error) {
      logger.error('Scan could not be cancelled.', error)
      appStore.stopScan()
    }
  }, [])

  const activeProvider =
    settings.aiProviders.find((provider) => provider.id === settings.aiProviderId) ??
    settings.aiProviders[0]

  return useMemo(
    () => ({
      cancelScan,
      isScanning: scanStatus !== 'idle',
      isCancelling: scanStatus === 'cancelling',
      providerReady:
        activeProvider?.type === 'chatgpt'
          ? chatGpt.status === 'signed-in'
          : Boolean(activeProvider && aiProviderKeys[activeProvider.id]),
      scanImage: (repeat = false) => runSelection('image', repeat),
      scanText: (repeat = false) => runSelection('text', repeat),
      scanManual,
    }),
    [
      activeProvider,
      aiProviderKeys,
      cancelScan,
      chatGpt.status,
      runSelection,
      scanManual,
      scanStatus,
    ],
  )
}
