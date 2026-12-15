import type { SessionSummary } from '@shared/types'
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
import { useSessionCommands } from '@renderer/hooks/useSessionCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { FloatingMenu, type MenuItem } from '@renderer/ui/DropdownMenu'
import { Tooltip } from '@renderer/ui/Feedback'
import { TextField } from '@renderer/ui/Fields'
import { ConfirmModal, Modal } from '@renderer/ui/Modal'
import { formatDate } from '@renderer/utils/formatters'
import styles from './SessionsSidebar.module.css'

export const SessionsSidebar = (): React.JSX.Element => {
  const sessions = useAppSelector((state) => state.sessions)
  const currentSession = useAppSelector((state) => state.currentSession)
  const scanStatus = useAppSelector((state) => state.scan.status)
  const timeFormat = useAppSelector((state) => state.settings.timeFormat)
  const actions = useSessionCommands()
  const { t } = useTranslation()

  const scanning = scanStatus !== 'idle'
  const [renameTarget, setRenameTarget] = useState<SessionSummary | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false)
  const [deletingAll, setDeletingAll] = useState(false)
  const [menu, setMenu] = useState<{
    anchor: { x: number; y: number }
    items: MenuItem[]
  } | null>(null)

  const displayTitle = (item: SessionSummary): string =>
    item.isDefaultTitle ? t('sessions.newSession') : item.title

  const beginRename = (item: SessionSummary): void => {
    setRenameTarget(item)
    setRenameValue(displayTitle(item))
  }

  const commitRename = async (): Promise<void> => {
    if (!renameTarget || !renameValue.trim()) return
    setRenaming(true)
    const renamed = await actions.renameSession(renameTarget.id, renameValue.trim())
    setRenaming(false)
    if (renamed) setRenameTarget(null)
  }

  const handleDeleteAll = async (): Promise<void> => {
    if (deletingAll) return
    setDeletingAll(true)
    try {
      await actions.deleteAllSessions()
      setConfirmDeleteAll(false)
    } finally {
      setDeletingAll(false)
    }
  }

  const canDelete = (item: SessionSummary): boolean => !(sessions.length === 1 && !item.hasItem)

  const isSingleEmptySession = sessions.length === 1 && !sessions[0]?.hasItem
  const isDeleteAllDisabled =
    scanning || deletingAll || sessions.length === 0 || isSingleEmptySession
  const isExportAllDisabled = scanning || sessions.length === 0 || isSingleEmptySession

  const openSessionMenu = (event: React.MouseEvent, item: SessionSummary): void => {
    if (scanning) return
    event.preventDefault()
    setMenu({
      anchor: { x: event.clientX, y: event.clientY },
      items: [
        {
          key: 'rename',
          icon: <Pencil size={14} />,
          label: t('common.rename'),
          onSelect: () => beginRename(item),
        },
        {
          key: 'export-txt',
          icon: <FileDown size={14} />,
          label: t('sessions.exportTxt'),
          disabled: !item.hasItem,
          dividerBefore: true,
          onSelect: () => void actions.exportSession(item.id, 'txt'),
        },
        {
          key: 'export-json',
          icon: <FileDown size={14} />,
          label: t('sessions.exportJson'),
          disabled: !item.hasItem,
          onSelect: () => void actions.exportSession(item.id, 'json'),
        },
        {
          key: 'delete',
          icon: <Trash2 size={14} />,
          label: t('common.delete'),
          danger: true,
          dividerBefore: true,
          disabled: !canDelete(item),
          onSelect: () => void actions.deleteSession(item.id),
        },
      ],
    })
  }

  const openAllMenu = (event: React.MouseEvent<HTMLButtonElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect()
    setMenu({
      anchor: { x: rect.left, y: rect.bottom + 4 },
      items: [
        {
          key: 'export-all-txt',
          icon: <Download size={14} />,
          label: t('sessions.exportTxtAll'),
          disabled: isExportAllDisabled,
          onSelect: () => void actions.exportSession(null, 'txt'),
        },
        {
          key: 'export-all-json',
          icon: <Download size={14} />,
          label: t('sessions.exportJsonAll'),
          disabled: isExportAllDisabled,
          onSelect: () => void actions.exportSession(null, 'json'),
        },
        {
          key: 'delete-all',
          icon: <Trash2 size={14} />,
          label: t('sessions.deleteAll'),
          danger: true,
          dividerBefore: true,
          disabled: isDeleteAllDisabled,
          onSelect: () => setConfirmDeleteAll(true),
        },
      ],
    })
  }

  return (
    <>
      <aside className={styles.sidebar}>
        <header className={styles.header}>
          <Tooltip placement="right" title={t('sessions.newSession')}>
            <Button
              variant="ghost"
              className={styles.railButton}
              disabled={scanning}
              aria-label={t('sessions.newSession')}
              icon={<Plus size={17} />}
              onClick={() => void actions.createSession()}
            />
          </Tooltip>
          <Tooltip placement="right" title={t('sessions.exportAll')}>
            <Button
              variant="ghost"
              className={styles.railButton}
              disabled={isExportAllDisabled && isDeleteAllDisabled}
              aria-label={t('sessions.exportAll')}
              icon={<Ellipsis size={18} />}
              onClick={openAllMenu}
            />
          </Tooltip>
          <Tooltip placement="right" title={t('sessions.deleteAll')}>
            <Button
              variant="ghost"
              className={`${styles.railButton} ${styles.railDanger}`}
              disabled={isDeleteAllDisabled}
              aria-label={t('sessions.deleteAll')}
              icon={<Trash2 size={16} />}
              onClick={() => setConfirmDeleteAll(true)}
            />
          </Tooltip>
        </header>

        <div className={styles.scrollArea}>
          {sessions.length === 0 ? (
            <div className={styles.emptyWrap}>
              <Tooltip placement="right" title={t('sessions.emptyTitle')}>
                <span className={styles.emptyIcon}>
                  <FileText size={16} />
                </span>
              </Tooltip>
            </div>
          ) : (
            <div className={styles.list}>
              {sessions.map((item) => {
                const active = currentSession?.id === item.id
                const label = `${displayTitle(item)} · ${formatDate(item.createdAt, timeFormat)}`
                return (
                  <Tooltip key={item.id} placement="right" title={label}>
                    <button
                      type="button"
                      className={`${styles.item} ${active ? styles.active : ''} ${item.hasItem ? '' : styles.itemEmpty}`}
                      disabled={scanning}
                      aria-label={label}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => void actions.openSession(item.id)}
                      onContextMenu={(event) => openSessionMenu(event, item)}
                    >
                      {item.scanMode === 'image' ? <ImageIcon size={17} /> : <FileText size={17} />}
                    </button>
                  </Tooltip>
                )
              })}
            </div>
          )}
        </div>
      </aside>

      <FloatingMenu
        open={menu !== null}
        anchor={menu?.anchor ?? null}
        items={menu?.items ?? []}
        onClose={() => setMenu(null)}
      />

      <Modal
        open={renameTarget !== null}
        title={t('sessions.renameSession')}
        onClose={() => setRenameTarget(null)}
        footer={
          <>
            <Button onClick={() => setRenameTarget(null)} disabled={renaming}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={renaming}
              disabled={!renameValue.trim()}
              onClick={() => void commitRename()}
            >
              {t('common.rename')}
            </Button>
          </>
        }
      >
        <TextField
          value={renameValue}
          maxLength={200}
          placeholder={t('sessions.renameSession')}
          onChange={setRenameValue}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void commitRename()
          }}
        />
      </Modal>

      <ConfirmModal
        open={confirmDeleteAll}
        title={t('sessions.deleteAllConfirmTitle')}
        description={t('sessions.deleteAllConfirmDescription')}
        confirmLabel={t('sessions.deleteAll')}
        cancelLabel={t('common.cancel')}
        danger
        loading={deletingAll}
        onConfirm={() => void handleDeleteAll()}
        onCancel={() => setConfirmDeleteAll(false)}
      />
    </>
  )
}
