import {
  ACCENT_COLORS,
  AI_PROVIDER_TYPES,
  APP_LOCALES,
  LOG_LEVELS,
  NAVBAR_POSITIONS,
  PAGE_ZOOM_LIMITS,
  SERVICE_TIERS,
  SYSTEM_AI_PROVIDER_IDS,
  THEME_MODES,
  THINKING_LEVEL_MAX_LENGTH,
  TIME_FORMATS,
  TRAY_ICON_PRESETS,
  VERBOSITY_LEVELS,
  WINDOW_OPACITY_LIMITS,
} from '@shared/constants'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { DEFAULT_AI_PROVIDERS, DEFAULT_SYSTEM_PROMPTS } from '@shared/providers'
import type { AiProviderConfig, AppSettings, SystemPrompt } from '@shared/types'
import { z } from 'zod'

export const isHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

const systemPromptSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(100),
  text: z.string().max(10_000),
  isBuiltIn: z.boolean(),
  type: z.enum(['text', 'image']).optional(),
})

const thinkingLevelSchema = z.string().trim().min(1).max(THINKING_LEVEL_MAX_LENGTH)

const aiProviderSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[a-z0-9_-]+$/i),
    name: z.string().trim().min(1).max(100),
    type: z.enum(AI_PROVIDER_TYPES),
    isSystem: z.boolean(),
    baseUrl: z.string().trim().max(2_000),
    textModel: z.string().trim().max(200),
    imageModel: z.string().trim().max(200),
    textThinkingLevel: thinkingLevelSchema,
    imageThinkingLevel: thinkingLevelSchema,
    verbosity: z.enum(VERBOSITY_LEVELS),
    serviceTier: z.enum(SERVICE_TIERS),
  })
  .superRefine((provider, context) => {
    if (provider.type !== 'openai') return
    if (!isHttpUrl(provider.baseUrl)) {
      context.addIssue({
        code: 'custom',
        path: ['baseUrl'],
        message: 'OpenAI-type providers require a valid HTTP(S) API URL.',
      })
    }
  })

const settingsFieldsSchema = z.object({
  settingsRevision: z.literal(3),
  uiLanguage: z.enum(APP_LOCALES),
  theme: z.enum(THEME_MODES),
  accentColor: z.enum(ACCENT_COLORS),
  navbarPosition: z.enum(NAVBAR_POSITIONS),
  pageZoom: z.number().min(PAGE_ZOOM_LIMITS.min).max(PAGE_ZOOM_LIMITS.max),
  timeFormat: z.enum(TIME_FORMATS),
  aiProviderId: z.string().trim().min(1).max(100),
  aiProviders: z.array(aiProviderSchema).min(SYSTEM_AI_PROVIDER_IDS.length).max(50),
  useTextModelForImage: z.boolean(),
  textSystemPromptPreset: z.string().max(100),
  imageSystemPromptPreset: z.string().max(100),
  systemPrompts: z.array(systemPromptSchema).max(100),
  alwaysOnTop: z.boolean(),
  contentProtection: z.boolean(),
  windowOpacity: z.number().min(WINDOW_OPACITY_LIMITS.min).max(WINDOW_OPACITY_LIMITS.max),
  trayIcon: z.enum(TRAY_ICON_PRESETS),
  showTaskbar: z.boolean(),
  showTrayIcon: z.boolean(),
  minimizeToTrayOnClose: z.boolean(),
  startMinimized: z.boolean(),
  autoUpdate: z.boolean(),
  unattendedUpdates: z.boolean(),
  telemetryEnabled: z.boolean(),
  logLevel: z.enum(LOG_LEVELS),
})

