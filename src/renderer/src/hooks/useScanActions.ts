/**
 * Provides scan text and scan image commands with streaming output management and provider
 * readiness enforcement.
 */

import { createLogger } from '@renderer/services/LoggerService'
import { useAppDispatch, useAppSelector } from '@renderer/store'
import {
  completeScan,
  setPage,
  setPendingImage,
  setSettingsSection,
  startScan,
} from '@renderer/store/appSlice'
import { App as AntdApp } from 'antd'
import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

const logger = createLogger('ScanActions')

export const useScanActions = () => {
  const dispatch = useAppDispatch()
  const settings = useAppSelector((state) => state.app.settings)
  const scanState = useAppSelector((state) => state.app.scanState)
  const chatGpt = useAppSelector((state) => state.app.chatGpt)
  const aiProviderKeys = useAppSelector((state) => state.app.aiProviderKeys)
  const { message } = AntdApp.useApp()
  const { t } = useTranslation()

  const activeProvider = useMemo(
    () =>
      settings.aiProviders.find((provider) => provider.id === settings.aiProviderId) ??
      settings.aiProviders[0],
    [settings.aiProviders, settings.aiProviderId],
  )

  const ensureProviderReady = useCallback((): boolean => {
    if (!activeProvider) {
      void message.warning(t('errors.aiProviderKeyRequired'))
      dispatch(setPage('settings'))
      dispatch(setSettingsSection('provider'))
      return false
    }
    if (activeProvider.type === 'chatgpt') {
      if (chatGpt.status !== 'signed-in') {
        void message.warning(t('errors.chatGptRequired'))
        dispatch(setPage('settings'))
        dispatch(setSettingsSection('provider'))
        return false
      }
      return true
    }
    if (!aiProviderKeys[activeProvider.id]) {
      void message.warning(t('errors.aiProviderKeyRequired'))
      dispatch(setPage('settings'))
      dispatch(setSettingsSection('provider'))
      return false
    }
    if (!activeProvider.textModel && !activeProvider.imageModel) {
      void message.warning(t('errors.aiProviderModelRequired'))
      dispatch(setPage('settings'))
      dispatch(setSettingsSection('provider'))
      return false
    }
    return true
  }, [activeProvider, aiProviderKeys, chatGpt.status, dispatch, message, t])

  const scanWithOverlay = useCallback(
    async (mode: 'text' | 'image', repeat = false) => {
      if (scanState !== 'idle') return
      if (!ensureProviderReady()) return
      dispatch(startScan({ mode }))
      dispatch(setPendingImage(null))
      try {
        const dataUrl = await window.app.requestScreenSelection(mode, repeat)
        if (!dataUrl) {
          dispatch(completeScan())
          return
        }
        dispatch(setPendingImage(dataUrl))
        if (mode === 'text') {
          await window.app.scanText({
            text: '',
            imageDataUrl: dataUrl,
            settings,
          })
        } else {
          await window.app.scanImage({ imageDataUrl: dataUrl, settings })
        }
      } catch (error) {
        logger.error(`${mode} scan failed.`, error)
        void message.error(t('errors.generic'))
      } finally {
        dispatch(completeScan())
      }
    },
    [scanState, ensureProviderReady, settings, dispatch, message, t],
  )

  const scanText = useCallback(
    async (text: string): Promise<void> => {
      if (scanState !== 'idle') return
      if (!ensureProviderReady()) return
      dispatch(startScan({ mode: 'text' }))
      try {
        await window.app.scanText({ text, settings })
      } catch (error) {
        logger.error('Text scan failed.', error)
        void message.error(t('errors.generic'))
      } finally {
        dispatch(completeScan())
      }
    },
    [scanState, ensureProviderReady, settings, dispatch, message, t],
  )

  const scanImage = useCallback(
    async (imageDataUrl: string, text?: string): Promise<void> => {
      if (scanState !== 'idle') return
      if (!ensureProviderReady()) return
      dispatch(startScan({ mode: 'image' }))
      try {
        await window.app.scanImage({ imageDataUrl, text, settings })
      } catch (error) {
        logger.error('Image scan failed.', error)
        void message.error(t('errors.generic'))
      } finally {
        dispatch(completeScan())
      }
    },
    [scanState, ensureProviderReady, settings, dispatch, message, t],
  )

  const cancelCurrentScan = useCallback(async (): Promise<void> => {
    if (scanState !== 'scanning') return
    try {
      await window.app.cancelScan()
    } catch {
      /* ignore */
    }
  }, [scanState])

  return {
    scanText,
    scanImage,
    scanWithOverlay,
    cancelCurrentScan,
    isScanning: scanState === 'scanning',
  }
}
