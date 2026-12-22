import {
  isKnownThinkingLevel,
  SERVICE_TIERS,
  THINKING_LEVELS,
  VERBOSITY_LEVELS,
} from '@shared/constants'
import {
  DEFAULT_CHATGPT_PROVIDER,
  PROVIDER_API_KEY_ENV_VARS,
  selectPreferredModelId,
} from '@shared/providers'
import type {
  AiModel,
  AiProviderConfig,
  AppSettingsPatch,
  ServiceTier,
  ThinkingLevel,
  VerbosityLevel,
} from '@shared/types'
import { LogIn, LogOut, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSettingsCommands } from '@renderer/hooks/useSettingsCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { appStore } from '@renderer/state/AppStore'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { SettingLabel, Tag } from '@renderer/ui/Feedback'
import { SecretField, TextField } from '@renderer/ui/Fields'
import { ConfirmModal, Modal } from '@renderer/ui/Modal'
import { SelectField, type SelectOption } from '@renderer/ui/SelectField'
import { Switch } from '@renderer/ui/Switch'
import { formatBalance } from '@renderer/utils/formatters'
import styles from '../SettingsPage.module.css'

interface ProviderSectionProps {
  onSettingsChange: (patch: AppSettingsPatch) => Promise<void>
}

const usageColor = (percent: number): string => {
  if (percent >= 95) return '#f44336'
  if (percent >= 80) return '#ff9800'
  if (percent >= 50) return '#ffc107'
  return '#4caf50'
}