export const settingsSchema = settingsFieldsSchema.superRefine((settings, context) => {
  const providerIds = settings.aiProviders.map((provider) => provider.id)
  if (new Set(providerIds).size !== providerIds.length) {
    context.addIssue({
      code: 'custom',
      path: ['aiProviders'],
      message: 'AI provider IDs must be unique.',
    })
  }
  for (const preset of DEFAULT_AI_PROVIDERS) {
    const provider = settings.aiProviders.find((candidate) => candidate.id === preset.id)
    if (!provider?.isSystem || provider.type !== preset.type) {
      context.addIssue({
        code: 'custom',
        path: ['aiProviders'],
        message: `The system AI provider "${preset.id}" cannot be removed or changed.`,
      })
      continue
    }
    if (provider.baseUrl !== preset.baseUrl) {
      context.addIssue({
        code: 'custom',
        path: ['aiProviders'],
        message: `The system AI provider "${preset.id}" base URL cannot be changed.`,
      })
    }
  }
  if (
    settings.aiProviders.some(
      (provider) =>
        provider.isSystem && !(SYSTEM_AI_PROVIDER_IDS as readonly string[]).includes(provider.id),
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['aiProviders'],
      message: 'Only built-in AI providers can be marked as system providers.',
    })
  }
  if (
    settings.aiProviders
      .filter((provider) => !provider.isSystem)
      .some((provider) => provider.type !== 'openai')
  ) {
    context.addIssue({
      code: 'custom',
      path: ['aiProviders'],
      message: 'Custom providers must use the OpenAI type.',
    })
  }
  if (!providerIds.includes(settings.aiProviderId)) {
    context.addIssue({
      code: 'custom',
      path: ['aiProviderId'],
      message: 'The selected AI provider must exist.',
    })
  }
  if (settings.minimizeToTrayOnClose && !settings.showTrayIcon) {
    context.addIssue({
      code: 'custom',
      path: ['minimizeToTrayOnClose'],
      message: 'Minimize to tray requires the tray icon to be enabled.',
    })
  }
  if (settings.startMinimized && !settings.showTrayIcon) {
    context.addIssue({
      code: 'custom',
      path: ['startMinimized'],
      message: 'Starting minimized requires the tray icon to be enabled.',
    })
  }
  const presetIds = settings.systemPrompts.map((prompt) => prompt.id)
  if (new Set(presetIds).size !== presetIds.length) {
    context.addIssue({
      code: 'custom',
      path: ['systemPrompts'],
      message: 'System prompt IDs must be unique.',
    })
  }
})

export const settingsPatchSchema = settingsFieldsSchema
  .omit({ settingsRevision: true })
  .partial()
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, 'At least one setting must be provided.')

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const firstString = (...values: unknown[]): string => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value
  }
  return ''
}

const enumValue = <T extends readonly string[]>(
  values: T,
  value: unknown,
  fallback: T[number],
): T[number] => ((values as readonly unknown[]).includes(value) ? (value as T[number]) : fallback)

const thinkingLevelValue = (value: unknown, fallback: string): string => {
  if (typeof value !== 'string') return fallback
  const candidate = value.trim()
  return candidate && candidate.length <= THINKING_LEVEL_MAX_LENGTH ? candidate : fallback
}

const normalizeLegacyThinking = (record: Record<string, unknown>): Record<string, unknown> => {
  if (record.thinkingVariant === undefined) return record
  return {
    ...record,
    ...(record.textThinkingLevel === undefined
      ? { textThinkingLevel: record.thinkingVariant }
      : {}),
    ...(record.imageThinkingLevel === undefined
      ? { imageThinkingLevel: record.thinkingVariant }
      : {}),
  }
}

const normalizeProviderRecord = (
  record: Record<string, unknown>,
  preset: AiProviderConfig | undefined,
): AiProviderConfig | null => {
  const id = preset?.id ?? firstString(record.id)
  const name = firstString(record.name, preset?.name) || id
  if (!id || !name) return null
  const candidate: AiProviderConfig = {
    id,
    name,
    type: preset?.type ?? (record.type === 'chatgpt' ? 'chatgpt' : 'openai'),
    isSystem: Boolean(preset),
    baseUrl: preset?.baseUrl ?? firstString(record.baseUrl),
    textModel: firstString(record.textModel, record.model, preset?.textModel),
    imageModel: firstString(record.imageModel, record.model, preset?.imageModel),
    textThinkingLevel: thinkingLevelValue(
      record.textThinkingLevel ?? record.thinkingVariant,
      preset?.textThinkingLevel ?? DEFAULT_SETTINGS.aiProviders[0]?.textThinkingLevel ?? 'low',
    ),
    imageThinkingLevel: thinkingLevelValue(
      record.imageThinkingLevel ?? record.thinkingVariant,
      preset?.imageThinkingLevel ?? DEFAULT_SETTINGS.aiProviders[0]?.imageThinkingLevel ?? 'low',
    ),
    verbosity: enumValue(VERBOSITY_LEVELS, record.verbosity, preset?.verbosity ?? 'low'),
    serviceTier: enumValue(SERVICE_TIERS, record.serviceTier, preset?.serviceTier ?? 'normal'),
  }
  return aiProviderSchema.safeParse(candidate).success ? candidate : null
}

