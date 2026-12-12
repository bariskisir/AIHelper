/**
 * Verifies OpenAI-compatible URL, model-catalog, and balance normalization helpers.
 */

import { describe, expect, it } from 'vitest'
import {
  normalizeOpenAiBaseUrl,
  normalizeOpenAiModels,
  parseDeepSeekBalance,
  parseOpenRouterBalance,
} from '../src/main/services/OpenAiCompatibleService'

describe('normalizeOpenAiBaseUrl', () => {
  it('appends a version prefix to bare provider hosts', () => {
    expect(normalizeOpenAiBaseUrl('https://api.deepseek.com')).toBe('https://api.deepseek.com/v1')
  })

  it('keeps existing version segments and strips chat completions suffixes', () => {
    expect(normalizeOpenAiBaseUrl('https://openrouter.ai/api/v1')).toBe(
      'https://openrouter.ai/api/v1',
    )
    expect(normalizeOpenAiBaseUrl('https://api.openai.com/v1/chat/completions')).toBe(
      'https://api.openai.com/v1',
    )
  })

  it('removes query strings and hash fragments', () => {
    expect(normalizeOpenAiBaseUrl('https://example.com/v1?token=1#fragment')).toBe(
      'https://example.com/v1',
    )
  })

  it('falls back to the OpenAI API for empty input', () => {
    expect(normalizeOpenAiBaseUrl('')).toBe('https://api.openai.com/v1')
    expect(normalizeOpenAiBaseUrl(undefined)).toBe('https://api.openai.com/v1')
  })
})

describe('normalizeOpenAiModels', () => {
  it('maps and sorts chat models while filtering non-chat endpoints', () => {
    const models = normalizeOpenAiModels({
      data: [
        { id: 'zeta-chat', name: 'Zeta' },
        { id: 'text-embedding-3-small' },
        { id: 'alpha-chat' },
        { id: 'alpha-chat', name: 'Duplicate' },
      ],
    })

    expect(models.map((model) => model.id)).toEqual(['alpha-chat', 'zeta-chat'])
    expect(models[0]).toMatchObject({
      displayName: 'alpha-chat',
      supportsThinking: false,
      thinkingVariants: [],
    })
    expect(models[1]?.displayName).toBe('Zeta')
  })

  it('accepts a bare array payload and tolerates malformed entries', () => {
    const models = normalizeOpenAiModels([null, { id: '  ' }, { id: 'model-a' }])

    expect(models).toHaveLength(1)
    expect(models[0]?.id).toBe('model-a')
  })

  it('returns an empty list for unknown payload shapes', () => {
    expect(normalizeOpenAiModels(null)).toEqual([])
    expect(normalizeOpenAiModels({ data: 'nope' })).toEqual([])
  })

  it('converts per-token pricing to USD per million tokens', () => {
    const models = normalizeOpenAiModels({
      data: [
        { id: 'priced-model', pricing: { prompt: '0.000001', completion: 0.000002 } },
        { id: 'free-model', pricing: { prompt: 0, completion: 0 } },
        { id: 'unpriced-model', pricing: { prompt: 'nope' } },
      ],
    })
    const byId = new Map(models.map((model) => [model.id, model]))

    expect(byId.get('priced-model')?.pricing).toEqual({ prompt: 1, completion: 2 })
    expect(byId.get('free-model')?.pricing).toEqual({ prompt: 0, completion: 0 })
    expect(byId.get('unpriced-model')?.pricing).toBeUndefined()
  })
})

describe('parseOpenRouterBalance', () => {
  it('subtracts usage from purchased credits', () => {
    expect(parseOpenRouterBalance({ data: { total_credits: 20, total_usage: 7.5 } })).toEqual([
      { amount: 12.5, units: 'USD' },
    ])
  })

  it('returns no balance when credit fields are missing', () => {
    expect(parseOpenRouterBalance({ data: { total_credits: 20 } })).toEqual([])
    expect(parseOpenRouterBalance(null)).toEqual([])
  })
})

describe('parseDeepSeekBalance', () => {
  it('returns non-zero balances with upper-case currency codes', () => {
    expect(
      parseDeepSeekBalance({
        balance_infos: [
          { total_balance: '1.25', currency: 'usd' },
          { total_balance: 0, currency: 'CNY' },
        ],
      }),
    ).toEqual([{ amount: 1.25, units: 'USD' }])
  })

  it('returns no balance for malformed payloads', () => {
    expect(parseDeepSeekBalance({ balance_infos: 'nope' })).toEqual([])
    expect(
      parseDeepSeekBalance({ balance_infos: [{ total_balance: 'x', currency: 'USD' }] }),
    ).toEqual([])
  })
})
