import type { AppSettingsPatch, SystemPrompt } from '@shared/types'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { SettingLabel } from '@renderer/ui/Feedback'
import { TextAreaField, TextField } from '@renderer/ui/Fields'
import { ConfirmModal, Modal } from '@renderer/ui/Modal'
import { SelectField } from '@renderer/ui/SelectField'
import styles from '../SettingsPage.module.css'

interface PromptsSectionProps {
  onSettingsChange: (patch: AppSettingsPatch) => Promise<void>
}

type PromptKind = 'text' | 'image'

interface PromptEditor {
  mode: 'add' | 'edit'
  kind: PromptKind
  id: string | null
}

const createPromptId = (): string =>
  `prompt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`

export const PromptsSection = ({ onSettingsChange }: PromptsSectionProps): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const { t } = useTranslation()

  const [editor, setEditor] = useState<PromptEditor | null>(null)
  const [draftName, setDraftName] = useState('')
  const [draftText, setDraftText] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<SystemPrompt | null>(null)
  const [deleting, setDeleting] = useState(false)

  const allPrompts = settings.systemPrompts
  const textPrompts = allPrompts.filter(
    (prompt) =>
      prompt.type === 'text' ||
      prompt.id === 'text-solver' ||
      (!prompt.type && prompt.id !== 'image-solver'),
  )
  const imagePrompts = allPrompts.filter(
    (prompt) =>
      prompt.type === 'image' ||
      prompt.id === 'image-solver' ||
      (!prompt.type && prompt.id !== 'text-solver'),
  )

  const currentTextPrompt =
    textPrompts.find((prompt) => prompt.id === settings.textSystemPromptPreset) ?? textPrompts[0]
  const currentImagePrompt =
    imagePrompts.find((prompt) => prompt.id === settings.imageSystemPromptPreset) ?? imagePrompts[0]

  const openAdd = (kind: PromptKind): void => {
    setEditor({ mode: 'add', kind, id: null })
    setDraftName('')
    setDraftText('')
  }

  const openEdit = (prompt: SystemPrompt): void => {
    const kind: PromptKind = prompt.type === 'image' ? 'image' : 'text'
    setEditor({ mode: 'edit', kind, id: prompt.id })
    setDraftName(prompt.name)
    setDraftText(prompt.text)
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
  }

  const savePrompt = async (): Promise<void> => {
    if (!editor || !draftName.trim() || !draftText.trim() || saving) return
    setSaving(true)
    try {
      if (editor.mode === 'add') {
        const prompt: SystemPrompt = {
          id: createPromptId(),
          name: draftName.trim(),
          text: draftText.trim(),
          isBuiltIn: false,
          type: editor.kind,
        }
        await onSettingsChange({
          systemPrompts: [...allPrompts, prompt],
          ...(editor.kind === 'text'
            ? { textSystemPromptPreset: prompt.id }
            : { imageSystemPromptPreset: prompt.id }),
        })
      } else {
        await onSettingsChange({
          systemPrompts: allPrompts.map((prompt) =>
            prompt.id === editor.id
              ? { ...prompt, name: draftName.trim(), text: draftText.trim() }
              : prompt,
          ),
        })
      }
      setEditor(null)
    } finally {
      setSaving(false)
    }
  }

  const deletePrompt = async (): Promise<void> => {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    try {
      await onSettingsChange({
        systemPrompts: allPrompts.filter((prompt) => prompt.id !== deleteTarget.id),
        ...(settings.textSystemPromptPreset === deleteTarget.id
          ? { textSystemPromptPreset: 'text-solver' }
          : {}),
        ...(settings.imageSystemPromptPreset === deleteTarget.id
          ? { imageSystemPromptPreset: 'image-solver' }
          : {}),
      })
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  const renderPromptGroup = (kind: PromptKind): React.JSX.Element => {
    const prompts = kind === 'text' ? textPrompts : imagePrompts
    const current = kind === 'text' ? currentTextPrompt : currentImagePrompt
    const preset =
      kind === 'text' ? settings.textSystemPromptPreset : settings.imageSystemPromptPreset

    return (
      <section className={styles.groupSection} key={kind}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>
            {t(kind === 'text' ? 'settings.textPrompts' : 'settings.imagePrompts')}
          </h2>
        </div>
        <div className={styles.card}>
          <div className={styles.rowWrap}>
            <SettingLabel
              title={t('settings.activePrompt')}
              description={t('settings.activePromptDescription')}
            />
            <div className={styles.control}>
              <SelectField
                className={styles.wideControl}
                value={preset}
                options={prompts.map((prompt) => ({
                  value: prompt.id,
                  label: prompt.name,
                }))}
                ariaLabel={t('settings.activePrompt')}
                onChange={(value) =>
                  void onSettingsChange(
                    kind === 'text'
                      ? { textSystemPromptPreset: value }
                      : { imageSystemPromptPreset: value },
                  )
                }
              />
              <Button icon={<Plus size={14} />} onClick={() => openAdd(kind)}>
                {t('settings.addSystemPrompt')}
              </Button>
              {current && !current.isBuiltIn && (
                <>
                  <Button
                    aria-label={t('common.edit')}
                    icon={<Pencil size={14} />}
                    onClick={() => openEdit(current)}
                  />
                  <Button
                    variant="danger-soft"
                    aria-label={t('common.delete')}
                    icon={<Trash2 size={14} />}
                    onClick={() => setDeleteTarget(current)}
                  />
                </>
              )}
            </div>
          </div>

          {current && <pre className={styles.promptPreview}>{current.text}</pre>}
        </div>
      </section>
    )
  }

  return (
    <>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1>{t('settings.systemPrompts')}</h1>
          <p>{t('settings.systemPromptsDescription')}</p>
        </div>
      </header>

      {renderPromptGroup('text')}
      {renderPromptGroup('image')}

      <Modal
        open={editor !== null}
        title={
          editor?.mode === 'edit'
            ? t('settings.editSystemPrompt')
            : t(editor?.kind === 'image' ? 'settings.addImagePrompt' : 'settings.addTextPrompt')
        }
        onClose={closeEditor}
        footer={
          <>
            <Button onClick={closeEditor} disabled={saving}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={saving}
              disabled={!draftName.trim() || !draftText.trim()}
              onClick={() => void savePrompt()}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className={styles.fieldGroup}>
          <span>{t('settings.promptName')}</span>
          <TextField
            value={draftName}
            maxLength={120}
            ariaLabel={t('settings.promptName')}
            onChange={setDraftName}
          />
        </div>
        <div className={styles.fieldGroup}>
          <span>{t('settings.promptText')}</span>
          <TextAreaField
            value={draftText}
            rows={6}
            ariaLabel={t('settings.promptText')}
            onChange={setDraftText}
          />
        </div>
      </Modal>

      <ConfirmModal
        open={deleteTarget !== null}
        title={t('settings.deletePrompt')}
        description={t('settings.deletePromptConfirm')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        loading={deleting}
        onConfirm={() => void deletePrompt()}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  )
}
