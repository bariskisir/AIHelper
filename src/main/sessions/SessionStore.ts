import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { SCAN_MODES, THINKING_LEVEL_MAX_LENGTH, VERBOSITY_LEVELS } from '@shared/constants'
import type { SessionDocument, SessionItem, SessionSummary } from '@shared/types'
import { z } from 'zod'

const sessionItemSchema = z.object({
  id: z.uuid(),
  scanMode: z.enum(SCAN_MODES),
  provider: z.string().trim().min(1).max(100),
  model: z.string().max(200),
  thinkingLevel: z.string().trim().min(1).max(THINKING_LEVEL_MAX_LENGTH),
  verbosity: z.enum(VERBOSITY_LEVELS),
  systemPromptPreset: z.string().max(100),
  systemPromptText: z.string().max(10_000),
  input: z.string().max(200_000),
  output: z.string().max(200_000),
  imageDataUrl: z.string().max(50_000_000).optional(),
  createdAt: z.iso.datetime(),
})

const sessionDocumentSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1).max(200),
  isDefaultTitle: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  item: sessionItemSchema.nullable().optional(),
})

const DEFAULT_SESSION_TITLE = 'New Session'

const assertSessionId = (id: string): void => {
  if (!z.uuid().safeParse(id).success) throw new Error('Invalid session identifier.')
}

export class SessionStore {
  private readonly sessionsPath: string
  private readonly fileOperationTails = new Map<string, Promise<void>>()

  public constructor(private readonly rootPath: string) {
    this.sessionsPath = join(rootPath, 'sessions')
  }

  public async initialize(): Promise<void> {
    await mkdir(this.rootPath, { recursive: true })
    await mkdir(this.sessionsPath, { recursive: true })
    await this.removeObsoleteTemporaryFiles(this.sessionsPath)
  }

  public async listSessions(): Promise<SessionSummary[]> {
    const entries = await readdir(this.sessionsPath, { withFileTypes: true })
    const files = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .sort((left, right) => right.name.localeCompare(left.name))
    const summaries = await Promise.all(
      files.map(async (file) => {
        const document = await this.tryReadSession(join(this.sessionsPath, file.name))
        if (!document) return null
        const preview = (document.item?.input ?? '').slice(0, 120)
        const summary: SessionSummary = {
          id: document.id,
          title: document.title,
          isDefaultTitle: document.isDefaultTitle,
          createdAt: document.createdAt,
          updatedAt: document.updatedAt,
          hasItem: Boolean(document.item),
          preview: preview || document.title,
          scanMode: document.item?.scanMode ?? null,
        }
        return summary
      }),
    )
    return summaries.filter((summary): summary is SessionSummary => summary !== null)
  }

  public async createSession(): Promise<SessionDocument> {
    const now = new Date().toISOString()
    const document: SessionDocument = {
      id: randomUUID(),
      title: DEFAULT_SESSION_TITLE,
      isDefaultTitle: true,
      createdAt: now,
      updatedAt: now,
      item: null,
    }
    await this.writeSession(document)
    return document
  }

  public async getSession(id: string): Promise<SessionDocument> {
    assertSessionId(id)
    return this.withFileLock(this.sessionPath(id), () =>
      this.readSessionUnlocked(this.sessionPath(id)),
    )
  }

  public async setSessionItem(id: string, item: SessionItem): Promise<SessionDocument> {
    assertSessionId(id)
    const filePath = this.sessionPath(id)
    return this.withFileLock(filePath, async () => {
      const document = await this.readSessionUnlocked(filePath)
      document.item = item
      document.updatedAt = new Date().toISOString()
      if (document.isDefaultTitle) {
        const preview = item.input.trim() || item.scanMode
        document.title = preview.slice(0, 80) || document.title
        document.isDefaultTitle = false
      }
      const validated = sessionDocumentSchema.parse(document)
      await this.writeJsonFileUnlocked(filePath, validated)
      return validated
    })
  }

  public async renameSession(id: string, title: string): Promise<SessionDocument> {
    assertSessionId(id)
    const normalizedTitle = title.trim().slice(0, 200)
    if (!normalizedTitle) throw new Error('Session title cannot be empty.')
    return this.updateSession(id, (document) => {
      document.title = normalizedTitle
      document.isDefaultTitle = false
      document.updatedAt = new Date().toISOString()
    })
  }

  public async deleteAllSessions(): Promise<SessionSummary[]> {
    const entries = await readdir(this.sessionsPath, { withFileTypes: true })
    await Promise.allSettled(
      entries
        .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
        .map((entry) =>
          this.withFileLock(join(this.sessionsPath, entry.name), async () => {
            try {
              await unlink(join(this.sessionsPath, entry.name))
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
            }
          }),
        ),
    )
    await this.createSession()
    return this.listSessions()
  }

  public async deleteSession(id: string): Promise<SessionSummary[]> {
    assertSessionId(id)
    const filePath = this.sessionPath(id)
    await this.withFileLock(filePath, async () => {
      try {
        await unlink(filePath)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    })
    let list = await this.listSessions()
    if (list.length === 0) {
      await this.createSession()
      list = await this.listSessions()
    }
    return list
  }

  private async tryReadSession(filePath: string): Promise<SessionDocument | null> {
    try {
      return await this.withFileLock(filePath, () => this.readSessionUnlocked(filePath))
    } catch {
      return null
    }
  }

  private async updateSession(
    id: string,
    update: (document: SessionDocument) => void,
  ): Promise<SessionDocument> {
    assertSessionId(id)
    const filePath = this.sessionPath(id)
    return this.withFileLock(filePath, async () => {
      const document = await this.readSessionUnlocked(filePath)
      update(document)
      const validated = sessionDocumentSchema.parse(document)
      await this.writeJsonFileUnlocked(filePath, validated)
      return validated
    })
  }

  private async writeSession(document: SessionDocument): Promise<void> {
    const validated = sessionDocumentSchema.parse(document)
    await this.writeJsonFile(this.sessionPath(validated.id), validated)
  }

  private async readSessionUnlocked(filePath: string): Promise<SessionDocument> {
    const value: unknown = JSON.parse(await readFile(filePath, 'utf8'))
    return sessionDocumentSchema.parse(value)
  }

  private sessionPath(id: string): string {
    return join(this.sessionsPath, `${id}.json`)
  }

  private async writeJsonFile(filePath: string, value: unknown): Promise<void> {
    await this.withFileLock(filePath, () => this.writeJsonFileUnlocked(filePath, value))
  }

  private async writeJsonFileUnlocked(filePath: string, value: unknown): Promise<void> {
    await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  }

  private async withFileLock<T>(filePath: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.fileOperationTails.get(filePath) ?? Promise.resolve()
    let release = (): void => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const tail = previous.catch(() => undefined).then(() => gate)
    this.fileOperationTails.set(filePath, tail)
    await previous.catch(() => undefined)
    try {
      return await operation()
    } finally {
      release()
      if (this.fileOperationTails.get(filePath) === tail) this.fileOperationTails.delete(filePath)
    }
  }

  private async removeObsoleteTemporaryFiles(directoryPath: string): Promise<void> {
    const entries = await readdir(directoryPath, { withFileTypes: true })
    await Promise.allSettled(
      entries
        .filter((entry) => entry.isFile() && entry.name.endsWith('.tmp'))
        .map((entry) => unlink(join(directoryPath, entry.name))),
    )
  }
}
