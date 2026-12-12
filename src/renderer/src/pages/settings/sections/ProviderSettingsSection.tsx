/**
 * Renders AI provider selection, ChatGPT account configuration, OpenAI-compatible provider
 * credentials, and per-scan-mode model preferences.
 */

import { useSettingsActions } from '@renderer/hooks/useSettingsActions'
import { useAppDispatch, useAppSelector } from '@renderer/store'
import { setChatGptState } from '@renderer/store/appSlice'
import { selectPreferredModelId } from '@shared/providers'
import {
  type AiModel,
  type AiProviderConfig,
  type AppSettingsPatch,
  DEFAULT_CHATGPT_PROVIDER,
  SERVICE_TIERS,
  type ServiceTier,
  THINKING_LEVELS,
  type ThinkingLevel,
  VERBOSITY_LEVELS,
  type VerbosityLevel,
} from '@shared/types'
import { Button, Input, Modal, Popconfirm, Select, Switch, Tag } from 'antd'
import { LogIn, LogOut, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import SettingLabel from '../components/SettingLabel'
import styles from '../SettingsPage.module.scss'

const usageColor = (percent: number): string => {
  if (percent >= 95) return '#F44336'
  if (percent >= 80) return '#FF9800'
  if (percent >= 50) return '#FFC107'
  return '#4CAF50'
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

const formatBalance = (balances: { amount: number; units: string }[], locale: string): string => {
  if (balances.length === 0) return ''
  return balances
    .map(({ amount, units }) => {
      try {
        return new Intl.NumberFormat(locale, {
          style: 'currency',
          currency: units,
        }).format(amount)
      } catch {
        return `${amount.toLocaleString(locale)} ${units}`
      }
    })
    .join(' / ')
}

/** Formats optional per-million token pricing for the second line of a model option. */
const formatModelPricing = (model: AiModel, locale: string): string => {
  const pricing = model.pricing
  if (!pricing) return model.description || model.id
  const formatAmount = (amount: number): string =>
    `$${amount.toLocaleString(locale, { maximumFractionDigits: 6 })}`
  const amounts = [
    pricing.prompt === null ? null : formatAmount(pricing.prompt),
    pricing.completion === null ? null : formatAmount(pricing.completion),
  ].filter((amount): amount is string => amount !== null)
  if (amounts.length === 0) return model.description || model.id
  return `${[...new Set(amounts)].join(' – ')} / 1M tokens`
}

const ProviderSettingsSection = (): React.JSX.Element => {
  const dispatch = useAppDispatch()
  const settings = useAppSelector((state) => state.app.settings)
  const chatGpt = useAppSelector((state) => state.app.chatGpt)
  const openAiProviders = useAppSelector((state) => state.app.openAiProviders)
  const aiProviderKeys = useAppSelector((state) => state.app.aiProviderKeys)
  const actions = useSettingsActions()
  const { t } = useTranslation()

  const activeProvider = useMemo(
    () =>
      settings.aiProviders.find((provider) => provider.id === settings.aiProviderId) ??
      settings.aiProviders[0] ??
      DEFAULT_CHATGPT_PROVIDER,
    [settings.aiProviders, settings.aiProviderId],
  )
  const isChatGptType = activeProvider.type === 'chatgpt'
  const isOpenAiType = activeProvider.type === 'openai'
  const openAiState = openAiProviders[activeProvider.id]
  const hasOpenAiKey = Boolean(aiProviderKeys[activeProvider.id])

  const [refreshingChatGpt, setRefreshingChatGpt] = useState(false)
  const [refreshingOpenAi, setRefreshingOpenAi] = useState(false)
  const [savingOpenAiKey, setSavingOpenAiKey] = useState(false)
  const [openAiApiKeyInput, setOpenAiApiKeyInput] = useState('')
  const [baseUrlInput, setBaseUrlInput] = useState(activeProvider.baseUrl)
  const [addModalOpen, setAddModalOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [newBaseUrl, setNewBaseUrl] = useState('https://api.openai.com/v1')
  const [newApiKey, setNewApiKey] = useState('')
  const [creatingProvider, setCreatingProvider] = useState(false)
  const autoRefreshed = useRef<Record<string, boolean>>({})

  const signedIn = chatGpt.status === 'signed-in'
  const models = isChatGptType ? chatGpt.models : (openAiState?.models ?? [])
  const balanceText = formatBalance(openAiState?.balance ?? [], settings.uiLanguage)

  const save = useCallback(
    async (patch: AppSettingsPatch) => {
      await actions.saveSettings(patch)
    },
    [actions],
  )

  /** Builds a settings patch that updates only the active provider. */
  const providerPatch = useCallback(
    (patch: Partial<AiProviderConfig>): AppSettingsPatch => ({
      aiProviders: settings.aiProviders.map((provider) =>
        provider.id === activeProvider.id ? { ...provider, ...patch } : provider,
      ),
    }),
    [activeProvider.id, settings.aiProviders],
  )

  useEffect(() => {
    setBaseUrlInput(activeProvider.baseUrl)
  }, [activeProvider.baseUrl])

  // Load the API key only while an OpenAI-compatible provider is active.
  useEffect(() => {
    let active = true
    if (isOpenAiType && hasOpenAiKey) {
      window.app
        .getAiProviderApiKey(activeProvider.id)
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

  /** Picks a default model for scan modes that do not have one yet. */
  const applyDefaultModels = useCallback(
    async (catalog: AiModel[]) => {
      const preferred = selectPreferredModelId(catalog)
      if (!preferred) return
      const ids = new Set(catalog.map((model) => model.id))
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
        await save(providerPatch(patch))
      }
    },
    [
      activeProvider.imageModel,
      activeProvider.textModel,
      providerPatch,
      save,
      settings.useTextModelForImage,
    ],
  )

  const refreshChatGptModels = useCallback(async () => {
    setRefreshingChatGpt(true)
    try {
      const state = await window.app.refreshChatGpt()
      dispatch(setChatGptState(state))
      if (state.models.length > 0) await applyDefaultModels(state.models)
    } catch {
      /* the renderer already reports provider failures */
    } finally {
      setRefreshingChatGpt(false)
    }
  }, [applyDefaultModels, dispatch])

  const refreshOpenAiModels = useCallback(async () => {
    setRefreshingOpenAi(true)
    try {
      const state = await actions.refreshAiProvider(activeProvider.id)
      if (state?.models.length) await applyDefaultModels(state.models)
    } finally {
      setRefreshingOpenAi(false)
    }
  }, [actions, activeProvider.id, applyDefaultModels])

  // Fetch OpenAI provider models once per provider when a key is available.
  useEffect(() => {
    if (isOpenAiType && hasOpenAiKey && !openAiState && !autoRefreshed.current[activeProvider.id]) {
      autoRefreshed.current[activeProvider.id] = true
      void refreshOpenAiModels()
    }
  }, [activeProvider.id, hasOpenAiKey, isOpenAiType, openAiState, refreshOpenAiModels])

  // Fetch ChatGPT models once when the built-in provider is active and signed in.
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

  // Keep ChatGPT scan-mode models aligned with the loaded catalog.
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
      void save(providerPatch(patch))
    }
  }, [
    activeProvider.imageModel,
    activeProvider.textModel,
    chatGpt.models,
    isChatGptType,
    providerPatch,
    save,
    signedIn,
  ])

  const handleModelChange = useCallback(
    (mode: 'text' | 'image', modelId: string) => {
      if (!modelId) return
      const selected = models.find((model) => model.id === modelId)
      const patch: Partial<AiProviderConfig> =
        mode === 'text' ? { textModel: modelId } : { imageModel: modelId }
      if (mode === 'text' && settings.useTextModelForImage) {
        patch.imageModel = modelId
      }
      if (selected?.thinkingVariants?.length) {
        const current =
          mode === 'text' ? activeProvider.textThinkingLevel : activeProvider.imageThinkingLevel
        if (!selected.thinkingVariants.some((variant) => variant.value === current)) {
          const firstVariant = selected.thinkingVariants[0]?.value as ThinkingLevel | undefined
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
      void save(providerPatch(patch))
    },
    [
      activeProvider.imageThinkingLevel,
      activeProvider.textThinkingLevel,
      models,
      providerPatch,
      save,
      settings.useTextModelForImage,
    ],
  )

  const handleThinkingChange = useCallback(
    (mode: 'text' | 'image', level: ThinkingLevel) => {
      const patch: Partial<AiProviderConfig> =
        mode === 'text'
          ? {
              textThinkingLevel: level,
              ...(settings.useTextModelForImage ? { imageThinkingLevel: level } : {}),
            }
          : { imageThinkingLevel: level }
      void save(providerPatch(patch))
    },
    [providerPatch, save, settings.useTextModelForImage],
  )

  /** Reuses the text model for images and keeps stored image models in sync when enabled. */
  const handleUseTextModelForImageChange = useCallback(
    (enabled: boolean) => {
      const aiProviders = enabled
        ? settings.aiProviders.map((provider) => ({
            ...provider,
            imageModel: provider.textModel,
            imageThinkingLevel: provider.textThinkingLevel,
          }))
        : settings.aiProviders
      void save({ useTextModelForImage: enabled, aiProviders })
    },
    [save, settings.aiProviders],
  )

  const handleSaveOpenAiKey = useCallback(async () => {
    const apiKey = openAiApiKeyInput.trim()
    if (!apiKey) return
    setSavingOpenAiKey(true)
    try {
      const state = await actions.saveAiProviderApiKey(activeProvider.id, apiKey)
      if (state?.models.length) await applyDefaultModels(state.models)
    } finally {
      setSavingOpenAiKey(false)
    }
  }, [actions, activeProvider.id, applyDefaultModels, openAiApiKeyInput])

  const handleDeleteOpenAiKey = useCallback(async () => {
    await actions.deleteAiProviderApiKey(activeProvider.id)
    setOpenAiApiKeyInput('')
  }, [actions, activeProvider.id])

  const handleBaseUrlCommit = useCallback(() => {
    const baseUrl = baseUrlInput.trim()
    if (!baseUrl || baseUrl === activeProvider.baseUrl) return
    void save(providerPatch({ baseUrl }))
  }, [activeProvider.baseUrl, baseUrlInput, providerPatch, save])

  const handleCreateProvider = useCallback(async () => {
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
      await actions.saveSettings({ aiProviders: nextProviders, aiProviderId: newId })
      if (newApiKey.trim()) {
        const state = await actions.saveAiProviderApiKey(newId, newApiKey.trim())
        const preferred = state?.models.length ? selectPreferredModelId(state.models) : ''
        if (preferred) {
          await actions.saveSettings({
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
  }, [actions, newApiKey, newBaseUrl, newName, settings.aiProviders])

  const providerOptions = useMemo(
    () =>
      settings.aiProviders.map((provider) => ({
        value: provider.id,
        searchText: `${provider.name} ${provider.type} ${provider.id}`,
        label: (
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <span>{provider.name}</span>
            <Tag
              color={provider.type === 'chatgpt' ? 'blue' : 'green'}
              style={{ marginInlineEnd: 0 }}
            >
              {provider.type === 'chatgpt' ? 'ChatGPT' : 'OpenAI'}
            </Tag>
          </span>
        ),
      })),
    [settings.aiProviders],
  )

  const modelOptions = useMemo(
    () =>
      models.map((model) => ({
        value: model.id,
        searchText: `${model.displayName || model.id} ${model.id}`,
        label: (
          <span className={styles.modelOption}>
            <span className={styles.modelOptionName}>{model.displayName || model.id}</span>
            <span className={styles.modelOptionPrice}>
              {formatModelPricing(model, settings.uiLanguage)}
            </span>
          </span>
        ),
      })),
    [models, settings.uiLanguage],
  )

  /** Renders the model and thinking controls for one scan mode. */
  const renderModelControls = (mode: 'text' | 'image') => {
    const imageFollowsText = mode === 'image' && settings.useTextModelForImage
    const value =
      mode === 'text' || imageFollowsText ? activeProvider.textModel : activeProvider.imageModel
    const thinkingLevel =
      mode === 'text' ? activeProvider.textThinkingLevel : activeProvider.imageThinkingLevel
    const selectedModel = models.find((model) => model.id === value)
    const thinkingOptions =
      selectedModel && selectedModel.thinkingVariants.length > 0
        ? selectedModel.thinkingVariants.map((variant) => ({
            value: variant.value,
            label: variant.value,
          }))
        : THINKING_LEVELS.map((level) => ({
            value: level,
            label: t(`settings.thinkingLevels.${level}`),
          }))

    return (
      <>
        <Row
          label={mode === 'text' ? t('settings.textModel') : t('settings.imageModel')}
          desc={
            imageFollowsText
              ? t('settings.useTextModelForImageDescription')
              : mode === 'text'
                ? t('settings.textModelDescription')
                : t('settings.imageModelDescription')
          }
        >
          <Select
            className={`${styles.modelSelect ?? ''} ${styles.modelRowSelect ?? ''}`}
            showSearch
            value={value || undefined}
            options={modelOptions}
            optionFilterProp="searchText"
            notFoundContent={t('settings.noModels')}
            placeholder={models.length > 0 ? t('settings.model') : t('settings.noModels')}
            disabled={models.length === 0 || imageFollowsText}
            onChange={(modelId) => handleModelChange(mode, modelId ?? '')}
          />
        </Row>
        <Row label={t('settings.thinkingLevel')} desc={t('settings.thinkingLevelDescription')}>
          <Select
            className={styles.selectW200 ?? ''}
            value={thinkingLevel}
            options={thinkingOptions}
            disabled={imageFollowsText}
            onChange={(level) => handleThinkingChange(mode, (level ?? 'low') as ThinkingLevel)}
          />
        </Row>
      </>
    )
  }

  return (
    <div className={styles.settingContainer}>
      <h2 className={styles.groupTitle}>{t('settings.aiService')}</h2>
      <section className={styles.settingGroup}>
        <div className={styles.settingRow}>
          <SettingLabel
            title={t('settings.aiProvider')}
            description={t('settings.aiProviderDescription')}
          />
          <div className={styles.settingControl}>
            <Select
              className={styles.wideControl ?? ''}
              showSearch
              value={activeProvider.id}
              options={providerOptions}
              optionFilterProp="searchText"
              onChange={(providerId) => void save({ aiProviderId: providerId })}
            />
            <Button type="dashed" icon={<Plus size={14} />} onClick={() => setAddModalOpen(true)}>
              {t('settings.addAiProvider')}
            </Button>
            {!activeProvider.isSystem && (
              <Popconfirm
                title={t('settings.deleteAiProviderConfirm')}
                onConfirm={() => void actions.deleteAiProvider(activeProvider.id)}
                okText={t('common.delete')}
                cancelText={t('common.cancel')}
              >
                <Button danger icon={<Trash2 size={14} />} />
              </Popconfirm>
            )}
          </div>
        </div>
        <Row
          label={t('settings.useTextModelForImage')}
          desc={t('settings.useTextModelForImageDescription')}
        >
          <Switch
            checked={settings.useTextModelForImage}
            onChange={handleUseTextModelForImageChange}
          />
        </Row>
      </section>

      {isChatGptType && (
        <>
          <h2 className={styles.groupTitle}>{activeProvider.name}</h2>
          <section className={styles.settingGroup}>
            <div className={styles.settingRow}>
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
              <div className={styles.settingControl}>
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
                      danger
                      icon={<LogOut size={14} />}
                      onClick={() =>
                        void window.app
                          .signOutChatGpt()
                          .then((state) => dispatch(setChatGptState(state)))
                      }
                    >
                      {t('settings.signOut')}
                    </Button>
                  </>
                ) : (
                  <Button
                    type="primary"
                    loading={chatGpt.status === 'signing-in'}
                    icon={<LogIn size={14} />}
                    onClick={() => void window.app.signInChatGpt()}
                  >
                    {t('settings.signIn')}
                  </Button>
                )}
              </div>
            </div>

            {signedIn &&
              chatGpt.usageWindows.length > 0 &&
              chatGpt.usageWindows.map((window) => (
                <div className={styles.settingRow} key={window.label}>
                  <SettingLabel
                    title={
                      window.label === 'Session'
                        ? t('usage.session')
                        : window.label === 'Weekly'
                          ? t('usage.weekly')
                          : window.label
                    }
                    description=""
                  />
                  <div className={`${styles.settingControl} ${styles.rowControl}`}>
                    <div className={styles.usageBar}>
                      <div
                        style={{
                          height: 6,
                          borderRadius: 3,
                          background: 'var(--color-border)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            height: '100%',
                            width: `${window.percent}%`,
                            borderRadius: 3,
                            background: usageColor(window.percent),
                            transition: 'width 0.3s',
                          }}
                        />
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          color: 'var(--color-text-3)',
                          marginTop: 2,
                        }}
                      >
                        <span>
                          {window.percent}% {t('usage.used')}
                        </span>
                        {window.resetAt > 0 && (
                          <span style={{ float: 'right' }}>
                            {t('usage.resetsIn')} {formatRemaining(window.resetAt)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}

            {signedIn && (
              <>
                {renderModelControls('text')}
                {renderModelControls('image')}
                <Row label={t('settings.verbosity')} desc={t('settings.verbosityDescription')}>
                  <Select
                    className={styles.selectW200 ?? ''}
                    value={activeProvider.verbosity}
                    options={VERBOSITY_LEVELS.map((value) => ({ value, label: value }))}
                    onChange={(value: VerbosityLevel) =>
                      void save(providerPatch({ verbosity: value }))
                    }
                  />
                </Row>
                <Row label={t('settings.serviceTier')} desc={t('settings.serviceTierDescription')}>
                  <Select
                    className={styles.selectW200 ?? ''}
                    value={activeProvider.serviceTier}
                    options={SERVICE_TIERS.map((value) => ({ value, label: value }))}
                    onChange={(value: ServiceTier) =>
                      void save(providerPatch({ serviceTier: value }))
                    }
                  />
                </Row>
              </>
            )}
          </section>
        </>
      )}

      {isOpenAiType && (
        <>
          <h2 className={styles.groupTitle}>{activeProvider.name}</h2>
          <section className={styles.settingGroup}>
            <Row
              label={t('settings.aiProviderBaseUrl')}
              desc={t('settings.aiProviderBaseUrlDescription')}
            >
              <Input
                className={styles.apiHostInput ?? ''}
                value={baseUrlInput}
                placeholder="https://api.openai.com/v1"
                onChange={(event) => setBaseUrlInput(event.target.value)}
                onBlur={handleBaseUrlCommit}
                onPressEnter={handleBaseUrlCommit}
              />
            </Row>

            <div className={styles.settingRow}>
              <SettingLabel
                title={t('settings.aiProviderApiKey')}
                description={
                  hasOpenAiKey ? t('settings.apiKeyConnected') : t('settings.apiKeyMissing')
                }
              />
              <div className={styles.settingControl}>
                <Input.Password
                  className={styles.apiKeyInput ?? ''}
                  value={openAiApiKeyInput}
                  placeholder="sk-..."
                  onChange={(event) => setOpenAiApiKeyInput(event.target.value)}
                />
                <Button
                  type="primary"
                  loading={savingOpenAiKey}
                  disabled={!openAiApiKeyInput.trim()}
                  onClick={() => void handleSaveOpenAiKey()}
                >
                  {t('common.save')}
                </Button>
                {hasOpenAiKey && (
                  <>
                    <Button
                      loading={refreshingOpenAi}
                      icon={<RefreshCw size={14} />}
                      onClick={() => void refreshOpenAiModels()}
                    >
                      {t('settings.refresh')}
                    </Button>
                    <Button
                      danger
                      icon={<Trash2 size={14} />}
                      onClick={() => void handleDeleteOpenAiKey()}
                    />
                  </>
                )}
              </div>
            </div>

            {balanceText && (
              <div className={styles.settingRow}>
                <SettingLabel
                  title={t('settings.aiProviderBalance')}
                  description={t('settings.aiProviderBalanceDescription')}
                />
                <strong className={styles.balanceValue}>{balanceText}</strong>
              </div>
            )}

            {renderModelControls('text')}
            {renderModelControls('image')}

            <Row label={t('settings.verbosity')} desc={t('settings.verbosityDescription')}>
              <Select
                className={styles.selectW200 ?? ''}
                value={activeProvider.verbosity}
                options={VERBOSITY_LEVELS.map((value) => ({ value, label: value }))}
                onChange={(value: VerbosityLevel) => void save(providerPatch({ verbosity: value }))}
              />
            </Row>

            {models.length === 0 && (
              <div className={styles.settingRow}>
                <SettingLabel
                  title={t('settings.noModels')}
                  description={t('settings.noModelsDescription')}
                />
                <div className={styles.settingControl}>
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
          </section>
        </>
      )}

      <Modal
        title={t('settings.addAiProvider')}
        open={addModalOpen}
        onCancel={() => setAddModalOpen(false)}
        onOk={() => void handleCreateProvider()}
        confirmLoading={creatingProvider}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
      >
        <div className={styles.providerModalBody}>
          <div>
            <div style={{ marginBottom: 6, fontWeight: 500 }}>{t('settings.aiProviderName')}</div>
            <Input
              value={newName}
              placeholder="Groq, Ollama, Custom OpenAI..."
              onChange={(event) => setNewName(event.target.value)}
            />
          </div>
          <div>
            <div style={{ marginBottom: 6, fontWeight: 500 }}>
              {t('settings.aiProviderBaseUrl')}
            </div>
            <Input
              value={newBaseUrl}
              placeholder="https://api.openai.com/v1"
              onChange={(event) => setNewBaseUrl(event.target.value)}
            />
          </div>
          <div>
            <div style={{ marginBottom: 6, fontWeight: 500 }}>{t('settings.aiProviderApiKey')}</div>
            <Input.Password
              value={newApiKey}
              placeholder="sk-..."
              onChange={(event) => setNewApiKey(event.target.value)}
            />
          </div>
        </div>
      </Modal>
    </div>
  )
}

/** Reusable setting row with label and control. */
const Row = ({
  label,
  desc,
  children,
}: {
  label: string
  desc: string
  children: React.ReactNode
}) => (
  <div className={styles.settingRow}>
    <SettingLabel title={label} description={desc} />
    <div className={`${styles.settingControl} ${styles.rowControl}`}>{children}</div>
  </div>
)

export default ProviderSettingsSection
