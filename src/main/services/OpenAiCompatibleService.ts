/**
 * Implements OpenAI-compatible AI providers: model catalogs, OpenRouter and DeepSeek
 * balances, and streaming scan responses with optional image input.
 */

import type { AiModel, AiModelPricing, ApiBalance } from '@shared/types'
import { httpFetch } from '../http/http.fetch'
import type LoggerService from './LoggerService'

const MODEL_TIMEOUT_MS = 30_000
const SCAN_TIMEOUT_MS = 120_000
const OPENROUTER_CREDITS_URL = 'https://openrouter.ai/api/v1/credits'
const DEEPSEEK_BALANCE_URL = 'https://api.deepseek.com/user/balance'

/** Connection details for one OpenAI-type provider. */
export interface OpenAiConnection {
  providerId: string
  baseUrl: string
  apiKey: string
}

/** One streaming scan request sent to an OpenAI-compatible provider. */
export interface OpenAiStreamRequest {
  systemPrompt: string
  userInput: string
  imageDataUrl?: string | undefined
  model: string
  thinkingLevel: string
}

type JsonObject = Record<string, unknown>

/** Guards a value as a plain object. */
const asObject = (value: unknown): JsonObject | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonObject)
    : null

/** Parses a finite number from numeric or string input. */
const numericValue = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  return Number.isFinite(parsed) ? parsed : null
}

/** Appends the OpenAI-compatible `/v1` prefix while preserving URLs that already include it. */
export const normalizeOpenAiBaseUrl = (input?: string): string => {
  if (!input?.trim()) return 'https://api.openai.com/v1'
  const url = new URL(input.trim())
  url.search = ''
  url.hash = ''
  let pathname = url.pathname.replace(/\/+$/, '')
  pathname = pathname.replace(/\/chat\/completions\/?$/i, '')
  if (!pathname || pathname === '/') {
    pathname = '/v1'
  } else if (!/\/v\d+$/i.test(pathname)) {
    pathname = `${pathname}/v1`
  }
  url.pathname = pathname.replace(/\/{2,}/g, '/')
  return url.toString().replace(/\/+$/, '')
}

const NON_CHAT_MODEL_PATTERNS = [
  /embedding/i,
  /whisper/i,
  /dall-e/i,
  /tts/i,
  /moderation/i,
  /babbage/i,
  /davinci/i,
  /curie/i,
]

/** Normalizes a per-token USD price to USD per one million tokens. */
const pricePerMillion = (value: unknown): number | null => {
  const amount = numericValue(value)
  return amount !== null && amount >= 0 ? amount * 1_000_000 : null
}

/** Reads optional OpenRouter-style input/output pricing from one model record. */
const parseModelPricing = (value: unknown): AiModelPricing | undefined => {
  const pricing = asObject(value)
  if (!pricing) return undefined
  const prompt = pricePerMillion(pricing.prompt)
  const completion = pricePerMillion(pricing.completion)
  return prompt === null && completion === null ? undefined : { prompt, completion }
}

/** Converts an OpenAI-compatible `/models` payload into sorted model options. */
export const normalizeOpenAiModels = (payload: unknown): AiModel[] => {
  const root = asObject(payload)
  const records = Array.isArray(root?.data) ? root.data : Array.isArray(payload) ? payload : []
  const unique = new Map<string, AiModel>()
  for (const item of records) {
    const raw = asObject(item)
    if (!raw) continue
    const id = typeof raw.id === 'string' ? raw.id.trim() : ''
    if (!id || unique.has(id)) continue
    if (NON_CHAT_MODEL_PATTERNS.some((pattern) => pattern.test(id))) continue
    const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : id
    unique.set(id, {
      id,
      displayName: name,
      description: typeof raw.description === 'string' ? raw.description : '',
      isDefault: false,
      supportsThinking: false,
      thinkingVariants: [],
      pricing: parseModelPricing(raw.pricing),
    })
  }
  return [...unique.values()].sort((left, right) =>
    left.displayName.localeCompare(right.displayName),
  )
}

