import { readFile, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { PROVIDER_API_KEY_ENV_VARS } from '@shared/providers'
import type { AiProviderKeySource } from '@shared/types'
import { safeStorage } from 'electron'

export interface ChatGptAuthTokens {
  accessToken: string
  refreshToken: string
  accountId: string
  accountEmail: string
  expiresAt: number
}

interface CredentialVault {
  apiKey: string
  aiProviderApiKeys: Record<string, string>
}

const EMPTY_VAULT: CredentialVault = {
  apiKey: '',
  aiProviderApiKeys: {},
}

const ENV_MANAGED_ERROR = 'This API key is managed by an environment variable.'

const normalizeKeyMap = (value: unknown): Record<string, string> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result: Record<string, string> = {}
  for (const [key, candidate] of Object.entries(value)) {
    if (typeof candidate === 'string' && candidate) result[key] = candidate
  }
  return result
}

export class CredentialStore {
  private get legacyFilePath(): string {
    return join(dirname(this.filePath), 'credentials.bin')
  }

  private get chatGptPath(): string {
    return join(dirname(this.filePath), 'chatgpt_auth.json')
  }

  private get chatGptLegacyPath(): string {
    return join(dirname(this.filePath), 'chatgpt_auth.bin')
  }

  public constructor(
    private readonly filePath: string,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {}

  public async hasApiKey(): Promise<boolean> {
    return Boolean(await this.getApiKey())
  }

  public async getApiKey(): Promise<string | null> {
    const vault = await this.readVault()
    if (vault.apiKey) return vault.apiKey
    return this.tryMigrateLegacyApiKey()
  }

  public async saveApiKey(apiKey: string): Promise<void> {
    const vault = await this.readVault()
    vault.apiKey = apiKey
    await this.writeVault(vault)
  }

  public async deleteApiKey(): Promise<void> {
    const vault = await this.readVault()
    vault.apiKey = ''
    await this.writeOrRemoveVault(vault)
    await this.removeFile(this.legacyFilePath)
  }

  public async getAiProviderApiKey(providerId: string): Promise<string | null> {
    const environmentKey = this.getEnvironmentAiProviderApiKey(providerId)
    if (environmentKey) return environmentKey
    return (await this.readVault()).aiProviderApiKeys[providerId] || null
  }

  public async getAiProviderApiKeySource(providerId: string): Promise<AiProviderKeySource | null> {
    if (this.getEnvironmentAiProviderApiKey(providerId)) return 'environment'
    const stored = (await this.readVault()).aiProviderApiKeys[providerId]
    return stored ? 'stored' : null
  }

  public async hasAiProviderApiKey(providerId: string): Promise<boolean> {
    return Boolean(await this.getAiProviderApiKey(providerId))
  }

  private getEnvironmentAiProviderApiKey(providerId: string): string | null {
    const variable = PROVIDER_API_KEY_ENV_VARS[providerId]
    if (!variable) return null
    return this.env[variable]?.trim() || null
  }

  public async listAiProviderKeyIds(): Promise<string[]> {
    return Object.keys((await this.readVault()).aiProviderApiKeys)
  }

  public async saveAiProviderApiKey(providerId: string, apiKey: string): Promise<void> {
    if (this.getEnvironmentAiProviderApiKey(providerId)) throw new Error(ENV_MANAGED_ERROR)
    const vault = await this.readVault()
    vault.aiProviderApiKeys[providerId] = apiKey
    await this.writeVault(vault)
  }

  public async deleteAiProviderApiKey(providerId: string): Promise<void> {
    if (this.getEnvironmentAiProviderApiKey(providerId)) throw new Error(ENV_MANAGED_ERROR)
    const vault = await this.readVault()
    delete vault.aiProviderApiKeys[providerId]
    await this.writeOrRemoveVault(vault)
  }

  public async removeAiProvider(providerId: string): Promise<void> {
    await this.deleteAiProviderApiKey(providerId)
  }

  public async getChatGptAuth(): Promise<ChatGptAuthTokens | null> {
    const fromJson = await this.readChatGptJson()
    if (fromJson) return fromJson
    return this.tryMigrateLegacyChatGptAuth()
  }

  public async saveChatGptAuth(tokens: ChatGptAuthTokens): Promise<void> {
    await writeFile(this.chatGptPath, JSON.stringify(tokens, null, 2), { mode: 0o600 })
  }

  public async deleteChatGptAuth(): Promise<void> {
    for (const target of [this.chatGptPath, this.chatGptLegacyPath]) {
      await this.removeFile(target)
    }
  }

  private async readChatGptJson(): Promise<ChatGptAuthTokens | null> {
    try {
      const content = await readFile(this.chatGptPath, 'utf8')
      const parsed: unknown = JSON.parse(content)
      if (!parsed || typeof parsed !== 'object') return null
      const candidate = parsed as Record<string, unknown>
      if (
        typeof candidate.accessToken !== 'string' ||
        typeof candidate.refreshToken !== 'string' ||
        typeof candidate.accountId !== 'string' ||
        typeof candidate.accountEmail !== 'string' ||
        typeof candidate.expiresAt !== 'number'
      ) {
        return null
      }
      return candidate as unknown as ChatGptAuthTokens
    } catch {
      return null
    }
  }

  private async tryMigrateLegacyChatGptAuth(): Promise<ChatGptAuthTokens | null> {
    try {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) return null
      const encrypted = await readFile(this.chatGptLegacyPath)
      const decrypted = await safeStorage.decryptStringAsync(encrypted)
      const parsed: unknown = JSON.parse(decrypted.result)
      if (!parsed || typeof parsed !== 'object') return null
      const candidate = parsed as Record<string, unknown>
      if (
        typeof candidate.accessToken !== 'string' ||
        typeof candidate.refreshToken !== 'string' ||
        typeof candidate.accountId !== 'string' ||
        typeof candidate.accountEmail !== 'string' ||
        typeof candidate.expiresAt !== 'number'
      ) {
        return null
      }
      const tokens = candidate as unknown as ChatGptAuthTokens
      await this.saveChatGptAuth(tokens)
      await this.removeFile(this.chatGptLegacyPath)
      return tokens
    } catch {
      return null
    }
  }

