/**
 * Verifies that rapid settings writes are serialised without overwriting in-flight updates.
 */

import { describe, expect, it, vi } from 'vitest'
import SettingsPersistenceQueue from '../src/renderer/src/services/SettingsPersistenceQueue'
import { type AppSettings, type AppSettingsPatch, DEFAULT_SETTINGS } from '../src/shared/types'

describe('SettingsPersistenceQueue', () => {
  const makeSettings = (overrides: Partial<AppSettings> = {}): AppSettings => ({
    ...structuredClone(DEFAULT_SETTINGS),
    ...overrides,
  })

  it('serialises two concurrent patches so the second sees the first result', async () => {
    const queue = new SettingsPersistenceQueue()
    let durable = makeSettings()
    const persisted: AppSettings[] = []

    const persist = vi.fn(async (patch: AppSettingsPatch): Promise<AppSettings> => {
      durable = { ...durable, ...patch } as AppSettings
      persisted.push(durable)
      return durable
    })

    await Promise.all([
      queue.enqueue({ theme: 'light' }, persist),
      queue.enqueue({ logLevel: 'debug' }, persist),
    ])

    expect(persisted).toHaveLength(2)
    expect(persisted[1]).toMatchObject({ theme: 'light', logLevel: 'debug' })
  })

  it('recovers after a preceding write fails and uses the caller fallback', async () => {
    const queue = new SettingsPersistenceQueue()
    const failing = vi.fn(async (): Promise<AppSettings> => {
      throw new Error('disk full')
    })

    await expect(queue.enqueue({ theme: 'light' }, failing)).rejects.toThrow('disk full')

    const fallback = makeSettings({ theme: 'dark' })
    const result = await queue.enqueue({ logLevel: 'debug' }, async (patch) => ({
      ...fallback,
      ...patch,
    }))

    expect(result).toMatchObject({ theme: 'dark', logLevel: 'debug' })
  })

  it('forwards a successful result to the caller', async () => {
    const queue = new SettingsPersistenceQueue()
    const expected = makeSettings({ theme: 'light' })

    const result = await queue.enqueue({ theme: 'light' }, async () => expected)
    expect(result).toBe(expected)
  })
})
