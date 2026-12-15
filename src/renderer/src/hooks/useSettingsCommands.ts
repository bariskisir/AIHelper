import type { AppSettingsPatch } from '@shared/types'
import { useCallback, useMemo } from 'react'
import { createRendererLogger } from '@renderer/services/RendererLogger'
import { appStore } from '@renderer/state/AppStore'
import { SettingsPersistenceQueue } from '@renderer/state/SettingsPersistenceQueue'
import { useToast } from '@renderer/ui/Toast'
import { useTranslation } from './useTranslation'

const logger = createRendererLogger('SettingsCommands')
const persistenceQueue = new SettingsPersistenceQueue()

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export const useSettingsCommands = () => {
  const { showError, showSuccess } = useToast()
  const { t } = useTranslation()

  const saveSettings = useCallback(
    async (patch: AppSettingsPatch): Promise<void> => {
      try {
        const saved = await persistenceQueue.enqueue(patch, window.app.saveSettings)
        appStore.setSettings(saved)
        document.documentElement.lang = saved.uiLanguage
      } catch (error) {
        logger.error('Settings could not be saved.', error)
        showError(t('errors.generic'))
      }
    },
    [showError, t],
  )

  const saveApiKey = useCallback(
    async (providerId: string, apiKey: string) => {
      try {
        const state = await window.app.saveApiKey(providerId, apiKey)
        appStore.setAiProviderKey(providerId, 'stored')
        appStore.setOpenAiProviderState(state)
        showSuccess(t('notices.apiKeySaved'))
        return state
      } catch (error) {
        logger.error('AI provider API key validation failed.', error)
        showError(t('errors.providerDetails', { details: errorText(error) }))
        return null
      }
    },
    [showError, showSuccess, t],
  )

  const deleteApiKey = useCallback(
    async (providerId: string) => {
      try {
        const source = await window.app.deleteApiKey(providerId)
        appStore.setAiProviderKey(providerId, source)
        appStore.clearOpenAiProviderState(providerId)
        showSuccess(t('notices.apiKeyRemoved'))
        return source
      } catch (error) {
        logger.error('AI provider API key could not be removed.', error)
        showError(t('errors.generic'))
        return null
      }
    },
    [showError, showSuccess, t],
  )

  const refreshAiProvider = useCallback(
    async (providerId: string) => {
      try {
        const state = await window.app.refreshAiProvider(providerId)
        appStore.setOpenAiProviderState(state)
        if (!state.hasApiKey) appStore.setAiProviderKey(providerId, null)
        return state
      } catch (error) {
        logger.error('AI provider models could not be refreshed.', error)
        showError(t('errors.providerDetails', { details: errorText(error) }))
        return null
      }
    },
    [showError, t],
  )

  const deleteAiProvider = useCallback(
    async (providerId: string): Promise<boolean> => {
      try {
        const settings = await window.app.deleteAiProvider(providerId)
        appStore.setSettings(settings)
        appStore.setAiProviderKey(providerId, null)
        appStore.clearOpenAiProviderState(providerId)
        showSuccess(t('notices.aiProviderDeleted'))
        return true
      } catch (error) {
        logger.error('AI provider could not be deleted.', error)
        showError(t('errors.generic'))
        return false
      }
    },
    [showError, showSuccess, t],
  )

  const signInChatGpt = useCallback(async (): Promise<void> => {
    try {
      await window.app.signInChatGpt()
    } catch (error) {
      logger.error('ChatGPT sign-in failed.', error)
      showError(t('errors.providerDetails', { details: errorText(error) }))
    }
  }, [showError, t])

  const signOutChatGpt = useCallback(async (): Promise<void> => {
    try {
      const state = await window.app.signOutChatGpt()
      appStore.setChatGptState(state)
    } catch (error) {
      logger.error('ChatGPT sign-out failed.', error)
      showError(t('errors.generic'))
    }
  }, [showError, t])

  const refreshChatGpt = useCallback(async () => {
    try {
      const state = await window.app.refreshChatGpt()
      appStore.setChatGptState(state)
      return state
    } catch (error) {
      logger.error('ChatGPT account could not be refreshed.', error)
      showError(t('errors.providerDetails', { details: errorText(error) }))
      return null
    }
  }, [showError, t])

  return useMemo(
    () => ({
      deleteAiProvider,
      deleteApiKey,
      refreshAiProvider,
      refreshChatGpt,
      saveApiKey,
      saveSettings,
      signInChatGpt,
      signOutChatGpt,
    }),
    [
      deleteAiProvider,
      deleteApiKey,
      refreshAiProvider,
      refreshChatGpt,
      saveApiKey,
      saveSettings,
      signInChatGpt,
      signOutChatGpt,
    ],
  )
}