  private async readVault(): Promise<CredentialVault> {
    const fromJson = await this.readJsonVault()
    if (fromJson) return fromJson
    const migrated = await this.tryMigrateLegacyVault()
    return migrated ?? structuredClone(EMPTY_VAULT)
  }

  private async readJsonVault(): Promise<CredentialVault | null> {
    try {
      const content = await readFile(this.filePath, 'utf8')
      let parsed: unknown
      try {
        parsed = JSON.parse(content)
      } catch {
        const trimmed = content.trim()
        return trimmed ? { apiKey: trimmed, aiProviderApiKeys: {} } : null
      }
      if (typeof parsed === 'string') {
        return { apiKey: parsed, aiProviderApiKeys: {} }
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
      const candidate = parsed as Record<string, unknown>
      return {
        apiKey:
          typeof candidate.apiKey === 'string'
            ? candidate.apiKey
            : typeof candidate.credentials === 'string'
              ? candidate.credentials
              : '',
        aiProviderApiKeys: normalizeKeyMap(candidate.aiProviderApiKeys),
      }
    } catch {
      return null
    }
  }

  private async tryMigrateLegacyApiKey(): Promise<string | null> {
    const vault = await this.tryMigrateLegacyVault()
    return vault?.apiKey ?? null
  }

  private async tryMigrateLegacyVault(): Promise<CredentialVault | null> {
    if (this.filePath === this.legacyFilePath) return null
    try {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) return null
      const encrypted = await readFile(this.legacyFilePath)
      const decrypted = await safeStorage.decryptStringAsync(encrypted)
      const apiKey = decrypted.result
      if (!apiKey) return null
      await this.saveApiKey(apiKey)
      await this.removeFile(this.legacyFilePath)
      return { apiKey, aiProviderApiKeys: {} }
    } catch {
      return null
    }
  }

  private hasContent(vault: CredentialVault): boolean {
    return Boolean(vault.apiKey || Object.keys(vault.aiProviderApiKeys).length > 0)
  }

  private async writeVault(vault: CredentialVault): Promise<void> {
    await writeFile(this.filePath, JSON.stringify(vault, null, 2), { mode: 0o600 })
  }

  private async writeOrRemoveVault(vault: CredentialVault): Promise<void> {
    if (this.hasContent(vault)) {
      await this.writeVault(vault)
      return
    }
    await this.removeFile(this.filePath)
    await this.removeFile(this.legacyFilePath)
  }

  private async removeFile(target: string): Promise<void> {
    try {
      await unlink(target)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
}
