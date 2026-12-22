import { isKnownThinkingLevel, THINKING_LEVELS } from '@shared/constants'
import { selectPreferredModelId } from '@shared/providers'
import type { AiProviderConfig, AppSettingsPatch, ScanMode, ThinkingLevel } from '@shared/types'
import { Copy, FileText, Image as ImageIcon, Send, Square, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { useScanCommands } from '@renderer/hooks/useScanCommands'
import { useSettingsCommands } from '@renderer/hooks/useSettingsCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { Tooltip } from '@renderer/ui/Feedback'
import { TextAreaField } from '@renderer/ui/Fields'
import { SelectField, type SelectOption } from '@renderer/ui/SelectField'
import styles from './ScanWorkspace.module.css'

export const ScanWorkspace = (): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const chatGpt = useAppSelector((state) => state.chatGpt)
  const aiProviderKeys = useAppSelector((state) => state.aiProviderKeys)
  const openAiProviders = useAppSelector((state) => state.openAiProviders)
  const currentSession = useAppSelector((state) => state.currentSession)
  const scan = useAppSelector((state) => state.scan)
  const commands = useScanCommands()
  const settingsCommands = useSettingsCommands()
  const { t } = useTranslation()

  const [input, setInput] = useState('')
  const [hasManualInput, setHasManualInput] = useState(false)
  const [zoomedImage, setZoomedImage] = useState<string | null>(null)
  const lastSessionId = useRef<string | null>(null)

  const activeProvider =
    settings.aiProviders.find((provider) => provider.id === settings.aiProviderId) ??
    settings.aiProviders[0]
  const isChatGpt = activeProvider?.type === 'chatgpt'
  const providerState = activeProvider ? openAiProviders[activeProvider.id] : undefined
  const models = isChatGpt ? chatGpt.models : (providerState?.models ?? [])
  const scanning = scan.status !== 'idle'
  const displayMode: ScanMode = scanning
    ? (scan.mode ?? 'text')
    : (currentSession?.item?.scanMode ?? scan.mode ?? 'text')
  const displayImage = scanning
    ? scan.imageDataUrl
    : (currentSession?.item?.imageDataUrl ?? scan.imageDataUrl)
  const displayInput = scanning
    ? scan.inputText || input
    : hasManualInput
      ? input
      : (currentSession?.item?.input ?? input)
  const displayOutput = scanning ? scan.output : scan.output || currentSession?.item?.output || ''
  const providerReady = isChatGpt
    ? chatGpt.status === 'signed-in'
    : Boolean(activeProvider && aiProviderKeys[activeProvider.id])
  const scanDisabled = scanning || !providerReady

  useEffect(() => {
    const sessionId = currentSession?.id ?? null
    if (lastSessionId.current === sessionId) return
    lastSessionId.current = sessionId
    setInput(currentSession?.item?.input ?? '')
    setHasManualInput(false)
  }, [currentSession])

  useEffect(() => {
    if (activeProvider?.type !== 'openai') return
    if (!aiProviderKeys[activeProvider.id] || providerState) return
    void settingsCommands.refreshAiProvider(activeProvider.id)
  }, [activeProvider, aiProviderKeys, providerState, settingsCommands])

  const providerPatch = useCallback(
    (patch: Partial<AiProviderConfig>): AppSettingsPatch => ({
      aiProviders: settings.aiProviders.map((provider) =>
        provider.id === activeProvider?.id ? { ...provider, ...patch } : provider,
      ),
    }),
    [settings.aiProviders, activeProvider?.id],
  )

  useEffect(() => {
    if (!activeProvider || models.length === 0) return
    const ids = new Set(models.map((model) => model.id))
    const preferred = selectPreferredModelId(models)
    if (!preferred) return
    const patch: Partial<AiProviderConfig> = {}
    if (!activeProvider.textModel || !ids.has(activeProvider.textModel)) {
      patch.textModel = preferred
    }
    if (settings.useTextModelForImage) {
      const nextTextModel = patch.textModel ?? activeProvider.textModel
      if (activeProvider.imageModel !== nextTextModel) patch.imageModel = nextTextModel
    } else if (!activeProvider.imageModel || !ids.has(activeProvider.imageModel)) {
      patch.imageModel = preferred
    }
    if (Object.keys(patch).length > 0) {
      void settingsCommands.saveSettings(providerPatch(patch))
    }
  }, [activeProvider, models, settings.useTextModelForImage, settingsCommands, providerPatch])

  const selectedModel = models.find((model) => model.id === activeProvider?.textModel)
  const thinkingOptions: SelectOption<ThinkingLevel>[] =
    selectedModel && selectedModel.thinkingVariants.length > 0
      ? selectedModel.thinkingVariants.map((variant) => ({
          value: variant.value,
          label: isKnownThinkingLevel(variant.value)
            ? t(`settings.thinkingLevels.${variant.value}`)
            : variant.value,
        }))
      : THINKING_LEVELS.map((level) => ({
          value: level,
          label: t(`settings.thinkingLevels.${level}`),
        }))

  const modelOptions = useMemo(
    () =>
      models.map((model) => ({
        value: model.id,
        label: model.displayName || model.id,
        searchText: `${model.displayName || model.id} ${model.id}`,
      })),
    [models],
  )

  const changeModel = (modelId: string): void => {
    if (!activeProvider || !modelId) return
    const model = models.find((candidate) => candidate.id === modelId)
    const patch: Partial<AiProviderConfig> = { textModel: modelId }
    if (settings.useTextModelForImage) patch.imageModel = modelId
    if (model?.thinkingVariants.length) {
      const current = activeProvider.textThinkingLevel
      if (!model.thinkingVariants.some((variant) => variant.value === current)) {
        const first = model.thinkingVariants[0]?.value
        if (first) {
          patch.textThinkingLevel = first
          if (settings.useTextModelForImage) patch.imageThinkingLevel = first
        }
      }
    }
    void settingsCommands.saveSettings(providerPatch(patch))
  }

  const changeThinking = (level: ThinkingLevel): void => {
    if (!activeProvider) return
    void settingsCommands.saveSettings(
      providerPatch({
        textThinkingLevel: level,
        ...(settings.useTextModelForImage ? { imageThinkingLevel: level } : {}),
      }),
    )
  }

  const textPrompts = settings.systemPrompts.filter(
    (prompt) =>
      prompt.type === 'text' ||
      prompt.id === 'text-solver' ||
      (!prompt.type && prompt.id !== 'image-solver'),
  )
  const imagePrompts = settings.systemPrompts.filter(
    (prompt) =>
      prompt.type === 'image' ||
      prompt.id === 'image-solver' ||
      (!prompt.type && prompt.id !== 'text-solver'),
  )
  const showPromptRow = textPrompts.length > 1 || imagePrompts.length > 1
  const textPromptValue = settings.textSystemPromptPreset || 'text-solver'
  const imagePromptValue = settings.imageSystemPromptPreset || 'image-solver'

  const changeInput = (value: string): void => {
    setInput(value)
    setHasManualInput(value.trim().length > 0)
  }

  const copyText = async (text: string): Promise<void> => {
    if (text) await navigator.clipboard.writeText(text)
  }

  return (
    <section className={styles.workspace}>
      {!hasManualInput ? (
        <div className={styles.toolbar}>
          <div className={styles.modeColumn}>
            <Button
              variant="primary"
              className={styles.scanBtn}
              icon={<FileText size={18} />}
              disabled={scanDisabled}
              onClick={() => void commands.scanText()}
            >
              <span className={styles.scanLabel}>{t('home.scanText')}</span>
              <span className={styles.scanShortcut}>
                Ctrl+Shift+T | {t('home.repeat')}: Ctrl+Shift+1
              </span>
            </Button>
          </div>

          <div className={styles.modeColumn}>
            <Button
              className={styles.scanImgBtn}
              icon={<ImageIcon size={16} />}
              disabled={scanDisabled}
              onClick={() => void commands.scanImage()}
            >
              <span className={styles.scanLabel}>{t('home.scanImage')}</span>
              <span className={styles.scanShortcut}>
                Ctrl+Shift+Y | {t('home.repeat')}: Ctrl+Shift+2
              </span>
            </Button>
          </div>

          <div className={styles.sharedOptions}>
            <SelectField
              size="sm"
              className={styles.homeModelSelect}
              value={activeProvider?.textModel ?? ''}
              options={modelOptions}
              placeholder={models.length > 0 ? t('settings.model') : t('settings.noModels')}
              emptyLabel={t('settings.noModels')}
              ariaLabel={t('settings.model')}
              searchable
              searchPlaceholder={t('settings.searchModels')}
              disabled={scanning || models.length === 0}
              onChange={changeModel}
            />
            <SelectField
              size="sm"
              className={styles.homeThinkingSelect}
              value={activeProvider?.textThinkingLevel ?? 'low'}
              options={thinkingOptions}
              ariaLabel={t('settings.thinkingLevel')}
              disabled={scanning}
              onChange={(level) => changeThinking(level)}
            />
          </div>
        </div>
      ) : (
        <div className={styles.toolbar}>
          <div className={styles.sendRow}>
            <Button
              variant="primary"
              block
              className={styles.sendBtn}
              icon={<Send size={16} />}
              disabled={scanning || !input.trim()}
              onClick={() => void commands.scanManual(input)}
            >
              {t('home.send')}
            </Button>
            {scanning && (
              <Button
                variant="danger"
                block
                className={styles.sendBtn}
                loading={commands.isCancelling}
                disabled={commands.isCancelling}
                icon={<Square size={14} fill="currentColor" />}
                onClick={() => void commands.cancelScan()}
              >
                {t('home.cancel')}
              </Button>
            )}
          </div>
        </div>
      )}

      <div className={styles.ioArea}>
        <div className={styles.ioHalf}>
          <div className={styles.ioHeader}>
            <span className={styles.ioHeaderLabel}>{t('home.inputImage')}</span>
          </div>
          <div className={styles.inputImagePane}>
            {displayImage ? (
              <button
                type="button"
                className={displayMode === 'image' ? styles.imageOnlyWrap : styles.imageTopWrap}
                aria-label={t('home.zoomImage')}
                onClick={() => setZoomedImage(displayImage)}
              >
                <img
                  src={displayImage}
                  alt=""
                  className={displayMode === 'image' ? styles.imageOnlyImg : styles.imageTopImg}
                />
              </button>
            ) : (
              <div className={styles.imagePlaceholder}>
                <span>{t('home.noImage')}</span>
              </div>
            )}
          </div>

          <div className={styles.ioHeader}>
            <span className={styles.ioHeaderLabel}>{t('home.inputOcr')}</span>
            <Tooltip title={t('home.copyInput')}>
              <Button
                variant="ghost"
                size="sm"
                icon={<Copy size={14} />}
                disabled={!displayInput}
                aria-label={t('home.copyInput')}
                onClick={() => void copyText(displayInput)}
              />
            </Tooltip>
          </div>
          <div className={styles.inputTextPane}>
            {displayMode !== 'image' && displayImage ? (
              <div className={styles.ocrTextReadonly}>
                <span>{displayInput || t('home.inputPlaceholder')}</span>
              </div>
            ) : displayMode !== 'image' ? (
              <TextAreaField
                value={input}
                placeholder={t('home.inputPlaceholder')}
                disabled={scanning}
                className={styles.inputTextArea}
                ariaLabel={t('home.inputPlaceholder')}
                onChange={changeInput}
              />
            ) : (
              <div className={styles.ocrTextReadonly}>
                <span>—</span>
              </div>
            )}
          </div>
        </div>

        <div className={styles.ioHalf}>
          <div className={styles.ioHeader}>
            <span className={styles.ioHeaderLabel}>{t('home.output')}</span>
            <Tooltip title={t('home.copy')}>
              <Button
                variant="ghost"
                size="sm"
                icon={<Copy size={14} />}
                disabled={!displayOutput}
                aria-label={t('home.copy')}
                onClick={() => void copyText(displayOutput)}
              />
            </Tooltip>
          </div>
          <div className={styles.outputPane}>
            {displayOutput ? (
              <div className={styles.outputContent}>
                <ReactMarkdown>{displayOutput}</ReactMarkdown>
              </div>
            ) : (
              <div className={styles.outputContent}>
                <span className={styles.outputPlaceholder}>
                  {scanning ? '...' : t('home.outputPlaceholder')}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {showPromptRow && (
        <div className={styles.promptRow}>
          <div className={styles.promptCol}>
            <span className={styles.promptColLabel}>{t('home.systemPrompt')}</span>
            <SelectField
              size="sm"
              className={styles.promptColSelect}
              value={textPromptValue}
              options={textPrompts.map((prompt) => ({
                value: prompt.id,
                label: prompt.name,
              }))}
              ariaLabel={`${t('home.systemPrompt')} — ${t('settings.textPrompts')}`}
              onChange={(value) =>
                void settingsCommands.saveSettings({ textSystemPromptPreset: value })
              }
            />
          </div>
          <div className={styles.promptCol}>
            <span className={styles.promptColLabel}>{t('home.systemPrompt')}</span>
            <SelectField
              size="sm"
              className={styles.promptColSelect}
              value={imagePromptValue}
              options={imagePrompts.map((prompt) => ({
                value: prompt.id,
                label: prompt.name,
              }))}
              ariaLabel={`${t('home.systemPrompt')} — ${t('settings.imagePrompts')}`}
              onChange={(value) =>
                void settingsCommands.saveSettings({ imageSystemPromptPreset: value })
              }
            />
          </div>
        </div>
      )}

      {zoomedImage && (
        <div className={styles.zoomOverlay}>
          <button
            type="button"
            className={styles.zoomBackdrop}
            aria-label={t('common.close')}
            onClick={() => setZoomedImage(null)}
          />
          <Button
            className={styles.zoomCloseBtn}
            variant="ghost"
            aria-label={t('common.close')}
            icon={<X size={24} />}
            onClick={() => setZoomedImage(null)}
          />
          <img className={styles.zoomImg} src={zoomedImage} alt="" />
        </div>
      )}
    </section>
  )
}
