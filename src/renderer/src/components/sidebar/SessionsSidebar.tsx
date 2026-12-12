/**
 * Manages AI scan sessions in the collapsible workspace sidebar.
 */

import { useTheme } from '@renderer/context/ThemeProvider'
import { useAppDispatch, useAppSelector } from '@renderer/store'
import { setCurrentSession, setSessions } from '@renderer/store/appSlice'
import { formatDate } from '@renderer/utils/formatters'
import type { SessionSummary } from '@shared/types'
import { Button, Dropdown, Input, type MenuProps, Modal, Tooltip } from 'antd'
import {
  Download,
  Ellipsis,
  FileDown,
  FileText,
  Image as ImageIcon,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import styles from './SessionsSidebar.module.scss'

/** Collapsible sidebar component for browsing, renaming, exporting, and deleting sessions. */
const SessionsSidebar = (): React.JSX.Element => {
  const sessions = useAppSelector((state) => state.app.sessions)
  const currentSession = useAppSelector((state) => state.app.currentSession)
  const scanState = useAppSelector((state) => state.app.scanState)
  const timeFormat = useAppSelector((state) => state.app.settings.timeFormat)
  const dispatch = useAppDispatch()
  const { t } = useTranslation()
  const { theme } = useTheme()
  const light = theme === 'light'
  const scanning = scanState === 'scanning'
  const [renameTarget, setRenameTarget] = useState<SessionSummary | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [deletingAll, setDeletingAll] = useState(false)

  /** Returns the display title for a session, falling back to the default new-session label. */
  const displayTitle = (session: SessionSummary): string =>
    session.isDefaultTitle ? t('sessions.newSession') : session.title

  /** Opens the rename modal pre-filled with the session's current display title. */
  const beginRename = (session: SessionSummary): void => {
    setRenameTarget(session)
    setRenameValue(displayTitle(session))
  }

  /** Loads the full session document and sets it as the current session. */
  const openSession = async (id: string): Promise<void> => {
    try {
      const doc = await window.app.getSession(id)
      dispatch(setCurrentSession(doc))
    } catch {
      /* ignore */
    }
  }

  /** Deletes a single session and opens the first remaining session. */
  const deleteSession = async (id: string): Promise<void> => {
    const updatedSessions = await window.app.deleteSession(id)
    dispatch(setSessions(updatedSessions))
    if (updatedSessions[0]) await openSession(updatedSessions[0].id)
  }

  /** Deletes all sessions and creates a fresh empty one. */
  const deleteAllSessions = async (): Promise<void> => {
    if (deletingAll) return
    setDeletingAll(true)
    try {
      const updatedSessions = await window.app.deleteAllSessions()
      dispatch(setSessions(updatedSessions))
      if (updatedSessions[0]) {
        const doc = await window.app.getSession(updatedSessions[0].id)
        dispatch(setCurrentSession(doc))
      }
    } catch {
      /* ignore */
    }
    setDeletingAll(false)
  }

  /** Persists the new title and refreshes the session list from the main process. */
  const commitRename = async (): Promise<void> => {
    if (!renameTarget || !renameValue.trim()) return
    setRenaming(true)
    try {
      const doc = await window.app.renameSession(renameTarget.id, renameValue.trim())
      const updatedSessions = await window.app.listSessions()
      dispatch(setSessions(updatedSessions))
      if (currentSession?.id === doc.id) {
        dispatch(setCurrentSession(doc))
      }
    } catch {
      /* ignore */
    }
    setRenaming(false)
    setRenameTarget(null)
  }

  /** Triggers a native save dialog to export one or all sessions in the requested format. */
  const exportSession = async (id: string | null, format: 'txt' | 'json'): Promise<void> => {
    try {
      await window.app.exportSession(id, format)
    } catch {
      /* ignore */
    }
  }

  /** Determines whether a session may be deleted (at least one non-empty session must remain). */
  const canDelete = (item: SessionSummary): boolean => {
    if (sessions.length <= 1 && !item.hasItem) return false
    return true
  }

  const isSingleEmptySession = sessions.length === 1 && !sessions[0]?.hasItem
  const isDeleteAllDisabled =
    scanning || deletingAll || sessions.length === 0 || isSingleEmptySession
  const isExportAllDisabled = scanning || sessions.length === 0 || isSingleEmptySession

  /** Builds the right-click context menu for a single session row. */
  const sessionMenu = (session: SessionSummary): MenuProps => ({
    items: [
      { key: 'rename', icon: <Pencil size={14} />, label: t('common.rename') },
      { type: 'divider' },
      {
        key: 'export-txt',
        icon: <FileDown size={14} />,
        label: t('sessions.exportTxt'),
        disabled: !session.hasItem,
      },
      {
        key: 'export-json',
        icon: <FileDown size={14} />,
        label: t('sessions.exportJson'),
        disabled: !session.hasItem,
      },
      {
        key: 'export-all-txt',
        icon: <Download size={14} />,
        label: t('sessions.exportTxtAll'),
        disabled: isSingleEmptySession,
      },
      {
        key: 'export-all-json',
        icon: <Download size={14} />,
        label: t('sessions.exportJsonAll'),
        disabled: isSingleEmptySession,
      },
      { type: 'divider' },
      {
        key: 'delete',
        danger: true,
        icon: <Trash2 size={14} />,
        label: t('common.delete'),
        disabled: !canDelete(session),
      },
    ],
    onClick: ({ key, domEvent }) => {
      domEvent.stopPropagation()
      if (key === 'rename') beginRename(session)
      if (key === 'export-txt') void exportSession(session.id, 'txt')
      if (key === 'export-json') void exportSession(session.id, 'json')
      if (key === 'export-all-txt') void exportSession(null, 'txt')
      if (key === 'export-all-json') void exportSession(null, 'json')
      if (key === 'delete') void deleteSession(session.id)
    },
  })

  /** Creates a new empty session and immediately switches to it. */
  const createNewSession = async (): Promise<void> => {
    try {
      const doc = await window.app.createSession()
      const list = await window.app.listSessions()
      dispatch(setSessions(list))
      dispatch(setCurrentSession(doc))
    } catch {
      /* ignore */
    }
  }

  return (
    <>
      <aside className={styles.container}>
        <header className={styles.header}>
          <Tooltip title={t('sessions.newSession')} placement="right">
            <Button
              className={styles.railButton ?? ''}
              type="text"
              icon={<Plus size={17} />}
              disabled={scanning}
              aria-label={t('sessions.newSession')}
              onClick={() => void createNewSession()}
            />
          </Tooltip>
          <Dropdown
            disabled={isExportAllDisabled && isDeleteAllDisabled}
            placement="bottomLeft"
            trigger={['click']}
            menu={{
              items: [
                {
                  key: 'export-all-txt',
                  icon: <Download size={14} />,
                  label: t('sessions.exportTxtAll'),
                  disabled: isExportAllDisabled,
                },
                {
                  key: 'export-all-json',
                  icon: <Download size={14} />,
                  label: t('sessions.exportJsonAll'),
                  disabled: isExportAllDisabled,
                },
                { type: 'divider' },
                {
                  key: 'delete-all',
                  danger: true,
                  icon: <Trash2 size={14} />,
                  label: t('sessions.deleteAll'),
                  disabled: isDeleteAllDisabled,
                },
              ],
              onClick: ({ key }) => {
                if (key === 'export-all-txt') void exportSession(null, 'txt')
                if (key === 'export-all-json') void exportSession(null, 'json')
                if (key === 'delete-all') void deleteAllSessions()
              },
            }}
          >
            <Button
              className={styles.railButton ?? ''}
              type="text"
              icon={<Ellipsis size={18} />}
              title={t('nav.sessions')}
              aria-label={t('nav.sessions')}
              disabled={isExportAllDisabled && isDeleteAllDisabled}
            />
          </Dropdown>
          <Tooltip title={t('sessions.deleteAll')} placement="right">
            <Button
              className={`${styles.railButton ?? ''} ${styles.railDanger ?? ''}`}
              type="text"
              danger
              icon={<Trash2 size={16} />}
              disabled={isDeleteAllDisabled}
              aria-label={t('sessions.deleteAll')}
              onClick={() => void deleteAllSessions()}
            />
          </Tooltip>
        </header>
        <div className={styles.scrollArea}>
          {sessions.length === 0 ? (
            <div className={styles.emptyWrap}>
              <Tooltip title={t('sessions.emptyTitle')} placement="right">
                <span className={styles.emptyIcon}>
                  <FileText size={16} />
                </span>
              </Tooltip>
            </div>
          ) : (
            <div className={styles.list}>
              {sessions.map((item) => {
                const isActive = currentSession?.id === item.id
                const tooltip = `${displayTitle(item)} · ${formatDate(item.createdAt, timeFormat)}`
                return (
                  <Dropdown
                    key={item.id}
                    menu={sessionMenu(item)}
                    trigger={['contextMenu']}
                    disabled={scanning}
                  >
                    <div className={styles.itemWrap}>
                      <Tooltip title={tooltip} placement="right" mouseEnterDelay={0.35}>
                        <button
                          type="button"
                          className={`${styles.item} ${isActive ? styles.active : ''} ${item.hasItem ? '' : styles.itemEmpty}`}
                          disabled={scanning}
                          aria-label={tooltip}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={() => void openSession(item.id)}
                        >
                          {item.scanMode === 'image' ? (
                            <ImageIcon size={17} />
                          ) : (
                            <FileText size={17} />
                          )}
                        </button>
                      </Tooltip>
                    </div>
                  </Dropdown>
                )
              })}
            </div>
          )}
        </div>
      </aside>
      <Modal
        title={t('sessions.renameSession')}
        open={renameTarget !== null}
        okText={t('common.rename')}
        cancelText={t('common.cancel')}
        confirmLoading={renaming}
        okButtonProps={{
          disabled: !renameValue.trim(),
          ...(light ? { ghost: true as const } : {}),
        }}
        onOk={() => void commitRename()}
        onCancel={() => setRenameTarget(null)}
        destroyOnHidden
      >
        <Input
          className={styles.renameInput}
          value={renameValue}
          maxLength={200}
          autoFocus
          placeholder={t('sessions.renameSession')}
          onChange={(e) => setRenameValue(e.target.value)}
          onPressEnter={() => void commitRename()}
        />
      </Modal>
    </>
  )
}

export default SessionsSidebar
