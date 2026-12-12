/**
 * Centralizes persisted and IPC settings validation for AIHelper.
 */

import {
  AI_PROVIDER_TYPES,
  APP_LOCALES,
  type AiProviderConfig,
  type AppSettings,
  DEFAULT_AI_PROVIDERS,
  DEFAULT_SETTINGS,
  LOG_LEVELS,
  NAVBAR_POSITIONS,
  PAGE_ZOOM_LIMITS,
  SERVICE_TIERS,
  SYSTEM_AI_PROVIDER_IDS,
  THEME_MODES,
  THINKING_LEVELS,
  TIME_FORMATS,
  TRAY_ICON_PRESETS,
  VERBOSITY_LEVELS,
  WINDOW_OPACITY_LIMITS,
} from '@shared/types'
import { z } from 'zod'

/** Returns true for absolute HTTP(S) URLs. */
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

/** Validates one AI provider; OpenAI-type providers require an HTTP(S) base URL. */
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
    textThinkingLevel: z.enum(THINKING_LEVELS),
    imageThinkingLevel: z.enum(THINKING_LEVELS),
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
  settingsRevision: z.literal(2),
  uiLanguage: z.enum(APP_LOCALES),
  theme: z.enum(THEME_MODES),
  navbarPosition: z.enum(NAVBAR_POSITIONS),
  pageZoom: z.number().min(PAGE_ZOOM_LIMITS.min).max(PAGE_ZOOM_LIMITS.max),
  timeFormat: z.enum(TIME_FORMATS),
  settingsMenuCollapsed: z.boolean(),
  aiProviderId: z.string().trim().min(1).max(100),
  aiProviders: z.array(aiProviderSchema).min(SYSTEM_AI_PROVIDER_IDS.length).max(50),
  useTextModelForImage: z.boolean(),
  textSystemPromptPreset: z.string().max(100),
  textCustomSystemPrompt: z.string().max(10_000),
  imageSystemPromptPreset: z.string().max(100),
  imageCustomSystemPrompt: z.string().max(10_000),
  systemPrompts: z.array(systemPromptSchema),
  compactMode: z.boolean(),
  alwaysOnTop: z.boolean(),
  contentProtection: z.boolean(),
  windowOpacity: z.number().min(WINDOW_OPACITY_LIMITS.min).max(WINDOW_OPACITY_LIMITS.max),
  trayIcon: z.enum(TRAY_ICON_PRESETS),
  showTaskbar: z.boolean(),
  showTrayIcon: z.boolean(),
  minimizeToTrayOnClose: z.boolean(),
  startMinimized: z.boolean(),
  autoUpdate: z.boolean(),
  telemetryEnabled: z.boolean(),
  logLevel: z.enum(LOG_LEVELS),
})

/** Complete Zod schema for validating persisted application settings. */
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
    settings.aiProviders.filter((provider) => !provider.isSystem).some((p) => p.type !== 'openai')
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
})

/** Partial settings schema used for IPC patches, requiring at least one field. */
export const settingsPatchSchema = settingsFieldsSchema
  .omit({ settingsRevision: true })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, 'At least one setting must be provided.')

/** Guards a value as a plain object, returning null for primitives, arrays, and null. */
const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

/** Returns the first non-empty string among the candidates. */
const firstString = (...values: unknown[]): string => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value
  }
  return ''
}

/** Returns the value when it belongs to the allowed enum, otherwise the fallback. */
const enumValue = <T extends readonly string[]>(
  values: T,
  value: unknown,
  fallback: T[number],
): T[number] => ((values as readonly unknown[]).includes(value) ? (value as T[number]) : fallback)

/** Normalizes one persisted provider record, seeding fields that predate the provider model. */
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
    baseUrl: firstString(record.baseUrl, preset?.baseUrl),
    textModel: firstString(record.textModel, record.model, preset?.textModel),
    imageModel: firstString(record.imageModel, record.model, preset?.imageModel),
    textThinkingLevel: enumValue(
      THINKING_LEVELS,
      record.textThinkingLevel ?? record.thinkingVariant,
      preset?.textThinkingLevel ?? DEFAULT_SETTINGS.aiProviders[0]?.textThinkingLevel ?? 'low',
    ),
    imageThinkingLevel: enumValue(
      THINKING_LEVELS,
      record.imageThinkingLevel ?? record.thinkingVariant,
      preset?.imageThinkingLevel ?? DEFAULT_SETTINGS.aiProviders[0]?.imageThinkingLevel ?? 'low',
    ),
    verbosity: enumValue(VERBOSITY_LEVELS, record.verbosity, preset?.verbosity ?? 'low'),
    serviceTier: enumValue(SERVICE_TIERS, record.serviceTier, preset?.serviceTier ?? 'normal'),
  }
  return aiProviderSchema.safeParse(candidate).success ? candidate : null
}

/**
 * Seeds missing system providers, preserves valid custom providers, and migrates the legacy
 * top-level ChatGPT model preferences into the built-in ChatGPT provider entry.
 */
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
    textThinkingLevel: enumValue(
      THINKING_LEVELS,
      persisted.textThinkingLevel ?? persisted.chatGptThinkingLevel,
      'low',
    ),
    imageThinkingLevel: enumValue(
      THINKING_LEVELS,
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
        ...(existing ?? {}),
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
    const provider = normalizeProviderRecord(item, undefined)
    if (!provider) continue
    seen.add(provider.id)
    custom.push(provider)
  }
  return [...system, ...custom]
}

/** Migrates persisted settings with provider defaults and validates the complete document. */
export const parsePersistedSettings = (input: unknown): AppSettings => {
  const persisted = asRecord(input)
  if (!persisted) return structuredClone(DEFAULT_SETTINGS)

  const aiProviders = migrateAiProviders(persisted)
  const persistedProviderId =
    typeof persisted.aiProviderId === 'string' ? persisted.aiProviderId : ''
  const candidate = {
    ...DEFAULT_SETTINGS,
    ...persisted,
    settingsRevision: 2 as const,
    aiProviders,
    aiProviderId: aiProviders.some((provider) => provider.id === persistedProviderId)
      ? persistedProviderId
      : DEFAULT_SETTINGS.aiProviderId,
  }
  const parsed = settingsSchema.safeParse(candidate)
  if (parsed.success) return parsed.data

  const safe: Partial<AppSettings> = {}
  if (APP_LOCALES.includes(candidate.uiLanguage as AppSettings['uiLanguage']))
    safe.uiLanguage = candidate.uiLanguage as AppSettings['uiLanguage']
  if (THEME_MODES.includes(candidate.theme as AppSettings['theme']))
    safe.theme = candidate.theme as AppSettings['theme']
  const parsedProviders = z.array(aiProviderSchema).safeParse(candidate.aiProviders)
  if (
    parsedProviders.success &&
    DEFAULT_AI_PROVIDERS.every((preset) =>
      parsedProviders.data.some(
        (provider) =>
          provider.id === preset.id && provider.type === preset.type && provider.isSystem,
      ),
    )
  ) {
    safe.aiProviders = parsedProviders.data
    safe.aiProviderId = parsedProviders.data.some(
      (provider) => provider.id === candidate.aiProviderId,
    )
      ? candidate.aiProviderId
      : DEFAULT_SETTINGS.aiProviderId
  }

  const fallback = { ...DEFAULT_SETTINGS, ...safe } as AppSettings
  return settingsSchema.parse(fallback)
}
