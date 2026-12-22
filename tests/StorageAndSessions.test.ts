import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SessionItem } from '@shared/types'
import { afterEach, describe, expect, it } from 'vitest'
import { CredentialStore } from '../src/main/credentials/CredentialStore'
import { renderSessions } from '../src/main/sessions/SessionExporter'
import { SessionStore } from '../src/main/sessions/SessionStore'
import { SettingsStore } from '../src/main/settings/SettingsStore'

const tempDirs: string[] = []

const createTempDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'aihelper-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) await rm(dir, { recursive: true, force: true })
  }
})

const createItem = (overrides: Partial<SessionItem> = {}): SessionItem => ({
  id: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
  scanMode: 'text',
  provider: 'chatgpt',
  model: 'gpt-5.1',
  thinkingLevel: 'low',
  verbosity: 'low',
  systemPromptPreset: 'text-solver',
  systemPromptText: 'Be helpful.',
  input: 'Solve this math problem: 2+2',
  output: '4',
  createdAt: new Date().toISOString(),
  ...overrides,
})

describe('SettingsStore & SessionStore', () => {
  it('persists serialized settings patches without losing concurrent updates', async () => {
    const dir = await createTempDir()
    const store = new SettingsStore(dir)
    await store.initialize()

    await Promise.all([
      store.updateSettings({ uiLanguage: 'tr' }),
      store.updateSettings({ alwaysOnTop: true }),
      store.updateSettings({ unattendedUpdates: true }),
      store.updateSettings({ aiProviderId: 'deepseek' }),
      store.updateSettings({ textSystemPromptPreset: 'text-solver' }),
    ])

    const loaded = await store.loadSettings()
    expect(loaded.uiLanguage).toBe('tr')
    expect(loaded.alwaysOnTop).toBe(true)
    expect(loaded.unattendedUpdates).toBe(true)
    expect(loaded.aiProviderId).toBe('deepseek')
    expect(loaded.textSystemPromptPreset).toBe('text-solver')
  })

  it('persists arbitrary model-provided thinking levels in settings', async () => {
    const dir = await createTempDir()
    const store = new SettingsStore(dir)
    await store.initialize()
    const current = await store.loadSettings()
    const aiProviders = current.aiProviders.map((provider) =>
      provider.id === 'chatgpt'
        ? {
            ...provider,
            textThinkingLevel: 'super_max_ultra_premium',
            imageThinkingLevel: 'super_max_ultra_premium',
          }
        : provider,
    )

    await store.updateSettings({ aiProviders })
    const loaded = await store.loadSettings()
    const chatGpt = loaded.aiProviders.find((provider) => provider.id === 'chatgpt')
    expect(chatGpt?.textThinkingLevel).toBe('super_max_ultra_premium')
    expect(chatGpt?.imageThinkingLevel).toBe('super_max_ultra_premium')
  })

  it('persists arbitrary model-provided thinking levels in sessions', async () => {
    const dir = await createTempDir()
    const store = new SessionStore(dir)
    await store.initialize()
    const session = await store.createSession()

    const updated = await store.setSessionItem(
      session.id,
      createItem({ thinkingLevel: 'super_max_ultra_premium' }),
    )
    expect(updated.item?.thinkingLevel).toBe('super_max_ultra_premium')
  })

  it('manages scan sessions, summaries, renames, and exports', async () => {
    const dir = await createTempDir()
    const store = new SessionStore(dir)
    await store.initialize()

    const session = await store.createSession()
    expect(session.title).toBe('New Session')
    expect(session.isDefaultTitle).toBe(true)
    expect(session.item).toBeNull()

    const updated = await store.setSessionItem(session.id, createItem())
    expect(updated.item?.input).toBe('Solve this math problem: 2+2')
    expect(updated.item?.output).toBe('4')
    expect(updated.isDefaultTitle).toBe(false)
    expect(updated.title).toBe('Solve this math problem: 2+2')

    const list = await store.listSessions()
    expect(list).toHaveLength(1)
    expect(list[0]?.hasItem).toBe(true)
    expect(list[0]?.scanMode).toBe('text')
    expect(list[0]?.preview).toBe('Solve this math problem: 2+2')

    const renamed = await store.renameSession(session.id, 'Homework')
    expect(renamed.title).toBe('Homework')
    expect(renamed.isDefaultTitle).toBe(false)
    expect(renamed.item?.id).toBe(createItem().id)

    const txt = renderSessions([renamed], 'txt')
    expect(txt).toContain('Homework')
    expect(txt).toContain('Text Scan')
    expect(txt).toContain('Solve this math problem: 2+2')
    expect(txt).toContain('4')

    const json = JSON.parse(renderSessions([renamed], 'json')) as { id: string }
    expect(json.id).toBe(session.id)

    const remaining = await store.deleteSession(session.id)
    expect(remaining).toHaveLength(1)
    expect(remaining[0]?.id).not.toBe(session.id)
    expect(remaining[0]?.title).toBe('New Session')

    const reset = await store.deleteAllSessions()
    expect(reset).toHaveLength(1)
    expect(reset[0]?.isDefaultTitle).toBe(true)
  })

  it('stores provider and ChatGPT credentials as plain JSON', async () => {
    const dir = await createTempDir()
    const credentials = new CredentialStore(join(dir, 'credentials.json'), {})

    await credentials.saveAiProviderApiKey('openrouter', 'or-json-key-1234567890')
    expect(await credentials.hasAiProviderApiKey('openrouter')).toBe(true)
    expect(await credentials.getAiProviderApiKey('openrouter')).toBe('or-json-key-1234567890')
    expect(await credentials.listAiProviderKeyIds()).toEqual(['openrouter'])

    const stored = JSON.parse(await readFile(join(dir, 'credentials.json'), 'utf8')) as {
      apiKey: string
      aiProviderApiKeys: Record<string, string>
    }
    expect(stored.apiKey).toBe('')
    expect(stored.aiProviderApiKeys.openrouter).toBe('or-json-key-1234567890')

    await credentials.saveChatGptAuth({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      accountId: 'account-id',
      accountEmail: 'user@example.com',
      expiresAt: 1_800_000_000_000,
    })
    const auth = await credentials.getChatGptAuth()
    expect(auth?.accountEmail).toBe('user@example.com')

    await credentials.deleteAiProviderApiKey('openrouter')
    expect(await credentials.getAiProviderApiKey('openrouter')).toBeNull()
    await expect(readFile(join(dir, 'credentials.json'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT',
    })

    await credentials.deleteChatGptAuth()
    expect(await credentials.getChatGptAuth()).toBeNull()
  })

  it('falls back to environment variables for DeepSeek and OpenRouter keys', async () => {
    const dir = await createTempDir()
    const credentials = new CredentialStore(join(dir, 'credentials.json'), {
      OPENROUTER_API_KEY: 'env-openrouter-key',
      DEEPSEEK_API_KEY: 'env-deepseek-key',
    })

    expect(await credentials.hasAiProviderApiKey('openrouter')).toBe(true)
    expect(await credentials.getAiProviderApiKeySource('openrouter')).toBe('environment')
    expect(await credentials.getAiProviderApiKey('deepseek')).toBe('env-deepseek-key')

    await expect(credentials.saveAiProviderApiKey('openrouter', 'stored-key')).rejects.toThrow(
      'environment variable',
    )
    await expect(credentials.deleteAiProviderApiKey('openrouter')).rejects.toThrow(
      'environment variable',
    )
    expect(await credentials.getAiProviderApiKey('openrouter')).toBe('env-openrouter-key')
  })
})
