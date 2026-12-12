/**
 * Orchestrates AI scan requests through ChatGPT or OpenAI-compatible providers.
 */

import { selectPreferredModelId } from '@shared/providers'
import {
  type AiModel,
  type AiProviderConfig,
  type AppSettings,
  DEFAULT_CHATGPT_PROVIDER,
  type ScanMode,
  type ThinkingLevel,
  type VerbosityLevel,
} from '@shared/types'
import type ChatGptService from './ChatGptService'
import type CredentialService from './CredentialService'
import type LoggerService from './LoggerService'
import type OpenAiCompatibleService from './OpenAiCompatibleService'

export interface StreamCallbacks {
  onDelta: (delta: string) => void
  signal: AbortSignal
}

export default class AiProviderService {
  public constructor(
    private readonly chatGpt: ChatGptService,
    private readonly openAiCompatible: OpenAiCompatibleService,
    private readonly credentials: CredentialService,
    private readonly logger: LoggerService,
  ) {}

  /** Resolves the provider selected for scans, falling back to the built-in ChatGPT entry. */
  public getActiveProvider(settings: AppSettings): AiProviderConfig {
    return (
      settings.aiProviders.find((provider) => provider.id === settings.aiProviderId) ??
      settings.aiProviders[0] ??
      DEFAULT_CHATGPT_PROVIDER
    )
  }

  /** Resolves the identifier of the provider used for scans. */
  public getActiveProviderId(settings: AppSettings): string {
    return this.getActiveProvider(settings).id
  }

  /** Resolves the effective system prompt for the scan mode and settings. */
  public resolveSystemPrompt(settings: AppSettings, scanMode: ScanMode): string {
    const presetId =
      scanMode === 'text' ? settings.textSystemPromptPreset : settings.imageSystemPromptPreset
    const custom =
      scanMode === 'text' ? settings.textCustomSystemPrompt : settings.imageCustomSystemPrompt
    if (presetId === 'custom') return custom.trim()
    const preset = settings.systemPrompts.find((p) => p.id === presetId)
    if (preset?.text) return preset.text
    return scanMode === 'text'
      ? 'You are a careful problem solver. Read the selected content, solve accurately, and give the final answer clearly.'
      : 'You are a careful image problem solver. Analyze the selected image area, solve math accurately, interpret charts, diagrams, UI, or other image content when present, and give the key answer concisely and clearly.'
  }

  /** Resolves the current AI model for the active provider and scan mode. */
  public resolveModel(settings: AppSettings, scanMode?: ScanMode): string {
    const provider = this.getActiveProvider(settings)
    const imageModel = settings.useTextModelForImage ? provider.textModel : provider.imageModel
    const primary =
      scanMode === 'text'
        ? provider.textModel
        : scanMode === 'image'
          ? imageModel
          : provider.textModel || imageModel
    const fallback = scanMode === 'image' ? provider.textModel : imageModel
    let model = primary || fallback || ''
    if (model.includes(':::')) {
      model = model.split(':::').pop() || model
    }
    return model.trim()
  }

  /** Resolves a model for a scan, falling back to the loaded provider catalog when unset. */
  public async resolveModelForScan(settings: AppSettings, scanMode: ScanMode): Promise<string> {
    const configured = this.resolveModel(settings, scanMode)
    if (configured) return configured
    const provider = this.getActiveProvider(settings)
    if (provider.type === 'chatgpt') {
      await this.chatGpt.refresh()
      return this.chatGpt.getState().models[0]?.id ?? ''
    }
    const apiKey = await this.credentials.getAiProviderApiKey(provider.id)
    if (!apiKey) return ''
    const models = await this.openAiCompatible.fetchModels({
      providerId: provider.id,
      baseUrl: provider.baseUrl,
      apiKey,
    })
    return selectPreferredModelId(models)
  }

  /** Resolves the current thinking level. */
  public resolveThinkingLevel(settings: AppSettings, scanMode?: ScanMode): string {
    const provider = this.getActiveProvider(settings)
    if (settings.useTextModelForImage) {
      return provider.textThinkingLevel || 'low'
    }
    if (scanMode === 'text') {
      return provider.textThinkingLevel || provider.imageThinkingLevel || 'low'
    }
    if (scanMode === 'image') {
      return provider.imageThinkingLevel || provider.textThinkingLevel || 'low'
    }
    return provider.textThinkingLevel || 'low'
  }

  /** Resolves the response verbosity of the active provider. */
  public resolveVerbosity(settings: AppSettings): VerbosityLevel {
    return this.getActiveProvider(settings).verbosity
  }

  /** Fetches available ChatGPT models. */
  public async fetchModels(): Promise<AiModel[]> {
    await this.chatGpt.refresh()
    return this.chatGpt.getState().models
  }

  /**
   * Streams a text/image scan through the active provider.
   */
  public async streamScan(
    settings: AppSettings,
    scanMode: ScanMode,
    userInput: string,
    imageDataUrl: string | undefined,
    callbacks: StreamCallbacks,
  ): Promise<string> {
    const provider = this.getActiveProvider(settings)
    const systemPrompt = this.resolveSystemPrompt(settings, scanMode)
    const thinkingLevel = this.resolveThinkingLevel(settings, scanMode) || 'low'

    this.logger.info('AiProviderService', 'Starting scan stream', {
      provider: provider.id,
      providerType: provider.type,
      scanMode,
      model: this.resolveModel(settings, scanMode),
      thinkingLevel,
      hasImage: !!imageDataUrl,
    })

    if (provider.type === 'chatgpt') {
      return this.chatGpt.streamScan(
        systemPrompt,
        userInput,
        imageDataUrl ? extractBase64(imageDataUrl) : undefined,
        this.resolveModel(settings, scanMode),
        thinkingLevel as ThinkingLevel,
        provider.verbosity,
        provider.serviceTier,
        callbacks.onDelta,
        callbacks.signal,
      )
    }

    const apiKey = await this.credentials.getAiProviderApiKey(provider.id)
    if (!apiKey) {
      throw new Error(`Configure an API key for ${provider.name} in Settings.`)
    }
    let model = this.resolveModel(settings, scanMode)
    if (!model) {
      const models = await this.openAiCompatible.fetchModels({
        providerId: provider.id,
        baseUrl: provider.baseUrl,
        apiKey,
      })
      model = selectPreferredModelId(models)
    }
    if (!model) {
      throw new Error(`Select a model for ${provider.name} in Settings.`)
    }
    return this.openAiCompatible.streamScan(
      {
        providerId: provider.id,
        baseUrl: provider.baseUrl,
        apiKey,
      },
      {
        systemPrompt,
        userInput,
        imageDataUrl,
        model,
        thinkingLevel,
      },
      callbacks.onDelta,
      callbacks.signal,
    )
  }
}

/** Extracts base64 from a data URL string. */
const extractBase64 = (dataUrl: string): string => {
  const comma = dataUrl.indexOf(',')
  return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
}