const formatRemaining = (resetAt: number): string => {
  const diff = Math.max(0, resetAt - Date.now())
  const days = Math.floor(diff / 86_400_000)
  const hours = Math.floor((diff % 86_400_000) / 3_600_000)
  const minutes = Math.floor((diff % 3_600_000) / 60_000)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

const formatModelMeta = (model: AiModel, locale: string): string => {
  const pricing = model.pricing
  if (!pricing) return model.description || model.id
  const formatAmount = (amount: number): string =>
    `$${amount.toLocaleString(locale, { maximumFractionDigits: 6 })}`
  const amounts = [
    pricing.prompt === null ? null : formatAmount(pricing.prompt),
    pricing.completion === null ? null : formatAmount(pricing.completion),
  ].filter((amount): amount is string => amount !== null)
  if (amounts.length === 0) return model.description || model.id
  return `${[...new Set(amounts)].join(' – ')} / 1M`
}

export const ProviderSection = ({ onSettingsChange }: ProviderSectionProps): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const chatGpt = useAppSelector((state) => state.chatGpt)
  const openAiProviders = useAppSelector((state) => state.openAiProviders)
  const aiProviderKeys = useAppSelector((state) => state.aiProviderKeys)
  const aiProviderKeySources = useAppSelector((state) => state.aiProviderKeySources)
  const commands = useSettingsCommands()
  const { t } = useTranslation()

  const activeProvider = useMemo(
    () =>
      settings.aiProviders.find((provider) => provider.id === settings.aiProviderId) ??
      settings.aiProviders[0] ??
      DEFAULT_CHATGPT_PROVIDER,
    [settings.aiProviderId, settings.aiProviders],
  )
  const isChatGptType = activeProvider.type === 'chatgpt'
  const isOpenAiType = activeProvider.type === 'openai'
  const openAiState = openAiProviders[activeProvider.id]
  const hasOpenAiKey = Boolean(aiProviderKeys[activeProvider.id])
  const keySource = aiProviderKeySources[activeProvider.id] ?? null
  const environmentVariable =
    keySource === 'environment' ? PROVIDER_API_KEY_ENV_VARS[activeProvider.id] : undefined
  const isEnvironmentKey = Boolean(environmentVariable)
  const apiKeyDescription = isEnvironmentKey
    ? t('settings.apiKeyEnvironment', { variable: environmentVariable ?? '' })
    : hasOpenAiKey
      ? t('settings.apiKeyConnected')
      : t('settings.apiKeyMissing')
  const signedIn = chatGpt.status === 'signed-in'
  const models = isChatGptType ? chatGpt.models : (openAiState?.models ?? [])
  const balanceText = formatBalance(openAiState?.balance ?? [])

  const [refreshingChatGpt, setRefreshingChatGpt] = useState(false)
  const [refreshingOpenAi, setRefreshingOpenAi] = useState(false)
  const [savingOpenAiKey, setSavingOpenAiKey] = useState(false)
  const [openAiApiKeyInput, setOpenAiApiKeyInput] = useState('')
  const [baseUrlInput, setBaseUrlInput] = useState(activeProvider.baseUrl)
  const [addModalOpen, setAddModalOpen] = useState(false)
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)
  const [deletingProvider, setDeletingProvider] = useState(false)
  const [newName, setNewName] = useState('')
  const [newBaseUrl, setNewBaseUrl] = useState('https://api.openai.com/v1')
  const [newApiKey, setNewApiKey] = useState('')
  const [creatingProvider, setCreatingProvider] = useState(false)
  const autoRefreshed = useRef<Record<string, boolean>>({})

  useEffect(() => {
    setBaseUrlInput(activeProvider.baseUrl)
  }, [activeProvider.baseUrl])

  useEffect(() => {
    let active = true
    if (isOpenAiType && hasOpenAiKey) {
      window.app
        .getApiKey(activeProvider.id)
        .then((key) => {
          if (active && key) setOpenAiApiKeyInput(key)
        })
        .catch(() => undefined)
    } else {
      setOpenAiApiKeyInput('')
    }
    return () => {
      active = false
    }
  }, [activeProvider.id, hasOpenAiKey, isOpenAiType])

  const providerPatch = useCallback(
    (patch: Partial<AiProviderConfig>): AppSettingsPatch => ({
      aiProviders: appStore
        .getState()
        .settings.aiProviders.map((provider) =>
          provider.id === activeProvider.id ? { ...provider, ...patch } : provider,
        ),
    }),
    [activeProvider.id],
  )

  const applyDefaultModels = useCallback(
    async (catalog: AiModel[]): Promise<void> => {
      const preferred = selectPreferredModelId(catalog)
      if (!preferred) return
      const current = appStore.getState().settings
      const provider =
        current.aiProviders.find((candidate) => candidate.id === activeProvider.id) ??
        activeProvider
      const ids = new Set(catalog.map((model) => model.id))
      const patch: Partial<AiProviderConfig> = {}
      if (!provider.textModel || !ids.has(provider.textModel)) {
        patch.textModel = preferred
      }
      if (current.useTextModelForImage) {
        const nextTextModel = patch.textModel ?? provider.textModel
        if (provider.imageModel !== nextTextModel) patch.imageModel = nextTextModel
      } else if (!provider.imageModel || !ids.has(provider.imageModel)) {
        patch.imageModel = preferred
      }
      if (Object.keys(patch).length > 0) {
        await onSettingsChange({
          aiProviders: current.aiProviders.map((candidate) =>
            candidate.id === provider.id ? { ...candidate, ...patch } : candidate,
          ),
        })
      }
    },
    [activeProvider, onSettingsChange],
  )

  const refreshChatGptModels = useCallback(async (): Promise<void> => {
    setRefreshingChatGpt(true)
    try {
      const state = await commands.refreshChatGpt()
      if (state?.models.length) await applyDefaultModels(state.models)
    } finally {
      setRefreshingChatGpt(false)
    }
  }, [applyDefaultModels, commands])

  const refreshOpenAiModels = useCallback(async (): Promise<void> => {
    setRefreshingOpenAi(true)
    try {
      const state = await commands.refreshAiProvider(activeProvider.id)
      if (state?.models.length) await applyDefaultModels(state.models)
    } finally {
      setRefreshingOpenAi(false)
    }
  }, [activeProvider.id, applyDefaultModels, commands])

  useEffect(() => {
    if (isOpenAiType && hasOpenAiKey && !openAiState && !autoRefreshed.current[activeProvider.id]) {
      autoRefreshed.current[activeProvider.id] = true
      void refreshOpenAiModels()
    }
  }, [activeProvider.id, hasOpenAiKey, isOpenAiType, openAiState, refreshOpenAiModels])

  useEffect(() => {
    if (
      isChatGptType &&
      signedIn &&
      chatGpt.models.length === 0 &&
      !autoRefreshed.current.chatgpt
    ) {
      autoRefreshed.current.chatgpt = true
      void refreshChatGptModels()
    }
  }, [chatGpt.models.length, isChatGptType, refreshChatGptModels, signedIn])

  useEffect(() => {
    if (!isChatGptType || !signedIn || chatGpt.models.length === 0) return
    const ids = new Set(chatGpt.models.map((model) => model.id))
    const preferred = selectPreferredModelId(chatGpt.models)
    const patch: Partial<AiProviderConfig> = {}
    if (!activeProvider.textModel || !ids.has(activeProvider.textModel)) {
      patch.textModel = preferred
    }
    if (!activeProvider.imageModel || !ids.has(activeProvider.imageModel)) {
      patch.imageModel = preferred
    }
    if (Object.keys(patch).length > 0) {
      void onSettingsChange(providerPatch(patch))
    }
  }, [
    activeProvider.imageModel,
    activeProvider.textModel,
    chatGpt.models,
    isChatGptType,
    onSettingsChange,
    providerPatch,
    signedIn,
  ])

  const handleModelChange = (mode: 'text' | 'image', modelId: string): void => {
    if (!modelId) return
    const selected = models.find((model) => model.id === modelId)
    const patch: Partial<AiProviderConfig> =
      mode === 'text' ? { textModel: modelId } : { imageModel: modelId }
    if (mode === 'text' && settings.useTextModelForImage) {
      patch.imageModel = modelId
    }
    if (selected?.thinkingVariants.length) {
      const current =
        mode === 'text' ? activeProvider.textThinkingLevel : activeProvider.imageThinkingLevel
      if (!selected.thinkingVariants.some((variant) => variant.value === current)) {
        const firstVariant = selected.thinkingVariants[0]?.value
        if (firstVariant) {
          if (mode === 'text') {
            patch.textThinkingLevel = firstVariant
            if (settings.useTextModelForImage) patch.imageThinkingLevel = firstVariant
          } else {
            patch.imageThinkingLevel = firstVariant
          }
        }
      }
    }
    void onSettingsChange(providerPatch(patch))
  }

  const handleThinkingChange = (mode: 'text' | 'image', level: ThinkingLevel): void => {
    const patch: Partial<AiProviderConfig> =
      mode === 'text'
        ? {
            textThinkingLevel: level,
            ...(settings.useTextModelForImage ? { imageThinkingLevel: level } : {}),
          }
        : { imageThinkingLevel: level }
    void onSettingsChange(providerPatch(patch))
  }

  const handleUseTextModelForImageChange = (enabled: boolean): void => {
    const aiProviders = enabled
      ? settings.aiProviders.map((provider) => ({
          ...provider,
          imageModel: provider.textModel,
          imageThinkingLevel: provider.textThinkingLevel,
        }))
      : settings.aiProviders
    void onSettingsChange({ useTextModelForImage: enabled, aiProviders })
  }

  const handleSaveOpenAiKey = async (): Promise<void> => {
    const apiKey = openAiApiKeyInput.trim()
    if (!apiKey) return
    setSavingOpenAiKey(true)
    try {
      const state = await commands.saveApiKey(activeProvider.id, apiKey)
      if (state?.models.length) await applyDefaultModels(state.models)
    } finally {
      setSavingOpenAiKey(false)
    }
  }

  const handleDeleteOpenAiKey = async (): Promise<void> => {
    const source = await commands.deleteApiKey(activeProvider.id)
    if (!source) {
      setOpenAiApiKeyInput('')
      return
    }
    try {
      const key = await window.app.getApiKey(activeProvider.id)
      setOpenAiApiKeyInput(key ?? '')
    } catch {
      setOpenAiApiKeyInput('')
    }
  }

  const handleBaseUrlCommit = (): void => {
    const baseUrl = baseUrlInput.trim()
    if (!baseUrl || baseUrl === activeProvider.baseUrl) return
    void onSettingsChange(providerPatch({ baseUrl }))
  }

  const handleCreateProvider = async (): Promise<void> => {
    const trimmedName = newName.trim()
    if (!trimmedName) return
    setCreatingProvider(true)
    try {
      const newId = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
      const newProvider: AiProviderConfig = {
        id: newId,
        name: trimmedName,
        type: 'openai',
        isSystem: false,
        baseUrl: newBaseUrl.trim() || 'https://api.openai.com/v1',
        textModel: '',
        imageModel: '',
        textThinkingLevel: 'low',
        imageThinkingLevel: 'low',
        verbosity: 'low',
        serviceTier: 'normal',
      }
      const nextProviders = [...settings.aiProviders, newProvider]
      await onSettingsChange({ aiProviders: nextProviders, aiProviderId: newId })
      if (newApiKey.trim()) {
        const state = await commands.saveApiKey(newId, newApiKey.trim())
        const preferred = state?.models.length ? selectPreferredModelId(state.models) : ''
        if (preferred) {
          await onSettingsChange({
            aiProviders: nextProviders.map((provider) =>
              provider.id === newId
                ? { ...provider, textModel: preferred, imageModel: preferred }
                : provider,
            ),
          })
        }
      }
      setAddModalOpen(false)
      setNewName('')
      setNewApiKey('')
      setNewBaseUrl('https://api.openai.com/v1')
    } finally {
      setCreatingProvider(false)
    }
  }

  const handleDeleteProvider = async (): Promise<void> => {
    if (deletingProvider) return
    setDeletingProvider(true)
    try {
      const deleted = await commands.deleteAiProvider(activeProvider.id)
      if (deleted) setDeleteModalOpen(false)
    } finally {
      setDeletingProvider(false)
    }
  }

  const providerOptions = settings.aiProviders.map((provider) => ({
    value: provider.id,
    label: `${provider.name} · ${provider.type === 'chatgpt' ? 'ChatGPT' : 'OpenAI'}`,
  }))

  const modelOptions = models.map((model) => ({
    value: model.id,
    label: model.displayName || model.id,
    searchText: `${model.displayName || model.id} ${model.id}`,
  }))

  const renderModelControls = (mode: 'text' | 'image'): React.JSX.Element => {
    const imageFollowsText = mode === 'image' && settings.useTextModelForImage
    const value =
      mode === 'text' || imageFollowsText ? activeProvider.textModel : activeProvider.imageModel
    const thinkingLevel =
      mode === 'text' ? activeProvider.textThinkingLevel : activeProvider.imageThinkingLevel
    const selectedModel = models.find((model) => model.id === value)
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

    return (
      <>
        <div className={styles.row}>
          <SettingLabel
            title={mode === 'text' ? t('settings.textModel') : t('settings.imageModel')}
            description={
              imageFollowsText
                ? t('settings.useTextModelForImageDescription')
                : mode === 'text'
                  ? t('settings.textModelDescription')
                  : t('settings.imageModelDescription')
            }
          />
          <div className={styles.control}>
            <SelectField
              className={styles.wideControl}
              value={value}
              options={modelOptions}
              placeholder={models.length > 0 ? t('settings.model') : t('settings.noModels')}
              emptyLabel={t('settings.noModels')}
              ariaLabel={mode === 'text' ? t('settings.textModel') : t('settings.imageModel')}
              disabled={models.length === 0 || imageFollowsText}
              searchable
              searchPlaceholder={t('settings.searchModels')}
              renderOption={
                isChatGptType
                  ? undefined
                  : (option) => {
                      const model = models.find((candidate) => candidate.id === option.value)
                      return (
                        <span className={styles.modelOption}>
                          <span className={styles.modelOptionName}>{option.label}</span>
                          <span className={styles.modelOptionMeta}>
                            {model ? formatModelMeta(model, settings.uiLanguage) : ''}
                          </span>
                        </span>
                      )
                    }
              }
              onChange={(modelId) => handleModelChange(mode, modelId)}
            />
          </div>
        </div>
        <div className={styles.row}>
          <SettingLabel
            title={t('settings.thinkingLevel')}
            description={t('settings.thinkingLevelDescription')}
          />
          <div className={styles.control}>
            <SelectField
              className={styles.compactControl}
              value={thinkingLevel}
              options={thinkingOptions}
              disabled={imageFollowsText}
              ariaLabel={t('settings.thinkingLevel')}
              onChange={(level) => handleThinkingChange(mode, level)}
            />
          </div>
        </div>
      </>
    )
  }

  const renderVerbosity = (): React.JSX.Element => (
    <div className={styles.row}>
      <SettingLabel
        title={t('settings.verbosity')}
        description={t('settings.verbosityDescription')}
      />
      <div className={styles.control}>
        <SelectField
          className={styles.compactControl}
          value={activeProvider.verbosity}
          options={VERBOSITY_LEVELS.map((level) => ({
            value: level,
            label: t(`settings.verbosities.${level}`),
          }))}
          ariaLabel={t('settings.verbosity')}
          onChange={(value) =>
            void onSettingsChange(providerPatch({ verbosity: value as VerbosityLevel }))
          }
        />
      </div>
    </div>
  )

  return (
    <>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1>{t('settings.aiService')}</h1>
          <p>{t('settings.aiProviderDescription')}</p>
        </div>
      </header>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.aiProvider')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.rowWrap}>
            <SettingLabel
              title={t('settings.aiProvider')}
              description={t('settings.aiProviderDescription')}
            />
            <div className={styles.control}>
              <SelectField
                className={styles.wideControl}
                value={activeProvider.id}
                options={providerOptions}
                ariaLabel={t('settings.aiProvider')}
                searchable
                searchPlaceholder={t('settings.searchModels')}
                onChange={(providerId) => void onSettingsChange({ aiProviderId: providerId })}
              />
              <Button icon={<Plus size={14} />} onClick={() => setAddModalOpen(true)}>
                {t('settings.addAiProvider')}
              </Button>
              {!activeProvider.isSystem && (
                <Button
                  variant="danger"
                  icon={<Trash2 size={14} />}
                  onClick={() => setDeleteModalOpen(true)}
                >
                  {t('common.delete')}
                </Button>
              )}
            </div>
          </div>

          <div className={styles.row}>
            <SettingLabel
              title={t('settings.useTextModelForImage')}
              description={t('settings.useTextModelForImageDescription')}
            />
            <Switch
              checked={settings.useTextModelForImage}
              ariaLabel={t('settings.useTextModelForImage')}
              onChange={handleUseTextModelForImageChange}
            />
          </div>
        </div>
      </section>

      {isChatGptType && (
        <section className={styles.groupSection}>
          <div className={styles.groupHeader}>
            <h2 className={styles.groupTitle}>{activeProvider.name}</h2>
            <Tag tone="primary">ChatGPT</Tag>
          </div>
          <div className={styles.card}>
            <div className={styles.rowWrap}>
              <SettingLabel
                title={
                  signedIn
                    ? chatGpt.accountEmail || activeProvider.name
                    : t('settings.chatGptNotSignedIn')
                }
                description={
                  signedIn && chatGpt.limitLabel ? chatGpt.limitLabel.split(' · ')[0] || '' : ''
                }
              />
              <div className={styles.control}>
                {signedIn ? (
                  <>
                    <Button
                      loading={refreshingChatGpt}
                      icon={<RefreshCw size={14} />}
                      onClick={() => void refreshChatGptModels()}
                    >
                      {t('settings.refresh')}
                    </Button>
                    <Button
                      variant="danger-soft"
                      icon={<LogOut size={14} />}
                      onClick={() => void commands.signOutChatGpt()}
                    >
                      {t('settings.signOut')}
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="primary"
                    loading={chatGpt.status === 'signing-in'}
                    icon={<LogIn size={14} />}
                    onClick={() => void commands.signInChatGpt()}
                  >
                    {t('settings.signIn')}
                  </Button>
                )}
              </div>
            </div>

            {signedIn &&
              chatGpt.usageWindows.map((window) => (
                <div className={styles.row} key={window.label}>
                  <SettingLabel
                    title={
                      window.label === 'Session'
                        ? t('usage.session')
                        : window.label === 'Weekly'
                          ? t('usage.weekly')
                          : window.label
                    }
                  />
                  <div className={styles.usageCard}>
                    <div className={styles.usageBar}>
                      <div
                        className={styles.usageBarTrack}
                        role="progressbar"
                        aria-valuenow={window.percent}
                        aria-valuemin={0}
                        aria-valuemax={100}
                      >
                        <div
                          className={styles.usageBarFill}
                          style={{
                            width: `${window.percent}%`,
                            background: usageColor(window.percent),
                          }}
                        />
                      </div>
                    </div>
                    <div className={styles.usageMeta}>
                      <span>
                        {window.percent}% {t('usage.used')}
                      </span>
                      {window.resetAt > 0 && (
                        <span>
                          {t('usage.resetsIn')} {formatRemaining(window.resetAt)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}

            {signedIn && (
              <>
                {renderModelControls('text')}
                {renderModelControls('image')}
                {renderVerbosity()}
                <div className={styles.row}>
                  <SettingLabel
                    title={t('settings.serviceTier')}
                    description={t('settings.serviceTierDescription')}
                  />
                  <div className={styles.control}>
                    <SelectField
                      className={styles.compactControl}
                      value={activeProvider.serviceTier}
                      options={SERVICE_TIERS.map((tier) => ({
                        value: tier,
                        label: t(`settings.serviceTiers.${tier}`),
                      }))}
                      ariaLabel={t('settings.serviceTier')}
                      onChange={(value) =>
                        void onSettingsChange(providerPatch({ serviceTier: value as ServiceTier }))
                      }
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {isOpenAiType && (
        <section className={styles.groupSection}>
          <div className={styles.groupHeader}>
            <h2 className={styles.groupTitle}>{activeProvider.name}</h2>
            <Tag>OpenAI</Tag>
          </div>
          <div className={styles.card}>
            {!activeProvider.isSystem && (
              <div className={styles.row}>
                <SettingLabel
                  title={t('settings.aiProviderBaseUrl')}
                  description={t('settings.aiProviderBaseUrlDescription')}
                />
                <div className={`${styles.control} ${styles.controlWide}`}>
                  <TextField
                    className={styles.baseUrlControl}
                    value={baseUrlInput}
                    placeholder="https://api.openai.com/v1"
                    ariaLabel={t('settings.aiProviderBaseUrl')}
                    onChange={setBaseUrlInput}
                    onBlur={handleBaseUrlCommit}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') handleBaseUrlCommit()
                    }}
                  />
                </div>
              </div>
            )}

            <div className={styles.rowWrap}>
              <SettingLabel
                title={t('settings.aiProviderApiKey')}
                description={apiKeyDescription}
              />
              <div className={styles.control}>
                <SecretField
                  className={styles.urlControl}
                  value={openAiApiKeyInput}
                  placeholder="sk-..."
                  readOnly={isEnvironmentKey}
                  ariaLabel={t('settings.aiProviderApiKey')}
                  onChange={setOpenAiApiKeyInput}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !isEnvironmentKey) void handleSaveOpenAiKey()
                  }}
                />
                {!isEnvironmentKey && (
                  <Button
                    variant="primary"
                    loading={savingOpenAiKey}
                    disabled={!openAiApiKeyInput.trim()}
                    onClick={() => void handleSaveOpenAiKey()}
                  >
                    {t('common.save')}
                  </Button>
                )}
                {hasOpenAiKey && (
                  <>
                    <Button
                      loading={refreshingOpenAi}
                      icon={<RefreshCw size={14} />}
                      onClick={() => void refreshOpenAiModels()}
                    >
                      {t('settings.refresh')}
                    </Button>
                    {!isEnvironmentKey && (
                      <Button
                        variant="danger-soft"
                        icon={<Trash2 size={14} />}
                        onClick={() => void handleDeleteOpenAiKey()}
                      >
                        {t('common.delete')}
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>

            {balanceText && (
              <div className={styles.row}>
                <SettingLabel
                  title={t('settings.aiProviderBalance')}
                  description={t('settings.aiProviderBalanceDescription')}
                />
                <strong className={styles.balanceValue}>{balanceText}</strong>
              </div>
            )}

            {renderModelControls('text')}
            {renderModelControls('image')}
            {renderVerbosity()}

            {models.length === 0 && (
              <div className={styles.row}>
                <SettingLabel
                  title={t('settings.noModels')}
                  description={t('settings.noModelsDescription')}
                />
                <div className={styles.control}>
                  <Button
                    loading={refreshingOpenAi}
                    icon={<RefreshCw size={14} />}
                    disabled={!hasOpenAiKey}
                    onClick={() => void refreshOpenAiModels()}
                  >
                    {t('settings.refresh')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      <Modal
        open={addModalOpen}
        title={t('settings.addAiProvider')}
        onClose={() => setAddModalOpen(false)}
        footer={
          <>
            <Button onClick={() => setAddModalOpen(false)} disabled={creatingProvider}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={creatingProvider}
              disabled={!newName.trim()}
              onClick={() => void handleCreateProvider()}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className={styles.fieldGroup}>
          <label htmlFor="provider-name">{t('settings.aiProviderName')}</label>
          <TextField
            value={newName}
            placeholder="Groq, Ollama, Custom OpenAI..."
            ariaLabel={t('settings.aiProviderName')}
            onChange={setNewName}
          />
        </div>
        <div className={styles.fieldGroup}>
          <label htmlFor="provider-base-url">{t('settings.aiProviderBaseUrl')}</label>
          <TextField
            value={newBaseUrl}
            placeholder="https://api.openai.com/v1"
            ariaLabel={t('settings.aiProviderBaseUrl')}
            onChange={setNewBaseUrl}
          />
        </div>
        <div className={styles.fieldGroup}>
          <label htmlFor="provider-api-key">{t('settings.aiProviderApiKey')}</label>
          <SecretField
            value={newApiKey}
            placeholder="sk-..."
            ariaLabel={t('settings.aiProviderApiKey')}
            onChange={setNewApiKey}
          />
        </div>
      </Modal>

      <ConfirmModal
        open={deleteModalOpen}
        title={t('settings.deleteAiProvider')}
        description={t('settings.deleteAiProviderConfirm')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        loading={deletingProvider}
        onConfirm={() => void handleDeleteProvider()}
        onCancel={() => setDeleteModalOpen(false)}
      />
    </>
  )
}
