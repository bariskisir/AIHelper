/**
 * Verifies that parsePersistedSettings safely handles null, primitives, arrays,
 * malformed objects, partial valid settings, invalid field types, and a mismatched
 * settingsRevision — always returning a structurally complete AppSettings value.
 */

import { describe, expect, it } from 'vitest'
import {
  parsePersistedSettings,
  settingsPatchSchema,
  settingsSchema,
} from '../src/main/settingsSchema'
import { DEFAULT_SETTINGS } from '../src/shared/types'

// ---------------------------------------------------------------------------
// Truth table
// ---------------------------------------------------------------------------

describe('parsePersistedSettings', () => {
  // -- non-object / falsy input ---------------------------------------------

  it('returns a clone of DEFAULT_SETTINGS for null input', () => {
    const result = parsePersistedSettings(null)

    expect(result).toEqual(DEFAULT_SETTINGS)
    expect(result).not.toBe(DEFAULT_SETTINGS) // must be a deep copy
  })

  it('returns defaults for undefined input', () => {
    expect(parsePersistedSettings(undefined)).toEqual(DEFAULT_SETTINGS)
  })

  it('returns defaults for primitive string input', () => {
    expect(parsePersistedSettings('corrupt')).toEqual(DEFAULT_SETTINGS)
  })

  it('returns defaults for primitive number input', () => {
    expect(parsePersistedSettings(42)).toEqual(DEFAULT_SETTINGS)
  })

  it('returns defaults for primitive boolean input', () => {
    expect(parsePersistedSettings(true)).toEqual(DEFAULT_SETTINGS)
  })

  it('returns defaults for an array input', () => {
    expect(parsePersistedSettings([{ theme: 'dark' }])).toEqual(DEFAULT_SETTINGS)
  })

  // -- empty / minimal object -----------------------------------------------

  it('returns defaults when given an empty object (no overrides)', () => {
    const result = parsePersistedSettings({})

    expect(result).toEqual(DEFAULT_SETTINGS)
    expect(result.settingsRevision).toBe(2)
    expect(result.navbarPosition).toBe('top')
    expect(result.pageZoom).toBe(1)
    expect(result.showTrayIcon).toBe(false)
    expect(result.minimizeToTrayOnClose).toBe(false)
    expect(result.startMinimized).toBe(false)
  })

  // -- valid partial settings -----------------------------------------------

  it('merges a single valid field with defaults', () => {
    const result = parsePersistedSettings({ theme: 'dark' })

    expect(result.theme).toBe('dark')
    expect(result.uiLanguage).toBe(DEFAULT_SETTINGS.uiLanguage)
    expect(result.settingsRevision).toBe(2)
  })

  it('merges multiple valid fields while preserving other defaults', () => {
    const result = parsePersistedSettings({
      theme: 'light',
      navbarPosition: 'top',
      pageZoom: 1.4,
      showTrayIcon: true,
      minimizeToTrayOnClose: true,
      compactMode: true,
      timeFormat: '12-hour',
    })

    expect(result.theme).toBe('light')
    expect(result.navbarPosition).toBe('top')
    expect(result.pageZoom).toBe(1.4)
    expect(result.showTrayIcon).toBe(true)
    expect(result.minimizeToTrayOnClose).toBe(true)
    expect(result.compactMode).toBe(true)
    expect(result.timeFormat).toBe('12-hour')
    expect(result.uiLanguage).toBe(DEFAULT_SETTINGS.uiLanguage)
    expect(result.autoUpdate).toBe(DEFAULT_SETTINGS.autoUpdate)
  })

  it('migrates legacy ChatGPT model names into the built-in provider', () => {
    const result = parsePersistedSettings({
      chatGptModel: 'gpt-5.1',
      textModel: 'gpt-5.1-text',
      imageModel: 'gpt-5.1-vision',
    })

    const chatGpt = result.aiProviders.find((provider) => provider.id === 'chatgpt')
    expect(chatGpt?.textModel).toBe('gpt-5.1-text')
    expect(chatGpt?.imageModel).toBe('gpt-5.1-vision')
  })

  it('defaults useTextModelForImage to true for settings saved before the toggle existed', () => {
    const result = parsePersistedSettings({ theme: 'dark' })

    expect(result.useTextModelForImage).toBe(true)
  })

  it('persists the collapsed settings menu preference', () => {
    expect(parsePersistedSettings({}).settingsMenuCollapsed).toBe(false)
    expect(parsePersistedSettings({ settingsMenuCollapsed: true }).settingsMenuCollapsed).toBe(true)
  })

  it('seeds OpenRouter and DeepSeek system providers', () => {
    const result = parsePersistedSettings({})
    const ids = result.aiProviders.map((provider) => provider.id)

    expect(ids).toEqual(expect.arrayContaining(['chatgpt', 'openrouter', 'deepseek']))
    expect(result.aiProviders.every((provider) => provider.isSystem)).toBe(true)
  })

  it('preserves valid custom OpenAI-compatible providers', () => {
    const result = parsePersistedSettings({
      aiProviderId: 'custom_1',
      aiProviders: [
        ...DEFAULT_SETTINGS.aiProviders,
        {
          id: 'custom_1',
          name: 'Groq',
          type: 'openai',
          isSystem: false,
          baseUrl: 'https://api.groq.com/openai/v1',
          textModel: 'llama-3.3-70b',
          imageModel: '',
          textThinkingLevel: 'low',
          imageThinkingLevel: 'low',
          verbosity: 'low',
          serviceTier: 'normal',
        },
      ],
    })

    expect(result.aiProviderId).toBe('custom_1')
    expect(result.aiProviders.find((provider) => provider.id === 'custom_1')?.name).toBe('Groq')
  })

  it('restores missing system providers and rejects non-openai custom providers', () => {
    const result = parsePersistedSettings({
      aiProviders: [
        {
          id: 'rogue',
          name: 'Rogue',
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
    })

    expect(result.aiProviders.some((provider) => provider.id === 'rogue')).toBe(false)
    expect(result.aiProviders.some((provider) => provider.id === 'chatgpt')).toBe(true)
    expect(result.aiProviders.some((provider) => provider.id === 'openrouter')).toBe(true)
    expect(result.aiProviders.some((provider) => provider.id === 'deepseek')).toBe(true)
  })

  it('falls back to the ChatGPT provider when the selected provider is unknown', () => {
    const result = parsePersistedSettings({ aiProviderId: 'missing-provider' })

    expect(result.aiProviderId).toBe('chatgpt')
  })

  it('accepts valid system-prompt custom text', () => {
    const result = parsePersistedSettings({
      textCustomSystemPrompt: 'Be concise.',
      imageCustomSystemPrompt: 'Describe this image.',
    })

    expect(result.textCustomSystemPrompt).toBe('Be concise.')
    expect(result.imageCustomSystemPrompt).toBe('Describe this image.')
  })

  // -- invalid field types → graceful fallback ------------------------------

  it('falls back to defaults for invalid enum values', () => {
    const result = parsePersistedSettings({
      uiLanguage: 'not-a-language',
      theme: 'dark', // valid
      logLevel: 'catastrophic', // not a valid log level
    })

    expect(result.theme).toBe('dark')
    expect(result.uiLanguage).toBe(DEFAULT_SETTINGS.uiLanguage)
    expect(result.logLevel).toBe(DEFAULT_SETTINGS.logLevel)
  })

  it('falls back to defaults for wrong-typed fields', () => {
    const result = parsePersistedSettings({
      compactMode: 'yes', // string, not boolean
      alwaysOnTop: 1, // number, not boolean
      autoUpdate: null,
      logLevel: 123,
    })

    expect(result.compactMode).toBe(false)
    expect(result.alwaysOnTop).toBe(false)
    expect(result.autoUpdate).toBe(true)
    expect(result.logLevel).toBe(DEFAULT_SETTINGS.logLevel)
  })

  it('falls back to display defaults for an invalid navbar position or zoom', () => {
    const result = parsePersistedSettings({ navbarPosition: 'bottom', pageZoom: 2.1 })
    expect(result.navbarPosition).toBe('top')
    expect(result.pageZoom).toBe(1)
  })

  it('recovers valid provider data even when other fields are invalid', () => {
    const result = parsePersistedSettings({
      uiLanguage: 'xyz', // invalid
      aiProviderId: 'deepseek',
      aiProviders: DEFAULT_SETTINGS.aiProviders.map((provider) =>
        provider.id === 'deepseek'
          ? { ...provider, textModel: 'deepseek-chat', imageModel: 'deepseek-chat' }
          : provider,
      ),
    })

    const deepSeek = result.aiProviders.find((provider) => provider.id === 'deepseek')
    expect(deepSeek?.textModel).toBe('deepseek-chat')
    expect(deepSeek?.imageModel).toBe('deepseek-chat')
    expect(result.aiProviderId).toBe('deepseek')
    expect(result.uiLanguage).toBe(DEFAULT_SETTINGS.uiLanguage)
  })

  // -- settingsRevision mismatch --------------------------------------------

  it('forces settingsRevision to 2 when the input declares a different revision', () => {
    const result = parsePersistedSettings({
      settingsRevision: 99,
      theme: 'light',
    })

    expect(result.settingsRevision).toBe(2)
    expect(result.theme).toBe('light')
  })

  it('forces settingsRevision to 2 even when revision is zero or negative', () => {
    expect(parsePersistedSettings({ settingsRevision: 0 }).settingsRevision).toBe(2)
    expect(parsePersistedSettings({ settingsRevision: -1 }).settingsRevision).toBe(2)
  })

  it('forces settingsRevision to 2 when revision is a non-numeric value', () => {
    const result = parsePersistedSettings({
      settingsRevision: 'latest',
    } as unknown)

    expect(result.settingsRevision).toBe(2)
  })

  // -- objects with only unknown keys ---------------------------------------

  it('ignores keys that are not part of the schema and returns defaults', () => {
    const result = parsePersistedSettings({
      unknownKey: 'value',
      anotherUnknown: 42,
      deeply: { nested: true },
    })

    // All schema fields come from defaults
    expect(result).toEqual(DEFAULT_SETTINGS)
    // Confirm no unknown keys leaked through
    expect((result as unknown as Record<string, unknown>).unknownKey).toBeUndefined()
  })

  // -- stability guarantee --------------------------------------------------

  it('always returns a structurally complete AppSettings object', () => {
    const inputs: unknown[] = [
      null,
      undefined,
      '',
      0,
      false,
      [],
      {},
      { theme: 'dark' },
      { settingsRevision: 2, uiLanguage: 'tr' },
      { __proto__: null },
    ]

    for (const input of inputs) {
      const result = parsePersistedSettings(input)

      expect(result.settingsRevision).toBe(2)
      expect(typeof result.uiLanguage).toBe('string')
      expect(typeof result.theme).toBe('string')
      expect(typeof result.timeFormat).toBe('string')
      expect(typeof result.aiProviderId).toBe('string')
      expect(Array.isArray(result.aiProviders)).toBe(true)
      expect(typeof result.compactMode).toBe('boolean')
      expect(typeof result.alwaysOnTop).toBe('boolean')
      expect(typeof result.autoUpdate).toBe('boolean')
      expect(typeof result.logLevel).toBe('string')
      expect(Array.isArray(result.systemPrompts)).toBe(true)
    }
  })
})

describe('settingsSchema', () => {
  it('rejects close-to-tray when the tray icon is disabled', () => {
    const result = settingsSchema.safeParse({
      ...DEFAULT_SETTINGS,
      showTrayIcon: false,
      minimizeToTrayOnClose: true,
    })
    expect(result.success).toBe(false)
  })

  it('rejects minimized startup when the tray icon is disabled', () => {
    const result = settingsSchema.safeParse({
      ...DEFAULT_SETTINGS,
      showTrayIcon: false,
      startMinimized: true,
    })
    expect(result.success).toBe(false)
  })

  it('accepts minimized startup when the tray icon is enabled', () => {
    const result = settingsSchema.safeParse({
      ...DEFAULT_SETTINGS,
      showTrayIcon: true,
      startMinimized: true,
    })
    expect(result.success).toBe(true)
  })

  it('accepts hiding both the taskbar entry and the tray icon', () => {
    const result = settingsSchema.safeParse({
      ...DEFAULT_SETTINGS,
      showTaskbar: false,
      showTrayIcon: false,
    })
    expect(result.success).toBe(true)
  })

  it('accepts the taskbar alone when the tray icon is disabled', () => {
    const result = settingsSchema.safeParse({
      ...DEFAULT_SETTINGS,
      showTaskbar: true,
      showTrayIcon: false,
    })
    expect(result.success).toBe(true)
  })

  it('rejects removing a built-in system provider', () => {
    const result = settingsSchema.safeParse({
      ...DEFAULT_SETTINGS,
      aiProviders: DEFAULT_SETTINGS.aiProviders.filter((provider) => provider.id !== 'deepseek'),
    })
    expect(result.success).toBe(false)
  })

  it('rejects changing a system provider type', () => {
    const result = settingsSchema.safeParse({
      ...DEFAULT_SETTINGS,
      aiProviders: DEFAULT_SETTINGS.aiProviders.map((provider) =>
        provider.id === 'openrouter' ? { ...provider, type: 'chatgpt' } : provider,
      ),
    })
    expect(result.success).toBe(false)
  })

  it('rejects an OpenAI provider without an HTTP(S) base URL', () => {
    const result = settingsSchema.safeParse({
      ...DEFAULT_SETTINGS,
      aiProviders: DEFAULT_SETTINGS.aiProviders.map((provider) =>
        provider.id === 'deepseek' ? { ...provider, baseUrl: 'not-a-url' } : provider,
      ),
    })
    expect(result.success).toBe(false)
  })

  it('rejects duplicate provider identifiers', () => {
    const result = settingsSchema.safeParse({
      ...DEFAULT_SETTINGS,
      aiProviders: [...DEFAULT_SETTINGS.aiProviders, DEFAULT_SETTINGS.aiProviders[0]],
    })
    expect(result.success).toBe(false)
  })

  it('accepts a valid custom OpenAI-compatible provider', () => {
    const result = settingsSchema.safeParse({
      ...DEFAULT_SETTINGS,
      aiProviderId: 'custom_groq',
      aiProviders: [
        ...DEFAULT_SETTINGS.aiProviders,
        {
          id: 'custom_groq',
          name: 'Groq',
          type: 'openai',
          isSystem: false,
          baseUrl: 'https://api.groq.com/openai/v1',
          textModel: 'llama-3.3-70b-versatile',
          imageModel: '',
          textThinkingLevel: 'low',
          imageThinkingLevel: 'low',
          verbosity: 'low',
          serviceTier: 'normal',
        },
      ],
    })
    expect(result.success).toBe(true)
  })
})

describe('settingsPatchSchema', () => {
  it('accepts valid display and tray changes', () => {
    const result = settingsPatchSchema.safeParse({
      navbarPosition: 'top',
      pageZoom: 1.5,
      showTrayIcon: true,
      minimizeToTrayOnClose: true,
    })
    expect(result.success).toBe(true)
  })

  it('accepts a minimized startup change', () => {
    const result = settingsPatchSchema.safeParse({ startMinimized: true })
    expect(result.success).toBe(true)
  })

  it('rejects an unknown navbar position', () => {
    expect(settingsPatchSchema.safeParse({ navbarPosition: 'bottom' }).success).toBe(false)
  })

  it.each([0.4, 2.1])('rejects the out-of-range page zoom %s', (pageZoom) => {
    expect(settingsPatchSchema.safeParse({ pageZoom }).success).toBe(false)
  })

  it('accepts changing the active AI provider', () => {
    expect(settingsPatchSchema.safeParse({ aiProviderId: 'deepseek' }).success).toBe(true)
  })
})
