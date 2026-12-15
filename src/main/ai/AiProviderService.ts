import { DEFAULT_CHATGPT_PROVIDER, selectPreferredModelId } from '@shared/providers'
import type {
  AiModel,
  AiProviderConfig,
  AppSettings,
  ScanMode,
  ThinkingLevel,
  VerbosityLevel,
} from '@shared/types'
import type { AppLogger } from '../logging/Logger'
import type { CredentialStore } from '../credentials/CredentialStore'
import type { ChatGptService } from './ChatGptService'
import type { OpenAiCompatibleService } from './OpenAiCompatibleService'

export interface StreamCallbacks {
  onDelta: (delta: string) => void
  signal: AbortSignal
}

export class AiProviderService {
  public constructor(
    private readonly chatGpt: ChatGptService,
    private readonly openAiCompatible: OpenAiCompatibleService,
    private readonly credentials: CredentialStore,
    private readonly logger: AppLogger,
  ) {}

  public getActiveProvider(settings: AppSettings): AiProviderConfig {
    return (
      settings.aiProviders.find((provider) => provider.id === settings.aiProviderId) ??
      settings.aiProviders[0] ??
      DEFAULT_CHATGPT_PROVIDER
    )
  }

  public getActiveProviderId(settings: AppSettings): string {
    return this.getActiveProvider(settings).id
  }

  public resolveSystemPrompt(settings: AppSettings, scanMode: ScanMode): string {
    const presetId =
      scanMode === 'text' ? settings.textSystemPromptPreset : settings.imageSystemPromptPreset
    const preset = settings.systemPrompts.find((prompt) => prompt.id === presetId)
    if (preset?.text) return preset.text
    return scanMode === 'text'
      ? 'You are a careful problem solver. Read the selected content, solve accurately, and give the final answer clearly.'
      : 'You are a careful image problem solver. Analyze the selected image area, solve math accurately, interpret charts, diagrams, UI, or other image content when present, and give the key answer concisely and clearly.'
  }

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

  public async resolveModelForScan(settings: AppSettings, scanMode: ScanMode): Promise<string> {
    const configured = this.resolveModel(settings, scanMode)
    if (configured) return configured
    const provider = this.getActiveProvider(settings)
    if (provider.type === 'chatgpt') {
      await this.chatGpt.refresh()
      const models = this.chatGpt.getState().models
      const preferred = models.find((model) => model.isDefault) ?? models[0]
      return preferred?.id ?? ''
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

  public resolveVerbosity(settings: AppSettings): VerbosityLevel {
    return this.getActiveProvider(settings).verbosity
  }

  public async fetchModels(): Promise<AiModel[]> {
    await this.chatGpt.refresh()
    return this.chatGpt.getState().models
  }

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
      hasImage: Boolean(imageDataUrl),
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

const extractBase64 = (dataUrl: string): string => {
  const comma = dataUrl.indexOf(',')
  return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
}