/** Parses the OpenRouter credits payload into its remaining USD credit. */
export const parseOpenRouterBalance = (payload: unknown): ApiBalance[] => {
  const data = asObject(asObject(payload)?.data)
  const totalCredits = numericValue(data?.total_credits)
  const totalUsage = numericValue(data?.total_usage)
  if (totalCredits === null || totalUsage === null) return []
  return [{ amount: totalCredits - totalUsage, units: 'USD' }]
}

/** Parses the DeepSeek balance payload into USD and non-zero CNY balances. */
export const parseDeepSeekBalance = (payload: unknown): ApiBalance[] => {
  const infos = asObject(payload)?.balance_infos
  if (!Array.isArray(infos)) return []
  const balances: ApiBalance[] = []
  for (const info of infos) {
    const record = asObject(info)
    const amount = numericValue(record?.total_balance)
    const currency = typeof record?.currency === 'string' ? record.currency.toUpperCase() : ''
    if (amount === null || !currency) continue
    if (currency === 'CNY' && amount === 0) continue
    balances.push({ amount, units: currency })
  }
  return balances
}

/** Returns the hostname of a URL, or an empty string when it cannot be parsed. */
const hostOf = (value: string): string => {
  try {
    return new URL(value).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** Returns true when the URL host equals or is a subdomain of the domain. */
const isHost = (host: string, domain: string): boolean =>
  host === domain || host.endsWith(`.${domain}`)

/** Builds the user message content for text-only or vision-capable providers. */
const buildUserContent = (request: OpenAiStreamRequest): unknown => {
  if (!request.imageDataUrl) return request.userInput || '.'
  const imageUrl = request.imageDataUrl.startsWith('data:')
    ? request.imageDataUrl
    : `data:image/png;base64,${request.imageDataUrl}`
  return [
    { type: 'text', text: request.userInput || 'Analyze this image.' },
    { type: 'image_url', image_url: { url: imageUrl } },
  ]
}

export default class OpenAiCompatibleService {
  /** Creates the OpenAI-type provider service. */
  public constructor(private readonly logger: LoggerService) {}

  /** Fetches the provider model catalog; throws when the endpoint rejects the request. */
  public async fetchModels(
    connectionOrBaseUrl: OpenAiConnection | string,
    apiKeyInput?: string,
  ): Promise<AiModel[]> {
    const connection: OpenAiConnection =
      typeof connectionOrBaseUrl === 'string'
        ? {
            providerId: 'openai',
            baseUrl: connectionOrBaseUrl,
            apiKey: apiKeyInput ?? '',
          }
        : connectionOrBaseUrl
    const response = await httpFetch(`${normalizeOpenAiBaseUrl(connection.baseUrl)}/models`, {
      headers: this.headers(connection.apiKey, false),
      signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
    })
    if (!response.ok) {
      const details = (await response.text().catch(() => '')).slice(0, 240)
      throw new Error(`Model fetch failed (${response.status}). ${details}`.trim())
    }
    const models = normalizeOpenAiModels((await response.json()) as unknown)
    if (models.length === 0) throw new Error('The provider returned no models.')
    return models
  }

  /** Retrieves OpenRouter or DeepSeek balances; other providers and failures return no data. */
  public async fetchBalance(
    connectionOrProviderId: OpenAiConnection | string,
    baseUrlInput?: string,
    apiKeyInput?: string,
  ): Promise<ApiBalance[]> {
    const connection: OpenAiConnection =
      typeof connectionOrProviderId === 'string'
        ? {
            providerId: connectionOrProviderId,
            baseUrl: baseUrlInput ?? '',
            apiKey: apiKeyInput ?? '',
          }
        : connectionOrProviderId
    const host = hostOf(connection.baseUrl)
    const kind =
      connection.providerId === 'openrouter' || isHost(host, 'openrouter.ai')
        ? 'openrouter'
        : connection.providerId === 'deepseek' || isHost(host, 'deepseek.com')
          ? 'deepseek'
          : null
    if (!kind || !connection.apiKey) return []
    try {
      const response = await httpFetch(
        kind === 'openrouter' ? OPENROUTER_CREDITS_URL : DEEPSEEK_BALANCE_URL,
        {
          headers: this.headers(connection.apiKey, false),
          signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
        },
      )
      if (!response.ok) return []
      const payload = (await response.json()) as unknown
      return kind === 'openrouter' ? parseOpenRouterBalance(payload) : parseDeepSeekBalance(payload)
    } catch (error) {
      this.logger.warn('OpenAiCompatible', 'Provider balance could not be retrieved.', error)
      return []
    }
  }

  /** Streams one scan response, retrying without optional parameters when rejected. */
  public async streamScan(
    connection: OpenAiConnection,
    request: OpenAiStreamRequest,
    onDelta: (delta: string) => void,
    signal: AbortSignal,
  ): Promise<string> {
    const body: Record<string, unknown> = {
      model: request.model,
      messages: [
        { role: 'system', content: request.systemPrompt || '.' },
        { role: 'user', content: buildUserContent(request) },
      ],
      stream: true,
    }
    if (request.thinkingLevel && request.thinkingLevel !== 'off') {
      body.reasoning_effort = request.thinkingLevel
    }

    const timeoutSignal = AbortSignal.timeout(SCAN_TIMEOUT_MS)
    const activeSignal = AbortSignal.any([signal, timeoutSignal])
    const endpoint = `${normalizeOpenAiBaseUrl(connection.baseUrl)}/chat/completions`
    const send = (): Promise<Response> =>
      httpFetch(endpoint, {
        method: 'POST',
        headers: this.headers(connection.apiKey, true),
        body: JSON.stringify(body),
        signal: activeSignal,
      })

    let response = await send()
    if (
      !response.ok &&
      (response.status === 400 || response.status === 422) &&
      body.reasoning_effort
    ) {
      await response.body?.cancel().catch(() => undefined)
      this.logger.warn(
        'OpenAiCompatible',
        'Provider rejected reasoning_effort; retrying without it.',
        {
          providerId: connection.providerId,
          status: response.status,
        },
      )
      delete body.reasoning_effort
      response = await send()
    }
    if (!response.ok) {
      const details = (await response.text().catch(() => '')).slice(0, 240)
      throw new Error(`AI provider request failed (${response.status}). ${details}`.trim())
    }
    if (!response.body) throw new Error('The AI provider returned an empty response stream.')

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let answer = ''
    const handleLine = (line: string): void => {
      const delta = this.parseSseLine(line)
      if (!delta) return
      answer += delta
      onDelta(delta)
    }
    try {
      while (true) {
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
        const result = await reader.read()
        buffer += decoder.decode(result.value, { stream: !result.done })
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ''
        for (const line of lines) handleLine(line)
        if (result.done) break
      }
      handleLine(buffer)
    } finally {
      reader.releaseLock()
    }
    const finalAnswer = answer.trim()
    if (!finalAnswer) throw new Error('The AI provider returned no answer text.')
    return finalAnswer
  }

  /** Extracts visible content from one chat-completion SSE line and surfaces stream errors. */
  private parseSseLine(line: string): string {
    const value = line.trim()
    if (!value.startsWith('data:')) return ''
    const data = value.slice(5).trim()
    if (!data || data === '[DONE]') return ''
    let payload: JsonObject | null
    try {
      payload = asObject(JSON.parse(data) as unknown)
    } catch {
      return ''
    }
    if (!payload) return ''
    const error = asObject(payload.error)
    if (error) {
      throw new Error(
        typeof error.message === 'string' ? error.message : 'The AI provider returned an error.',
      )
    }
    const choices = Array.isArray(payload.choices) ? payload.choices : []
    const delta = asObject(asObject(choices[0])?.delta)
    return typeof delta?.content === 'string' ? delta.content : ''
  }

  /** Creates authenticated JSON request headers. */
  private headers(apiKey: string, stream: boolean): Record<string, string> {
    return {
      Accept: stream ? 'text/event-stream' : 'application/json',
      ...(stream ? { 'Content-Type': 'application/json' } : {}),
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    }
  }
}
