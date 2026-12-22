import { DEFAULT_SETTINGS } from '@shared/defaults'
import { describe, expect, it } from 'vitest'
import {
  parsePersistedSettings,
  settingsPatchSchema,
  settingsSchema,
} from '../src/main/settings/SettingsSchema'

describe('SettingsSchema', () => {
  it('returns AI Helper defaults when persisted data is missing or invalid', () => {
    expect(parsePersistedSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(parsePersistedSettings('corrupt')).toEqual(DEFAULT_SETTINGS)
    expect(parsePersistedSettings({ settingsRevision: 999 })).toEqual(DEFAULT_SETTINGS)
    expect(DEFAULT_SETTINGS.settingsRevision).toBe(3)
    expect(DEFAULT_SETTINGS.contentProtection).toBe(true)
    expect(DEFAULT_SETTINGS.showTaskbar).toBe(false)
    expect(DEFAULT_SETTINGS.showTrayIcon).toBe(false)
    expect(DEFAULT_SETTINGS.accentColor).toBe('default')
    expect(DEFAULT_SETTINGS.aiProviderId).toBe('chatgpt')
    expect(DEFAULT_SETTINGS.useTextModelForImage).toBe(true)
    expect(DEFAULT_SETTINGS.aiProviders.map((provider) => provider.id)).toEqual([
      'chatgpt',
      'openrouter',
      'deepseek',
    ])
    expect(DEFAULT_SETTINGS.systemPrompts.map((prompt) => prompt.id)).toEqual([
      'text-solver',
      'image-solver',
    ])
  })

  it('migrates revision 2 payloads to revision 3 providers and prompts', () => {
    const migrated = parsePersistedSettings({
      settingsRevision: 2,
      uiLanguage: 'tr',
      theme: 'dark',
      chatGptModel: 'gpt-5.1',
      chatGptThinkingLevel: 'high',
      chatGptVerbosity: 'medium',
      chatGptServiceTier: 'fast',
      aiProviderId: 'openrouter',
      aiProviders: [
        {
          id: 'openrouter',
          name: 'OpenRouter',
          type: 'openai',
          isSystem: true,
          baseUrl: 'https://changed.example/v1',
          textModel: 'openai/gpt-5.1',
          imageModel: 'openai/gpt-5.1',
          thinkingVariant: 'medium',
        },
        {
          id: 'custom_groq',
          name: 'Groq',
          type: 'openai',
          baseUrl: 'https://api.groq.com/openai/v1',
          textModel: 'llama-3.3-70b',
          imageModel: 'llama-3.3-70b',
        },
      ],
      systemPrompts: [
        { id: 'text-solver', name: 'Text Solver', text: 'Solve the text.' },
        { id: 'custom-prompt', name: 'Custom Prompt', text: 'Custom instructions.' },
      ],
      textSystemPromptPreset: 'custom-prompt',
      imageSystemPromptPreset: 'missing-prompt',
    })

    expect(migrated.settingsRevision).toBe(3)
    expect(migrated.uiLanguage).toBe('tr')
    expect(migrated.theme).toBe('dark')
    expect(migrated.aiProviderId).toBe('openrouter')
    expect(migrated.aiProviders.map((provider) => provider.id)).toEqual([
      'chatgpt',
      'openrouter',
      'deepseek',
      'custom_groq',
    ])

    const chatGpt = migrated.aiProviders.find((provider) => provider.id === 'chatgpt')
    expect(chatGpt?.textModel).toBe('gpt-5.1')
    expect(chatGpt?.imageModel).toBe('gpt-5.1')
    expect(chatGpt?.textThinkingLevel).toBe('high')
    expect(chatGpt?.verbosity).toBe('medium')
    expect(chatGpt?.serviceTier).toBe('fast')

    const openRouter = migrated.aiProviders.find((provider) => provider.id === 'openrouter')
    expect(openRouter?.baseUrl).toBe('https://openrouter.ai/api/v1')
    expect(openRouter?.textModel).toBe('openai/gpt-5.1')
    expect(openRouter?.textThinkingLevel).toBe('medium')

    const custom = migrated.aiProviders.find((provider) => provider.id === 'custom_groq')
    expect(custom?.isSystem).toBe(false)
    expect(custom?.name).toBe('Groq')

    expect(migrated.systemPrompts.map((prompt) => prompt.id)).toEqual([
      'text-solver',
      'image-solver',
      'custom-prompt',
    ])
    expect(migrated.textSystemPromptPreset).toBe('custom-prompt')
    expect(migrated.imageSystemPromptPreset).toBe('image-solver')
  })

  it('validates partial settings patches strictly', () => {
    const parsed = settingsPatchSchema.parse({
      theme: 'dark',
      accentColor: 'orange',
      windowOpacity: 0.7,
      unattendedUpdates: true,
      aiProviderId: 'deepseek',
    })
    expect(parsed.theme).toBe('dark')
    expect(parsed.accentColor).toBe('orange')
    expect(parsed.windowOpacity).toBe(0.7)
    expect(parsed.unattendedUpdates).toBe(true)
    expect(parsed.aiProviderId).toBe('deepseek')

    expect(() => settingsPatchSchema.parse({ windowOpacity: 5 })).toThrow()
    expect(() => settingsPatchSchema.parse({ accentColor: 'neon' })).toThrow()
    expect(() => settingsPatchSchema.parse({ unknownKey: true })).toThrow()
    expect(() => settingsPatchSchema.parse({})).toThrow()
  })

  it('accepts and preserves arbitrary model-provided thinking levels', () => {
    const aiProviders = DEFAULT_SETTINGS.aiProviders.map((provider) =>
      provider.id === 'chatgpt'
        ? {
            ...provider,
            textThinkingLevel: 'super_max_ultra_premium',
            imageThinkingLevel: 'super_max_ultra_premium',
          }
        : provider,
    )
    const parsed = settingsPatchSchema.parse({ aiProviders })
    expect(parsed.aiProviders?.[0]?.textThinkingLevel).toBe('super_max_ultra_premium')
    expect(parsed.aiProviders?.[0]?.imageThinkingLevel).toBe('super_max_ultra_premium')

    const persisted = parsePersistedSettings({
      ...structuredClone(DEFAULT_SETTINGS),
      aiProviders,
    })
    const chatGpt = persisted.aiProviders.find((provider) => provider.id === 'chatgpt')
    expect(chatGpt?.textThinkingLevel).toBe('super_max_ultra_premium')
    expect(chatGpt?.imageThinkingLevel).toBe('super_max_ultra_premium')
  })

  it('enforces tray dependencies and provider integrity', () => {
    expect(() =>
      settingsSchema.parse({
        ...structuredClone(DEFAULT_SETTINGS),
        startMinimized: true,
        showTrayIcon: false,
      }),
    ).toThrow()

    const trayEnabled = settingsSchema.parse({
      ...structuredClone(DEFAULT_SETTINGS),
      showTrayIcon: true,
      startMinimized: true,
      minimizeToTrayOnClose: true,
    })
    expect(trayEnabled.showTrayIcon).toBe(true)
    expect(trayEnabled.startMinimized).toBe(true)

    expect(() =>
      settingsSchema.parse({
        ...structuredClone(DEFAULT_SETTINGS),
        aiProviders: DEFAULT_SETTINGS.aiProviders.filter(
          (provider) => provider.id !== 'openrouter',
        ),
      }),
    ).toThrow()

    expect(() =>
      settingsSchema.parse({
        ...structuredClone(DEFAULT_SETTINGS),
        aiProviders: [
          ...DEFAULT_SETTINGS.aiProviders,
          {
            id: 'custom_chatgpt',
            name: 'Custom ChatGPT',
            type: 'chatgpt',
            isSystem: false,
            baseUrl: '',
            textModel: '',
            imageModel: '',
            textThinkingLevel: 'low',
            imageThinkingLevel: 'low',
            verbosity: 'low',
            serviceTier: 'normal',
          },
        ],
      }),
    ).toThrow()

    expect(() =>
      settingsSchema.parse({
        ...structuredClone(DEFAULT_SETTINGS),
        aiProviderId: 'unknown-provider',
      }),
    ).toThrow()

    expect(() =>
      settingsSchema.parse({
        ...structuredClone(DEFAULT_SETTINGS),
        aiProviders: DEFAULT_SETTINGS.aiProviders.map((provider) =>
          provider.id === 'deepseek'
            ? { ...provider, baseUrl: 'https://changed.example/v1' }
            : provider,
        ),
      }),
    ).toThrow()
  })
})
