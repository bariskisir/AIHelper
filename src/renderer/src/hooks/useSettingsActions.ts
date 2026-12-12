/**
 * Exposes renderer commands for persisted settings and provider credentials.
 */

import i18n from '@renderer/i18n'
import { createLogger } from '@renderer/services/LoggerService'
import SettingsPersistenceQueue from '@renderer/services/SettingsPersistenceQueue'
import { useAppDispatch } from '@renderer/store'
import {
  removeAiProviderState,
  setOpenAiProviderState,
  setSettings,
} from '@renderer/store/appSlice'
import type { AppSettingsPatch, OpenAiProviderState } from '@shared/types'
import { App as AntdApp } from 'antd'
import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

const logger = createLogger('SettingsActions')
const settingsPersistenceQueue = new SettingsPersistenceQueue()

/** Returns stable settings and provider credential commands backed by the preload API. */
export const useSettingsActions = () => {
  const dispatch = useAppDispatch()
  const { message } = AntdApp.useApp()
  const { t } = useTranslation()

  /** Serializes a partial settings update so rapid controls cannot overwrite each other. */
  const saveSettings = useCallback(
    async (patch: AppSettingsPatch): Promise<void> => {
      try {
        const saved = await settingsPersistenceQueue.enqueue(patch, window.app.saveSettings)
        dispatch(setSettings(saved))
        document.documentElement.lang = saved.uiLanguage
        await i18n.changeLanguage(saved.uiLanguage)
      } catch (error) {
        logger.error('Settings could not be saved.', error)
        void message.error(t('errors.generic'))
      }
    },
    [dispatch, message, t],
  )

  /** Validates and saves an OpenAI-compatible provider API key. */
  const saveAiProviderApiKey = useCallback(
    async (providerId: string, apiKey: string): Promise<OpenAiProviderState | null> => {
      try {
        const state = await window.app.saveAiProviderApiKey(providerId, apiKey)
        dispatch(setOpenAiProviderState(state))
        void message.success(t('notices.apiKeySaved'))
        return state
      } catch (error) {
        logger.error('AI provider API key validation failed.', error)
        void message.error(t('errors.generic'))
        return null
      }
    },
    [dispatch, message, t],
  )

  /** Removes one OpenAI-compatible provider API key. */
  const deleteAiProviderApiKey = useCallback(
    async (providerId: string): Promise<boolean> => {
      try {
        await window.app.deleteAiProviderApiKey(providerId)
        dispatch(removeAiProviderState(providerId))
        void message.success(t('notices.apiKeyRemoved'))
        return true
      } catch (error) {
        logger.error('AI provider API key could not be removed.', error)
        void message.error(t('errors.generic'))
        return false
      }
    },
    [dispatch, message, t],
  )

  /** Refreshes models and balance for an OpenAI-compatible provider. */
  const refreshAiProvider = useCallback(
    async (providerId: string): Promise<OpenAiProviderState | null> => {
      try {
        const state = await window.app.refreshAiProvider(providerId)
        dispatch(setOpenAiProviderState(state))
        return state
      } catch (error) {
        logger.error('AI provider refresh failed.', error)
        void message.error(t('errors.generic'))
        return null
      }
    },
    [dispatch, message, t],
  )

  /** Deletes a non-system AI provider from settings and secure storage. */
  const deleteAiProvider = useCallback(
    async (providerId: string): Promise<boolean> => {
      try {
        const updatedSettings = await window.app.deleteAiProvider(providerId)
        dispatch(setSettings(updatedSettings))
        dispatch(removeAiProviderState(providerId))
        void message.success(t('settings.aiProviderDeleted'))
        return true
      } catch (error) {
        logger.error('AI provider could not be removed.', error)
        void message.error(t('errors.generic'))
        return false
      }
    },
    [dispatch, message, t],
  )

  return useMemo(
    () => ({
      deleteAiProvider,
      deleteAiProviderApiKey,
      refreshAiProvider,
      saveAiProviderApiKey,
      saveSettings,
    }),
    [
      deleteAiProvider,
      deleteAiProviderApiKey,
      refreshAiProvider,
      saveAiProviderApiKey,
      saveSettings,
    ],
  )
}
