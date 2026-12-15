import { APP_LOCALES, SIDEBAR_WIDTH_LIMITS } from '@shared/constants'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import type { BootstrapPayload, SessionDocument, SessionSummary } from '@shared/types'
import { describe, expect, it } from 'vitest'
import { LOCALE_RESOURCES, resolveInitialLocale, translate } from '../src/renderer/src/i18n'
import { AppStore } from '../src/renderer/src/state/AppStore'
import { SettingsPersistenceQueue } from '../src/renderer/src/state/SettingsPersistenceQueue'
import { formatBalance, formatDate } from '../src/renderer/src/utils/formatters'

const collectLeafEntries = (value: unknown, prefix = ''): Array<[string, string]> => {
  if (typeof value === 'string') return [[prefix, value]]
  if (!value || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, child]) =>
    collectLeafEntries(child, prefix ? `${prefix}.${key}` : key),
  )
}

const createSession = (): SessionDocument => ({
  id: '11111111-1111-4111-8111-111111111111',
  title: 'New Session',
  isDefaultTitle: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  item: null,
})

const createSummary = (): SessionSummary => ({
  id: '11111111-1111-4111-8111-111111111111',
  title: 'New Session',
  isDefaultTitle: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  hasItem: false,
  preview: 'New Session',
  scanMode: null,
})

describe('Renderer Store, i18n, and Utilities', () => {
  it('hydrates AppStore and tracks scan lifecycle events immutably', () => {
    const store = new AppStore()
    const session = createSession()
    const payload: BootstrapPayload = {
      settings: structuredClone(DEFAULT_SETTINGS),
      sessions: [createSummary()],
      currentSession: session,
      chatGpt: {
        status: 'signed-out',
        accountEmail: null,
        limitLabel: null,
        usageWindows: [],
        models: [],
      },
      aiProviderKeys: { openrouter: true, deepseek: false },
      aiProviderKeySources: { openrouter: 'environment' },
      platform: 'win32',
      version: '1.11.0',
      sidebar: { open: false, width: 240 },
    }

    expect(store.getState().sessionsSidebarOpen).toBe(false)
    store.hydrate(payload)
    expect(store.getState().initialized).toBe(true)
    expect(store.getState().sessionsSidebarOpen).toBe(false)
    expect(store.getState().sessionsSidebarWidth).toBe(240)
    expect(store.getState().aiProviderKeys.openrouter).toBe(true)
    expect(store.getState().aiProviderKeySources.openrouter).toBe('environment')
    expect(store.getState().chatGpt.status).toBe('signed-out')

    store.setSessionsSidebarWidth(90)
    expect(store.getState().sessionsSidebarWidth).toBe(SIDEBAR_WIDTH_LIMITS.min)
    store.setSessionsSidebarWidth(999)
    expect(store.getState().sessionsSidebarWidth).toBe(SIDEBAR_WIDTH_LIMITS.max)

    store.beginScan('text', 'data:image/png;base64,AAAA')
    expect(store.getState().scan.status).toBe('scanning')
    expect(store.getState().scan.mode).toBe('text')
    expect(store.getState().scan.imageDataUrl).toBe('data:image/png;base64,AAAA')

    store.applyAiResult({
      sessionId: session.id,
      itemId: '22222222-2222-4222-8222-222222222222',
      delta: 'Hello',
      isComplete: false,
      inputText: 'Explain this',
    })
    expect(store.getState().scan.output).toBe('Hello')
    expect(store.getState().scan.inputText).toBe('Explain this')
    expect(store.getState().scan.sessionId).toBe(session.id)

    store.applyAiResult({
      sessionId: session.id,
      itemId: '22222222-2222-4222-8222-222222222222',
      delta: ' world',
      isComplete: true,
    })
    expect(store.getState().scan.output).toBe('Hello world')
    expect(store.getState().scan.status).toBe('idle')

    store.beginScan('image', 'data:image/png;base64,BBBB')
    store.setScanCancelling()
    expect(store.getState().scan.status).toBe('cancelling')
    store.stopScan()
    expect(store.getState().scan.status).toBe('idle')

    const nextSession = { ...createSession(), id: '33333333-3333-4333-8333-333333333333' }
    store.setCurrentSession(nextSession)
    expect(store.getState().scan.output).toBe('')
    expect(store.getState().currentSession?.id).toBe(nextSession.id)

    store.setSessions([createSummary()])
    expect(store.getState().sessions).toHaveLength(1)
  })

  it('serializes settings persistence calls in order', async () => {
    const queue = new SettingsPersistenceQueue()
    const order: string[] = []
    await Promise.all([
      queue.enqueue({ theme: 'dark' }, async () => {
        await new Promise((resolve) => setTimeout(resolve, 20))
        order.push('dark')
        return { ...structuredClone(DEFAULT_SETTINGS), theme: 'dark' }
      }),
      queue.enqueue({ theme: 'light' }, async () => {
        order.push('light')
        return { ...structuredClone(DEFAULT_SETTINGS), theme: 'light' }
      }),
    ])
    expect(order).toEqual(['dark', 'light'])
  })

  it('keeps all 10 locales complete, interpolated, and free of UTF-8 mojibake', () => {
    const englishKeys = collectLeafEntries(LOCALE_RESOURCES.en)
      .map(([key]) => key)
      .sort()
    for (const locale of APP_LOCALES) {
      const entries = collectLeafEntries(LOCALE_RESOURCES[locale])
      expect(entries.map(([key]) => key).sort()).toEqual(englishKeys)
      for (const [key, value] of entries) {
        expect(value.trim().length, `${locale}:${key}`).toBeGreaterThan(0)
        expect(value, `${locale}:${key}`).not.toContain('â€')
        expect(value, `${locale}:${key}`).not.toContain('Ä°')
        expect(value, `${locale}:${key}`).not.toContain('Ã¼')
      }
    }

    expect(translate('en', 'settings.version', { version: '1.11.0' })).toBe('Version 1.11.0')
    expect(translate('tr', 'home.scanText')).toBe('Metin Tara')
    expect(resolveInitialLocale('tr-TR')).toBe('tr')
    expect(resolveInitialLocale('unknown-XX')).toBe('en')
  })

  it('formats dates and provider balances', () => {
    const isoDate = new Date(2026, 11, 25, 14, 30, 0).toISOString()
    expect(formatDate(isoDate, '24-hour')).toBe('25.12.26 14:30')
    expect(formatDate(isoDate, '12-hour')).toBe('25.12.26 02:30 PM')
    expect(formatDate(new Date(2026, 11, 25, 0, 15, 0).toISOString(), '12-hour')).toBe(
      '25.12.26 12:15 AM',
    )
    expect(formatDate(new Date(2026, 11, 25, 12, 0, 0).toISOString(), '12-hour')).toBe(
      '25.12.26 12:00 PM',
    )
    expect(
      formatBalance([
        { amount: 12.5, units: 'USD' },
        { amount: 30, units: 'CNY' },
        { amount: 4, units: 'EUR' },
      ]),
    ).toBe('$12.50 · ¥30.00 · 4.00 EUR')
    expect(formatBalance([])).toBe('')
  })
})
