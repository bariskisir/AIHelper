/**
 * Persists API keys and ChatGPT OAuth tokens as plain JSON.
 * Legacy encrypted `*.bin` files are migrated automatically on first read.
 */

import { readFile, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { safeStorage } from 'electron'

export interface ChatGptAuthTokens {
  accessToken: string
  refreshToken: string
  accountId: string
  accountEmail: string
  expiresAt: number
}

interface CredentialVault {
  /** Legacy single OpenAI-compatible key kept for backward compatibility. */
  apiKey: string
  /** OpenAI-type AI provider tokens keyed by provider ID. */
  aiProviderApiKeys: Record<string, string>
}

const EMPTY_VAULT: CredentialVault = {
  apiKey: '',
  aiProviderApiKeys: {},
}

/** Normalizes one untrusted key map. */
const normalizeKeyMap = (value: unknown): Record<string, string> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result: Record<string, string> = {}
  for (const [key, candidate] of Object.entries(value)) {
    if (typeof candidate === 'string' && candidate) result[key] = candidate
  }
  return result
}

export default class CredentialService {
  private get legacyFilePath(): string {
    return join(dirname(this.filePath), 'credentials.bin')
  }

  private chatGptPath(): string {
    return join(dirname(this.filePath), 'chatgpt_auth.json')
  }

  private get chatGptLegacyPath(): string {
    return join(dirname(this.filePath), 'chatgpt_auth.bin')
  }

  /** Creates a credential service for one vault file (now `credentials.json`). */
  public constructor(private readonly filePath: string) {}

  /** Reports whether a legacy API key is stored. */
  public async hasApiKey(): Promise<boolean> {
    return Boolean(await this.getApiKey())
  }

  /** Reads the legacy API key from JSON, migrating the legacy encrypted bin if needed. */
  public async getApiKey(): Promise<string | null> {
    const vault = await this.readVault()
    if (vault.apiKey) return vault.apiKey
    return this.tryMigrateLegacyApiKey()
  }

  /** Saves the legacy API key without disturbing provider keys. */
  public async saveApiKey(apiKey: string): Promise<void> {
    const vault = await this.readVault()
    vault.apiKey = apiKey
    await this.writeVault(vault)
  }

  /** Removes the legacy API key (both json and legacy bin) while keeping provider keys. */
  public async deleteApiKey(): Promise<void> {
    const vault = await this.readVault()
    vault.apiKey = ''
    await this.writeOrRemoveVault(vault)
    await this.removeLegacyFile(this.legacyFilePath)
  }

  /** Reads one OpenAI-type AI provider token. */
  public async getAiProviderApiKey(providerId: string): Promise<string | null> {
    return (await this.readVault()).aiProviderApiKeys[providerId] || null
  }

  /** Reports whether one AI provider has a configured API key. */
  public async hasAiProviderApiKey(providerId: string): Promise<boolean> {
    return Boolean(await this.getAiProviderApiKey(providerId))
  }

  /** Lists AI provider IDs that currently have a saved token. */
  public async listAiProviderKeyIds(): Promise<string[]> {
    return Object.keys((await this.readVault()).aiProviderApiKeys)
  }

  /** Saves one OpenAI-type AI provider token. */
  public async saveAiProviderApiKey(providerId: string, apiKey: string): Promise<void> {
    const vault = await this.readVault()
    vault.aiProviderApiKeys[providerId] = apiKey
    await this.writeVault(vault)
  }

  /** Removes one OpenAI-type AI provider token. */
  public async deleteAiProviderApiKey(providerId: string): Promise<void> {
    const vault = await this.readVault()
    delete vault.aiProviderApiKeys[providerId]
    await this.writeOrRemoveVault(vault)
  }

  /** Cleans up every stored secret for a deleted provider. */
  public async removeAiProvider(providerId: string): Promise<void> {
    await this.deleteAiProviderApiKey(providerId)
  }

  /** Reads persisted ChatGPT OAuth tokens from JSON, migrating legacy bin if needed. */
  public async getChatGptAuth(): Promise<ChatGptAuthTokens | null> {
    const fromJson = await this.readChatGptJson()
    if (fromJson) return fromJson
    const migrated = await this.tryMigrateLegacyChatGptAuth()
    return migrated
  }

  private async readChatGptJson(): Promise<ChatGptAuthTokens | null> {
    try {
      const content = await readFile(this.chatGptPath(), 'utf8')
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
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      if (error instanceof SyntaxError) return null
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
      try {
        await unlink(this.chatGptLegacyPath)
      } catch {}
      return tokens
    } catch {
      return null
    }
  }

  /** Saves ChatGPT OAuth tokens as plain JSON. */
  public async saveChatGptAuth(tokens: ChatGptAuthTokens): Promise<void> {
    await writeFile(this.chatGptPath(), JSON.stringify(tokens, null, 2), { mode: 0o600 })
  }

  /** Removes persisted ChatGPT OAuth tokens (both json and legacy bin). */
  public async deleteChatGptAuth(): Promise<void> {
    for (const target of [this.chatGptPath(), this.chatGptLegacyPath]) {
      await this.removeLegacyFile(target)
    }
  }

  /** Reads the JSON vault, migrating the legacy encrypted API key if needed. */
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
      await this.removeLegacyFile(this.legacyFilePath)
      return { apiKey, aiProviderApiKeys: {} }
    } catch {
      return null
    }
  }

  /** Reports whether the vault holds at least one secret. */
  private hasContent(vault: CredentialVault): boolean {
    return Boolean(vault.apiKey || Object.keys(vault.aiProviderApiKeys).length > 0)
  }

  /** Writes the vault as plain JSON. */
  private async writeVault(vault: CredentialVault): Promise<void> {
    await writeFile(this.filePath, JSON.stringify(vault, null, 2), { mode: 0o600 })
  }

  /** Writes a non-empty vault or removes the credential files (json + legacy bin). */
  private async writeOrRemoveVault(vault: CredentialVault): Promise<void> {
    if (this.hasContent(vault)) {
      await this.writeVault(vault)
      return
    }
    await this.removeLegacyFile(this.filePath)
    await this.removeLegacyFile(this.legacyFilePath)
  }

  /** Deletes a file while tolerating a missing path. */
  private async removeLegacyFile(target: string): Promise<void> {
    try {
      await unlink(target)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
}