const migrateAiProviders = (persisted: Record<string, unknown>): AiProviderConfig[] => {
  const stored = Array.isArray(persisted.aiProviders)
    ? persisted.aiProviders.flatMap((item) => {
        const record = asRecord(item)
        return record ? [record] : []
      })
    : []
  const legacyChatGpt: Partial<AiProviderConfig> = {
    textModel: firstString(persisted.textModel, persisted.chatGptModel),
    imageModel: firstString(persisted.imageModel, persisted.chatGptModel),
    textThinkingLevel: thinkingLevelValue(
      persisted.textThinkingLevel ?? persisted.chatGptThinkingLevel,
      'low',
    ),
    imageThinkingLevel: thinkingLevelValue(
      persisted.imageThinkingLevel ?? persisted.chatGptThinkingLevel,
      'low',
    ),
    verbosity: enumValue(VERBOSITY_LEVELS, persisted.chatGptVerbosity, 'low'),
    serviceTier: enumValue(SERVICE_TIERS, persisted.chatGptServiceTier, 'normal'),
  }
  const system = DEFAULT_AI_PROVIDERS.map((preset): AiProviderConfig => {
    const existing = stored.find((item) => item.id === preset.id)
    const migrated = normalizeProviderRecord(
      {
        ...preset,
        ...(preset.id === 'chatgpt' ? legacyChatGpt : {}),
        ...(existing ? normalizeLegacyThinking(existing) : {}),
      },
      preset,
    )
    return migrated ?? { ...preset }
  })
  const seen = new Set(system.map((provider) => provider.id))
  const custom: AiProviderConfig[] = []
  for (const item of stored) {
    const id = firstString(item.id)
    if (!id || seen.has(id) || item.type !== 'openai') continue
    const provider = normalizeProviderRecord(normalizeLegacyThinking(item), undefined)
    if (!provider) continue
    seen.add(provider.id)
    custom.push(provider)
  }
  return [...system, ...custom]
}

const migrateSystemPrompts = (persisted: Record<string, unknown>): SystemPrompt[] => {
  const stored = Array.isArray(persisted.systemPrompts)
    ? persisted.systemPrompts.flatMap((item) => {
        const record = asRecord(item)
        return record ? [record] : []
      })
    : []
  const builtIns = DEFAULT_SYSTEM_PROMPTS.map((preset) => {
    const existing = stored.find((item) => item.id === preset.id)
    const candidate = {
      ...preset,
      ...(existing ?? {}),
      id: preset.id,
      isBuiltIn: true,
      type: preset.type,
    }
    return systemPromptSchema.safeParse(candidate).success
      ? (candidate as SystemPrompt)
      : { ...preset }
  })
  const seen = new Set(builtIns.map((prompt) => prompt.id))
  const custom: SystemPrompt[] = []
  for (const item of stored) {
    const id = firstString(item.id)
    if (!id || seen.has(id)) continue
    const candidate = {
      id,
      name: firstString(item.name) || id,
      text: typeof item.text === 'string' ? item.text.slice(0, 10_000) : '',
      isBuiltIn: false,
      ...(item.type === 'text' || item.type === 'image' ? { type: item.type } : {}),
    }
    const parsed = systemPromptSchema.safeParse(candidate)
    if (!parsed.success) continue
    seen.add(id)
    custom.push(parsed.data)
  }
  return [...builtIns, ...custom]
}

const validPresetId = (value: unknown, prompts: SystemPrompt[], type: 'text' | 'image'): string => {
  if (typeof value === 'string' && prompts.some((p) => p.id === value)) {
    return value
  }
  return type === 'text' ? 'text-solver' : 'image-solver'
}

export const parsePersistedSettings = (input: unknown): AppSettings => {
  const persisted = asRecord(input)
  if (!persisted) return structuredClone(DEFAULT_SETTINGS)
  if (
    persisted.settingsRevision !== undefined &&
    (typeof persisted.settingsRevision !== 'number' || persisted.settingsRevision > 3)
  ) {
    return structuredClone(DEFAULT_SETTINGS)
  }

  const aiProviders = migrateAiProviders(persisted)
  const systemPrompts = migrateSystemPrompts(persisted)
  const persistedProviderId =
    typeof persisted.aiProviderId === 'string' ? persisted.aiProviderId : ''
  const candidate = {
    ...structuredClone(DEFAULT_SETTINGS),
    ...persisted,
    settingsRevision: 3 as const,
    aiProviders,
    aiProviderId: aiProviders.some((provider) => provider.id === persistedProviderId)
      ? persistedProviderId
      : DEFAULT_SETTINGS.aiProviderId,
    systemPrompts,
    textSystemPromptPreset: validPresetId(persisted.textSystemPromptPreset, systemPrompts, 'text'),
    imageSystemPromptPreset: validPresetId(
      persisted.imageSystemPromptPreset,
      systemPrompts,
      'image',
    ),
  }
  const parsed = settingsSchema.safeParse(candidate)
  if (parsed.success) return parsed.data

  return settingsSchema.parse({
    ...structuredClone(DEFAULT_SETTINGS),
    uiLanguage: (APP_LOCALES as readonly unknown[]).includes(candidate.uiLanguage)
      ? candidate.uiLanguage
      : DEFAULT_SETTINGS.uiLanguage,
    theme: (THEME_MODES as readonly unknown[]).includes(candidate.theme)
      ? candidate.theme
      : DEFAULT_SETTINGS.theme,
    accentColor: (ACCENT_COLORS as readonly unknown[]).includes(candidate.accentColor)
      ? candidate.accentColor
      : DEFAULT_SETTINGS.accentColor,
    aiProviders,
    aiProviderId: DEFAULT_SETTINGS.aiProviderId,
    systemPrompts,
  })
}
