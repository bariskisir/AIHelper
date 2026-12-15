import { SYSTEM_AI_PROVIDER_IDS } from './constants'
import type { AiModel, AiProviderConfig } from './types'

export const DEFAULT_CHATGPT_PROVIDER: AiProviderConfig = {
  id: 'chatgpt',
  name: 'ChatGPT',
  type: 'chatgpt',
  isSystem: true,
  baseUrl: '',
  textModel: '',
  imageModel: '',
  textThinkingLevel: 'low',
  imageThinkingLevel: 'low',
  verbosity: 'low',
  serviceTier: 'normal',
}

export const DEFAULT_AI_PROVIDERS: AiProviderConfig[] = [
  DEFAULT_CHATGPT_PROVIDER,
  {
    id: 'openrouter',
    name: 'OpenRouter',
    type: 'openai',
    isSystem: true,
    baseUrl: 'https://openrouter.ai/api/v1',
    textModel: '',
    imageModel: '',
    textThinkingLevel: 'low',
    imageThinkingLevel: 'low',
    verbosity: 'low',
    serviceTier: 'normal',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    type: 'openai',
    isSystem: true,
    baseUrl: 'https://api.deepseek.com',
    textModel: '',
    imageModel: '',
    textThinkingLevel: 'low',
    imageThinkingLevel: 'low',
    verbosity: 'low',
    serviceTier: 'normal',
  },
]

export const PROVIDER_API_KEY_ENV_VARS: Record<string, string> = {
  deepseek: 'DEEPSEEK_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
}

export const DEFAULT_SYSTEM_PROMPTS = [
  {
    id: 'text-solver',
    name: 'Solver',
    text: 'You are a careful problem solver. Read the selected content, solve accurately, and give the final answer clearly.',
    isBuiltIn: true,
    type: 'text' as const,
  },
  {
    id: 'image-solver',
    name: 'Solver',
    text: 'You are a careful image problem solver. Analyze the selected image area, solve math accurately, interpret charts, diagrams, UI, or other image content when present, and give the key answer concisely and clearly.',
    isBuiltIn: true,
    type: 'image' as const,
  },
]

export const isSystemAiProviderId = (id: string): boolean =>
  (SYSTEM_AI_PROVIDER_IDS as readonly string[]).includes(id)

export const selectPreferredModelId = (models: AiModel[]): string => {
  const sorted = [...models].sort((left, right) =>
    left.displayName.localeCompare(right.displayName),
  )
  for (const keyword of ['mini', 'terra', 'sol']) {
    const match = sorted.find(
      (model) =>
        model.id.toLowerCase().includes(keyword) ||
        model.displayName.toLowerCase().includes(keyword),
    )
    if (match) return match.id
  }
  return sorted[0]?.id ?? ''
}
