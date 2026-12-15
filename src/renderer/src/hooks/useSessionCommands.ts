import type { SessionDocument, SessionFormat, SessionSummary } from '@shared/types'
import { useCallback } from 'react'
import { createRendererLogger } from '@renderer/services/RendererLogger'
import { appStore } from '@renderer/state/AppStore'
import { useAppSelector } from '@renderer/state/useAppStore'
import { useToast } from '@renderer/ui/Toast'
import { useTranslation } from './useTranslation'

const logger = createRendererLogger('SessionCommands')

export const toSessionSummary = (document: SessionDocument): SessionSummary => ({
  id: document.id,
  title: document.title,
  isDefaultTitle: document.isDefaultTitle,
  createdAt: document.createdAt,
  updatedAt: document.updatedAt,
  hasItem: Boolean(document.item),
  preview: document.item?.input.slice(0, 120) || document.title,
  scanMode: document.item?.scanMode ?? null,
})

export const useSessionCommands = () => {
  const sessions = useAppSelector((state) => state.sessions)
  const currentSessionId = useAppSelector((state) => state.currentSession?.id ?? null)
  const { showError, showSuccess } = useToast()
  const { t } = useTranslation()

  const openSession = useCallback(
    async (id: string): Promise<void> => {
      try {
        appStore.setCurrentSession(await window.app.getSession(id))
      } catch (error) {
        logger.error('Session could not be loaded.', error)
        showError(t('errors.generic'))
      }
    },
    [showError, t],
  )

  const createSession = useCallback(async (): Promise<void> => {
    try {
      const document = await window.app.createSession()
      appStore.addSessionSummary(toSessionSummary(document))
      appStore.setCurrentSession(document)
    } catch (error) {
      logger.error('Session workspace could not be created.', error)
      showError(t('errors.generic'))
    }
  }, [showError, t])

  const renameSession = useCallback(
    async (id: string, title: string): Promise<boolean> => {
      try {
        const document = await window.app.renameSession(id, title)
        appStore.replaceSessionSummary(toSessionSummary(document))
        appStore.replaceCurrentSession(document)
        return true
      } catch (error) {
        logger.error('Session could not be renamed.', error)
        showError(t('errors.generic'))
        return false
      }
    },
    [showError, t],
  )

  const deleteSession = useCallback(
    async (id: string): Promise<void> => {
      try {
        const updatedSessions = await window.app.deleteSession(id)
        appStore.setSessions(updatedSessions)
        if (currentSessionId !== id) return
        const next = updatedSessions[0]
        appStore.setCurrentSession(next ? await window.app.getSession(next.id) : null)
      } catch (error) {
        logger.error('Session could not be deleted.', error)
        showError(t('errors.generic'))
      }
    },
    [currentSessionId, showError, t],
  )

  const deleteAllSessions = useCallback(async (): Promise<void> => {
    try {
      const updatedSessions = await window.app.deleteAllSessions()
      appStore.setSessions(updatedSessions)
      const next = updatedSessions[0]
      appStore.setCurrentSession(next ? await window.app.getSession(next.id) : null)
    } catch (error) {
      logger.error('Sessions could not be deleted.', error)
      showError(t('errors.generic'))
    }
  }, [showError, t])

  const exportSession = useCallback(
    async (id: string | null, format: SessionFormat): Promise<void> => {
      try {
        const exported = await window.app.exportSession(id, format, t('sessions.exportDialogTitle'))
        if (exported) showSuccess(t('sessions.exported'))
      } catch (error) {
        logger.error('Sessions could not be exported.', error)
        showError(t('errors.generic'))
      }
    },
    [showError, showSuccess, t],
  )

  return {
    createSession,
    deleteAllSessions,
    deleteSession,
    exportSession,
    openSession,
    renameSession,
    sessions,
  }
}
