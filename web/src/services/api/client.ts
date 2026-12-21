import { android } from '../../app/android.js'
import { translate, type TranslationMessage } from '../../i18n/index.js'
import {
  diagBegin,
  toDiagErrorInfo,
  type DiagFrame,
  type DiagHandle,
  type DiagUsage,
} from '../diagStore.js'
import { CHAT_API_PATHS, resolveChatEndpoint, type ChatConfig } from './chatConfig.js'
import {
  openAIRequest,
  readOpenAIFrame,
  type ClientToolExecution,
  type ClientToolExecutor,
  type ResponsesToolCall,
} from './openaiChat.js'
import { readMessageEvent } from './parseEvent.js'
import { readServerSentEvents } from './sse.js'
import type {
  ApiErrorBody,
  CreateMessageRequest,
  FileObject,
  FilePurpose,
  MessageStreamEvent,
  MessageUsage,
  ServerToolUseBlock,
  StopReason,
  WebFetchToolResultBlock,
  WebSearchToolResultBlock,
} from './types.js'

/** 构建期 API 地址，默认 https://api.deepseek.com；本地开发支持开发服务器代理 */
export const API_ORIGIN = __API_ORIGIN__
/** Anthropic 兼容接口的前缀 */
const ANTHROPIC_BASE_URL = `${API_ORIGIN}/anthropic/v1`
/** 引用 Files API 上传的图片、调用 Anthropic 兼容 Files API 时必须携带 */
const FILES_BETA = 'files-api-2025-04-14'

/**
 * OpenCode Go（opencode.ai）要求每个对话的请求带稳定的 x-opencode-session 头，
 * 否则会返回「Request is missing x-opencode-session and cannot be routed efficiently」。
 * 仅对 opencode.ai 的地址发送，避免影响其它服务商。
 */
const DEFAULT_OPENCODE_SESSION = `dsr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

const isOpenCodeEndpoint = (endpoint: string): boolean => {
  try {
    const host = new URL(endpoint).hostname.toLowerCase()
    return host === 'opencode.ai' || host.endsWith('.opencode.ai')
  } catch {
    return false
  }
}

const openCodeHeaders = (
  endpoint: string,
  sessionId?: string
): Record<string, string> =>
  isOpenCodeEndpoint(endpoint)
    ? { 'x-opencode-session': sessionId && sessionId !== '' ? sessionId : DEFAULT_OPENCODE_SESSION }
    : {}

export type ApiErrorKind =
  /** 非 2xx 响应 */
  | 'http'
  /** 流中返回的错误帧（如等待生成超时），随后连接关闭 */
  | 'stream'
  /** 请求没有到达服务端（断网、跨域被拦截等） */
  | 'network'
  /** 流在 message_stop 之前结束 */
  | 'interrupted'
  /** 响应不符合协议（如非 SSE 响应） */
  | 'protocol'

export class ApiError extends Error {
  readonly localMessage?: TranslationMessage

  constructor(
    readonly kind: ApiErrorKind,
    message: string | TranslationMessage,
    readonly status?: number,
    readonly code?: string
  ) {
    super(typeof message === 'string' ? message : translate(message.key, message.params))
    this.name = 'ApiError'
    this.localMessage = typeof message === 'string' ? undefined : message
  }
}

const isErrorBody = (value: unknown): value is ApiErrorBody =>
  typeof value === 'object' &&
  value !== null &&
  'error' in value &&
  typeof (value as ApiErrorBody).error?.message === 'string'

const readErrorResponse = async (
  response: Response,
  kind: 'http' | 'protocol' = 'http',
  fallback = response.statusText
): Promise<ApiError> => {
  const text = await response.text().catch(() => '')
  let message = text || fallback
  let code: string | undefined
  try {
    const body: unknown = JSON.parse(text)
    if (isErrorBody(body)) {
      message = body.error.message
      code = typeof body.error.code === 'string' ? body.error.code : undefined
    }
  } catch {
    // 非 JSON 响应体直接展示原文
  }
  return new ApiError(kind, message, response.status, code)
}

export const request = async (url: string, init: RequestInit): Promise<Response> => {
  let response: Response
  try {
    response = await fetch(url, init)
  } catch (error) {
    if (init.signal?.aborted) {
      throw error
    }
    throw new ApiError('network', error instanceof Error ? error.message : String(error))
  }
  if (!response.ok) {
    throw await readErrorResponse(response)
  }
  return response
}

const anthropicHeaders = (apiKey: string, beta: boolean): Record<string, string> => ({
  // DeepSeek 兼容接口的鉴权方式，也可使用 Authorization: Bearer。
  'x-api-key': apiKey,
  // Files API 和通过 file_id 引用图片时必传；纯文本聊天无需携带。
  ...(beta ? { 'anthropic-beta': FILES_BETA } : {}),
})

/** 用 GET /models 校验 API Key（不产生费用） */
export const verifyApiKey = async (apiKey: string, signal?: AbortSignal): Promise<void> => {
  await request(`${API_ORIGIN}/models`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}` },
    signal,
  })
}

/**
 * POST /anthropic/v1/files 上传附件（不设过期时间，会话里的历史附件一直可用）。
 * purpose 为 null 时不传该字段（图片）；purpose 必须排在 file 之前。
 */
export const uploadFile = async (
  apiKey: string,
  file: File,
  purpose: FilePurpose | null,
  signal?: AbortSignal,
  expiresAfterSeconds?: number
): Promise<FileObject> => {
  const form = new FormData()
  if (purpose) {
    form.append('purpose', purpose)
  }
  // Files API 要求 purpose 在 file 之前；expires_after 也必须在 file 之前。
  if (expiresAfterSeconds !== undefined) {
    form.append('expires_after[anchor]', 'created_at')
    form.append('expires_after[seconds]', String(expiresAfterSeconds))
  }
  form.append('file', file)
  const response = await request(`${ANTHROPIC_BASE_URL}/files`, {
    method: 'POST',
    headers: anthropicHeaders(apiKey, true),
    body: form,
    signal,
  })
  return (await response.json()) as FileObject
}

/** DELETE /anthropic/v1/files/{file_id} */
export const deleteFile = async (
  apiKey: string,
  fileId: string,
  signal?: AbortSignal
): Promise<void> => {
  await request(`${ANTHROPIC_BASE_URL}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: anthropicHeaders(apiKey, true),
    signal,
  })
}

const hasFile = (body: CreateMessageRequest) =>
  body.messages.some(
    (message) =>
      message.role === 'user' &&
      typeof message.content !== 'string' &&
      message.content.some((block) => block.type !== 'text' && block.source.type === 'file')
  )

const openMessageStream = (apiKey: string, body: CreateMessageRequest, signal: AbortSignal) =>
  request(`${ANTHROPIC_BASE_URL}/messages`, {
    method: 'POST',
    headers: {
      ...anthropicHeaders(apiKey, hasFile(body)),
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({ ...body, stream: true }),
    signal,
  })

const DEEPSEEK_EXTENSION_UNAVAILABLE =
  /\b(?:server-side tool calls|deepseek_web_search|deepseek_read_url|title generation)\b.*\bunavailable for model\b/i

const DEEPSEEK_EXTENSION_INPUT_TOO_LONG =
  /\buser input too long, \d+ tokens exceeds max 32768 tokens\b/i

const stripDeepSeekExtensions = (body: CreateMessageRequest): CreateMessageRequest => ({
  ...body,
  tools: undefined,
  safety_check: undefined,
  title: undefined,
  messages: body.messages.map((message) => {
    if (message.role !== 'assistant') {
      return message
    }
    return {
      ...message,
      content: message.content.filter(
        (block) => block.type === 'text' || block.type === 'thinking'
      ),
    }
  }),
})

const withDeepSeekExtensionsFallback = (
  body: CreateMessageRequest,
  send: (requestBody: CreateMessageRequest) => Promise<Response>,
  onExtensionsFallback?: () => void
) =>
  send(body).catch((error: unknown) => {
    if (
      !(body.tools?.length || body.safety_check || body.title?.enabled) ||
      !(error instanceof ApiError) ||
      error.status !== 400 ||
      !(
        DEEPSEEK_EXTENSION_INPUT_TOO_LONG.test(error.message) ||
        DEEPSEEK_EXTENSION_UNAVAILABLE.test(error.message)
      )
    ) {
      throw error
    }
    onExtensionsFallback?.()
    // 扩展模式在生成前被拒绝时，用同一协议的基础模式发送同一上下文。
    return send(stripDeepSeekExtensions(body))
  })

/**
 * POST /anthropic/v1/messages（stream: true），逐个产出流式事件，收到 message_stop 时结束。
 * ping、保活注释与无法解析的内容不产出；中止请求时抛出 signal 的 AbortError。
 */
async function* streamMessage(
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal,
  onExtensionsFallback?: () => void,
  diag?: DiagHandle
) {
  const response = await withDeepSeekExtensionsFallback(
    body,
    (requestBody) => openMessageStream(apiKey, requestBody, signal),
    onExtensionsFallback
  )
  diag?.response({
    status: response.status,
    contentType: response.headers.get('Content-Type') ?? '',
  })
  let text = 0
  let thinking = 0
  let events = 0
  let completed = false
  try {
    for await (const event of readAnthropicStream(response, signal)) {
      events += 1
      if (event.type === 'content_block_delta') {
        if (event.delta.type === 'text_delta') {
          text += event.delta.text.length
        } else if (event.delta.type === 'thinking_delta') {
          thinking += event.delta.thinking.length
        }
      }
      yield event
    }
    completed = true
  } finally {
    diag?.push({
      round: 1,
      kind: 'messages',
      first: '(DeepSeek Anthropic Messages SSE)',
      last: `events=${events} text=${text} thinking=${thinking}`,
      frames: events,
      tools: 0,
      textChars: text,
      thinkingChars: thinking,
      complete: completed,
      nonSse: '',
    })
  }
}

/**
 * 诊断采样：把每轮的首/末帧原文与字段命中情况同时打进日志和诊断面板。
 *
 * 目的：第三方服务商返回的 SSE 形态差异很大，只靠读代码无法确定正文藏在
 * 哪个字段。有了这几行，一次复现就能定位，不必反复猜测性改动。
 */
const logStreamSample = (
  tag: string,
  round: number,
  first: string,
  last: string,
  stats: string,
  diag?: DiagHandle
): void => {
  console.info(
    `[ChatStream]${tag} 轮${round} 统计 ${stats}\n` +
      `[ChatStream]${tag} 轮${round} 首帧 ${first}\n` +
      `[ChatStream]${tag} 轮${round} 末帧 ${last}`
  )
  diag?.push({ round, kind: tag.trim(), first, last, ...parseStats(stats) })
}

/** 把统计串解析回结构化字段，避免调用点重复传参 */
const parseStats = (stats: string): Omit<DiagFrame, 'round' | 'kind' | 'first' | 'last'> => {
  const num = (key: string): number => {
    const match = new RegExp(`${key}=(\\d+)`).exec(stats)
    return match && match.length > 1 ? Number(match[1]) : 0
  }
  return {
    frames: num('帧'),
    tools: num('工具'),
    textChars: num('解析正文'),
    thinkingChars: num('解析思考'),
    complete: stats.includes('complete=true'),
    nonSse: '',
  }
}

async function* readStreamPayloads(response: Response, signal: AbortSignal, tag = '') {
  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.body || !contentType.toLowerCase().includes('text/event-stream')) {
    // 第三方服务商没返回 SSE（stream:true 被忽略）时，这里是最关键的判据点。
    console.info(
      `[ChatStream]${tag} 非 SSE 响应 contentType=${contentType || '(空)'} status=${response.status}`
    )
    throw await readErrorResponse(response, 'protocol', '')
  }
  try {
    for await (const { event: eventName, data } of readServerSentEvents(response.body, signal)) {
      signal.throwIfAborted()
      if (data === '[DONE]') {
        yield { done: true } as const
        return
      }
      let payload: unknown
      try {
        payload = JSON.parse(data)
      } catch {
        if (eventName !== 'error') {
          continue
        }
      }
      if (isErrorBody(payload)) {
        const { message, code } = payload.error
        throw new ApiError('stream', message, undefined, typeof code === 'string' ? code : undefined)
      }
      if (eventName === 'error' && !payload) {
        throw new ApiError('stream', data)
      }
      yield { done: false, payload, eventName, data } as const
    }
  } catch (error) {
    if (signal.aborted || error instanceof ApiError) {
      throw error
    }
    // 读流途中底层网络错误（连接重置/中断）统一归为 network，供上层自动重试或续写。
    throw new ApiError('network', error instanceof Error ? error.message : String(error))
  }
  signal.throwIfAborted()
}

async function* readAnthropicStream(response: Response, signal: AbortSignal) {
  /** message_start 给输入与缓存，message_delta 可能只给输出：合并后再下发，避免覆盖丢字段 */
  let usage: MessageUsage | undefined
  for await (const frame of readStreamPayloads(response, signal)) {
    if (frame.done) {
      break
    }
    const { payload, eventName, data } = frame
    if (eventName === 'error') {
      const detail = payload as { error?: { message?: unknown; type?: unknown } } | null
      const error = detail?.error
      throw new ApiError(
        'stream',
        typeof error?.message === 'string' ? error.message : data,
        undefined,
        typeof error?.type === 'string' ? error.type : undefined
      )
    }
    const raw = readMessageEvent(payload)
    if (!raw) {
      continue
    }
    let event = raw
    if (raw.type === 'message_start') {
      usage = mergeUsage(usage, raw.message.usage)
    } else if (raw.type === 'message_delta') {
      usage = mergeUsage(usage, raw.usage)
      event = usage ? { ...raw, usage } : raw
    }
    yield event
    if (event.type === 'message_stop') {
      return
    }
  }
  // 服务端没有提供错误内容时保持为空，不推测断流原因。
  throw new ApiError('interrupted', '')
}

const customMessagesRequest = ({ model, system, messages, max_tokens }: CreateMessageRequest) => ({
  model,
  system: system || undefined,
  max_tokens,
  messages: messages.flatMap((message): CreateMessageRequest['messages'] => {
    if (message.role === 'latest_reminder') {
      return []
    }
    if (message.role === 'assistant') {
      const content = message.content.filter((block) => block.type === 'text')
      return content.length ? [{ ...message, content }] : []
    }
    return [message]
  }),
  stream: true,
})

type NativeChatEvent = { id: string } & (
  | { type: 'headers'; status: number; mime: string }
  | { type: 'data'; bytes: string }
  | { type: 'error'; message?: string; code?: number }
  | { type: 'end' }
)

const openAndroidChat = (
  device: NonNullable<typeof android>,
  config: ChatConfig,
  body: string,
  signal: AbortSignal,
  diag?: DiagHandle,
  sessionId?: string
) => {
  /** 记录原生桥投递节奏，判断「一口气输出」出在桥还是渲染 */
  const diagDataPace = (bytes: number): void => {
    diag?.dataChunk(bytes)
  }
  let id: string | null = null
  let headersReceived = false
  let receiver: ReadableStreamDefaultController<Uint8Array>
  let resolve: (response: Response) => void
  let reject: (error: unknown) => void
  const response = new Promise<Response>((accept, fail) => {
    resolve = accept
    reject = fail
  })
  const close = () => {
    window.removeEventListener('android-custom-chat', onChunk)
    signal.removeEventListener('abort', onAbort)
    if (id) {
      device.cancelChatRequest(id)
      id = null
    }
  }
  const stream = new ReadableStream<Uint8Array>({
    start: (controller) => {
      receiver = controller
    },
    cancel: close,
  })
  const fail = (error: unknown) => {
    close()
    if (headersReceived) {
      receiver.error(error)
    } else {
      reject(error)
    }
  }
  const onAbort = () => fail(signal.reason)
  const onChunk = (event: Event) => {
    const chunk = (event as CustomEvent<NativeChatEvent>).detail
    if (chunk?.id !== id) {
      return
    }
    switch (chunk.type) {
      case 'headers': {
        headersReceived = true
        diag?.response({ status: chunk.status, contentType: chunk.mime })
        const bodyStream = chunk.status === 204 || chunk.status === 205 ? null : stream
        resolve(
          new Response(bodyStream, {
            status: chunk.status,
            headers: { 'Content-Type': chunk.mime },
          })
        )
        break
      }
      case 'data':
        receiver.enqueue(Uint8Array.from(atob(chunk.bytes), (char) => char.charCodeAt(0)))
        diagDataPace(chunk.bytes.length)
        break
      case 'end':
        close()
        receiver.close()
        break
      case 'error': {
        // 原生在服务端已应答但状态码非 2xx 时会先补发 headers 并带上真实
        // 状态码。用它构造错误，避免把鉴权/限流/参数错误误报成「网络异常」。
        // 没有 HTTP 状态码的错误来自传输层（连接重置、读流失败等），按网络错误处理，
        // 不再把原生 BusinessError 的整段 JSON 原样显示到回答区。
        const status = typeof chunk.code === 'number' ? chunk.code : undefined
        fail(
          status !== undefined
            ? new ApiError(
                'http',
                chunk.message ?? '',
                status,
                `http_${status}`
              )
            : new ApiError('network', chunk.message ?? '')
        )
        break
      }
    }
  }
  window.addEventListener('android-custom-chat', onChunk)
  signal.addEventListener('abort', onAbort, { once: true })
  id = device.beginChatRequest(
    config.endpoint,
    config.format,
    body,
    config.providerId ?? '',
    sessionId ?? ''
  )
  if (!id) {
    fail(new ApiError('protocol', { key: 'advancedConnectionChanged' }))
  }
  return { response, close }
}

export const streamChatMessage = (
  config: ChatConfig,
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal,
  toolExecutor?: ClientToolExecutor,
  sessionId?: string,
  options?: { onExtensionsFallback?: () => void }
) => {
  const external = Boolean(config.endpoint)
  const targetConfig: ChatConfig = external
    ? {
        ...config,
        // 服务商地址可能只填了 base URL（如 OpenCode Go 的 .../openai/v1），
        // 这里按协议格式补全 /chat/completions、/responses 或 /messages。
        endpoint: resolveChatEndpoint(config.endpoint, config.format),
      }
    : config
  const endpoint = external
    ? targetConfig.endpoint
    : config.format === 'messages'
      ? `${ANTHROPIC_BASE_URL}/messages`
      : `${API_ORIGIN}${CHAT_API_PATHS[config.format]}`
  const diag = diagBegin({
    endpoint,
    format: config.format,
    toolProtocol: config.toolProtocol ?? 'none',
    model: body.model,
    stream: true,
    hasTools: Boolean(toolExecutor && body.search),
    providerKind: external ? 'external' : 'deepseek',
    providerName: external ? config.name || 'External' : 'DeepSeek',
    providerId: config.providerId ?? (external ? '' : 'deepseek'),
    sessionId: sessionId ?? '',
    requestDetail: `messages=${body.messages.length} max_tokens=${body.max_tokens} thinking=${
      body.thinking.type
    } search=${Boolean(body.search)} serverTools=${body.tools?.length ?? 0} safety_check=${Boolean(
      body.safety_check
    )} title=${Boolean(body.title?.enabled)}`,
  })
  if (config.endpoint) {
    if (toolExecutor && body.search) {
      if (targetConfig.format === 'responses' && targetConfig.toolProtocol === 'openai-responses') {
        return withDiagFinish(
          streamResponsesWithTools(targetConfig, body, signal, toolExecutor, diag, sessionId),
          diag
        )
      }
      if (targetConfig.format === 'chat' && targetConfig.toolProtocol === 'openai-chat') {
        return withDiagFinish(
          streamChatWithTools(targetConfig, body, signal, toolExecutor, diag, sessionId),
          diag
        )
      }
      if (targetConfig.format === 'messages' && targetConfig.toolProtocol === 'anthropic-messages') {
        return withDiagFinish(
          streamAnthropicWithTools(targetConfig, body, signal, toolExecutor, diag, sessionId),
          diag
        )
      }
    }
    return withDiagFinish(
      streamCompatibleMessage(
        targetConfig,
        body,
        signal,
        false,
        sessionId,
        options?.onExtensionsFallback,
        diag
      ),
      diag
    )
  }
  if (config.format === 'messages') {
    return withDiagFinish(
      streamMessage(apiKey, body, signal, options?.onExtensionsFallback, diag),
      diag
    )
  }
  const apiEndpoint = `${API_ORIGIN}${CHAT_API_PATHS[config.format]}`
  return withDiagFinish(
    streamCompatibleMessage(
      { ...config, endpoint: apiEndpoint, apiKey },
      body,
      signal,
      true,
      sessionId,
      options?.onExtensionsFallback,
      diag
    ),
    diag
  )
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const isString = (value: unknown): value is string => typeof value === 'string'
const asString = (value: unknown) => (typeof value === 'string' ? value : undefined)
const record = (value: unknown): Record<string, unknown> =>
  isRecord(value) ? value : {}

/**
 * 合并同一轮里的多次 usage 报告：Anthropic 的 message_start 带输入/缓存，
 * message_delta 带累计输出，两者各取非零字段。
 */
const mergeUsage = (
  base: MessageUsage | undefined,
  next: MessageUsage | undefined
): MessageUsage | undefined => {
  if (!next) {
    return base
  }
  if (!base) {
    return { ...next }
  }
  const merged: MessageUsage = {
    input_tokens: next.input_tokens || base.input_tokens,
    cache_creation_input_tokens:
      next.cache_creation_input_tokens || base.cache_creation_input_tokens,
    cache_read_input_tokens: next.cache_read_input_tokens || base.cache_read_input_tokens,
    output_tokens: Math.max(base.output_tokens, next.output_tokens),
  }
  const reasoning = Math.max(base.reasoning_tokens ?? 0, next.reasoning_tokens ?? 0)
  if (reasoning > 0) {
    merged.reasoning_tokens = reasoning
  }
  const serverToolUse = next.server_tool_use ?? base.server_tool_use
  if (serverToolUse) {
    merged.server_tool_use = serverToolUse
  }
  return merged
}

/** 多轮工具调用的 usage 相加（每轮是独立一次请求） */
const addUsage = (
  total: MessageUsage | undefined,
  round: MessageUsage | undefined
): MessageUsage | undefined => {
  if (!round) {
    return total
  }
  if (!total) {
    return { ...round }
  }
  const sum: MessageUsage = {
    input_tokens: total.input_tokens + round.input_tokens,
    cache_creation_input_tokens: total.cache_creation_input_tokens + round.cache_creation_input_tokens,
    cache_read_input_tokens: total.cache_read_input_tokens + round.cache_read_input_tokens,
    output_tokens: total.output_tokens + round.output_tokens,
  }
  const reasoning = (total.reasoning_tokens ?? 0) + (round.reasoning_tokens ?? 0)
  if (reasoning > 0) {
    sum.reasoning_tokens = reasoning
  }
  return sum
}

/** Anthropic 原始事件里的 usage（input_tokens / output_tokens / cache_*） */
const readAnthropicUsage = (value: unknown): MessageUsage | undefined => {
  if (!isRecord(value)) {
    return undefined
  }
  const num = (key: string): number => {
    const field = value[key]
    return typeof field === 'number' && Number.isFinite(field) ? field : 0
  }
  const input = num('input_tokens')
  const output = num('output_tokens')
  const cacheRead = num('cache_read_input_tokens')
  const cacheWrite = num('cache_creation_input_tokens')
  if (input === 0 && output === 0 && cacheRead === 0 && cacheWrite === 0) {
    return undefined
  }
  const usage: MessageUsage = {
    input_tokens: input,
    cache_creation_input_tokens: cacheWrite,
    cache_read_input_tokens: cacheRead,
    output_tokens: output,
  }
  const reasoning = num('reasoning_tokens')
  if (reasoning > 0) {
    usage.reasoning_tokens = reasoning
  }
  return usage
}

const WEB_SEARCH_TOOL = {
  type: 'function',
  name: 'web_search',
  description:
    'Search the public web for current information. Return a short query; the app will execute the search and provide results.',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'The search query' },
      count: { type: 'integer', minimum: 1, maximum: 5 },
    },
    required: ['query'],
    additionalProperties: false,
  },
}

const WEB_READ_URL_TOOL = {
  type: 'function',
  name: 'read_url',
  description:
    'Read the text of one public HTTP/HTTPS page. The app executes the fetch and provides the page text.',
  parameters: {
    type: 'object',
    properties: { url: { type: 'string', description: 'Public HTTP or HTTPS URL' } },
    required: ['url'],
    additionalProperties: false,
  },
}

const MAX_TOOL_ROUNDS = 20
const MAX_TOOL_CALLS_PER_ROUND = 10

type TextPart = { type: 'text' | 'thinking'; text: string }

/**
 * 工具循环专用的流式正文/思考块状态。
 *
 * 为什么需要它：三个工具循环原先把整轮 SSE 读完后一次性整段吐出，
 * 原生明明是逐块流式的，界面却要等整轮结束才整段刷出。这里改为「边收边发」：
 * 同一个块内把增量合并成一次 delta（每轮最多一次状态更新），块切换时才换 index。
 * 工具块本身要等参数聚合完整，仍然整轮结束后一次性下发。
 */
class StreamingTextBlocks {
  /** 待产出的事件队列：push 时入队，循环内 pull 时逐个 yield */
  private readonly queue: MessageStreamEvent[] = []
  private index: number
  private type: TextPart['type'] | undefined
  private buffer = ''
  /** 已产出字数统计，供诊断使用 */
  private textTotal = 0
  private thinkingTotal = 0

  /**
   * @param baseIndex 本轮的事件索引基址。
   *
   * 工具循环有多轮，若每轮都从 0 开始，下一轮的 index 会与上一轮重复，
   * applyEvent 的 blockIndexes 映射会把新块写进旧块的位置——表现为
   * 「思考和正文混在一起」「正文被覆盖重发」。基址按轮次错开即可避免。
   */
  constructor(baseIndex = 0) {
    this.index = baseIndex - 1
  }

  /**
   * 收到一段正文/思考增量：立即生成事件入队。
   *
   * 同一段内的多次增量会合并成一次 delta（避免每个 token 一次 React 更新），
   * 但不再等到整轮结束——调用方在每个 SSE 帧后 pull，界面因此能逐段刷新。
   */
  push(type: TextPart['type'], text: string): void {
    if (text === '') {
      return
    }
    if (type !== this.type) {
      // 切换块类型时先闭合前一块：否则前一个思考块拿不到 content_block_stop，
      // 界面会一直显示「思考中」。
      this.finishBlock()
      this.type = type
      this.index += 1
      this.queue.push({
        type: 'content_block_start',
        index: this.index,
        content_block:
          type === 'text'
            ? { type: 'text', text: '' }
            : { type: 'thinking', thinking: '', signature: '' },
      })
    }
    this.buffer += text
  }

  /** 把缓冲的增量作为一次 delta 入队（不闭合块） */
  flushBuffer(): void {
    if (this.type === undefined || this.buffer === '') {
      this.buffer = ''
      return
    }
    const type = this.type
    const text = this.buffer
    this.queue.push({
      type: 'content_block_delta',
      index: this.index,
      delta:
        type === 'text'
          ? { type: 'text_delta', text }
          : { type: 'thinking_delta', thinking: text },
    })
    if (type === 'text') {
      this.textTotal += text.length
    } else {
      this.thinkingTotal += text.length
    }
    this.buffer = ''
  }

  /** 结束当前块（块切换或本轮收尾时调用） */
  finishBlock(): void {
    if (this.type === undefined) {
      return
    }
    this.flushBuffer()
    this.queue.push({ type: 'content_block_stop', index: this.index })
    this.type = undefined
  }

  /**
   * 取出所有待产出事件（每收到一帧 SSE 后调用）。
   * 先把缓冲的增量入队，保证本帧的内容立刻可见。
   */
  drain(): MessageStreamEvent[] {
    this.flushBuffer()
    if (this.queue.length === 0) {
      return []
    }
    return this.queue.splice(0, this.queue.length)
  }

  /** 本轮收尾：闭合当前块并返回剩余事件 */
  finish(): MessageStreamEvent[] {
    this.finishBlock()
    return this.drain()
  }

  /** 诊断用：已产出的正文总字数 */
  textLength(): number {
    return this.textTotal
  }

  /** 诊断用：已产出的思考总字数 */
  thinkingLength(): number {
    return this.thinkingTotal
  }
}

const parseToolQuery = (call: ResponsesToolCall): string => {
  try {
    const value = JSON.parse(call.arguments) as { query?: unknown }
    return typeof value.query === 'string' ? value.query.trim() : ''
  } catch {
    return ''
  }
}

const parseToolUrl = (call: ResponsesToolCall): string => {
  try {
    const value = JSON.parse(call.arguments) as { url?: unknown }
    return typeof value.url === 'string' ? value.url.trim() : ''
  } catch {
    return ''
  }
}

const toolTarget = (call: ResponsesToolCall): string =>
  call.name === 'read_url' ? parseToolUrl(call) : parseToolQuery(call)

const executionTarget = (execution: ClientToolExecution): string =>
  execution.query || execution.page?.url || ''

const mergeToolCall = (
  calls: Map<string, ResponsesToolCall>,
  next: { itemId: string; callId: string; name: string; arguments: string }
) => {
  const key = next.itemId || next.callId || `tool-${calls.size}`
  const current = calls.get(key) ?? { itemId: '', callId: '', name: '', arguments: '' }
  calls.set(key, {
    itemId: next.itemId || current.itemId,
    callId: next.callId || current.callId,
    name: next.name || current.name,
    arguments: next.arguments || current.arguments,
  })
}

const mergeToolFrame = (
  calls: Map<string, ResponsesToolCall>,
  frame: NonNullable<ReturnType<typeof readOpenAIFrame>['tool']>
) => {
  if (frame.event === 'delta') {
    const key = frame.itemId
    const current = calls.get(key) ?? {
      itemId: frame.itemId,
      callId: '',
      name: '',
      arguments: '',
    }
    current.arguments += frame.delta
    calls.set(key, current)
    return
  }
  mergeToolCall(calls, frame)
}

const toToolResultBlock = (
  execution: ClientToolExecution,
  id: string
): WebSearchToolResultBlock | WebFetchToolResultBlock => {
  if (execution.call.name === 'read_url') {
    if (!execution.page) {
      return {
        type: 'web_fetch_tool_result',
        tool_use_id: id,
        kind: 'read_link',
        content: { type: 'web_fetch_tool_result_error', error_code: 'unavailable' },
      }
    }
    return {
      type: 'web_fetch_tool_result',
      tool_use_id: id,
      kind: 'read_link',
      content: {
        type: 'web_fetch_result',
        url: execution.page.url,
        content: {
          type: 'document',
          source: { type: 'text', media_type: 'text/plain', data: execution.page.text },
          title: execution.page.title,
        },
        published_at: null,
      },
    }
  }
  return {
    type: 'web_search_tool_result',
    tool_use_id: id,
    kind: 'search',
    content:
      execution.results.length > 0
        ? execution.results.map((result) => ({
            type: 'web_search_result',
            title: result.title,
            url: result.url,
            snippet: result.summary || result.snippet,
            site_icon: result.siteIcon,
            site_name: result.siteName,
            encrypted_content: '',
            page_age: result.publishedAt,
          }))
        : [{ type: 'web_search_tool_result_error', error_code: 'unavailable' }],
  }
}

const toToolUseBlock = (execution: ClientToolExecution, id: string): ServerToolUseBlock => {
  if (execution.call.name === 'read_url') {
    return {
      type: 'server_tool_use',
      id,
      name: 'deepseek_read_url',
      input: { action: 'read_link', url: parseToolUrl(execution.call) },
      caller: { type: 'direct' },
      kind: 'read_link',
    }
  }
  return {
    type: 'server_tool_use',
    id,
    name: 'deepseek_web_search',
    input: {
      action: 'search',
      query: execution.query,
      queries: execution.query ? [execution.query] : [],
    },
    caller: { type: 'direct' },
    kind: 'search',
  }
}

const summarizeDiagUsage = (usage?: MessageUsage): DiagUsage | undefined => {
  if (!usage) {
    return undefined
  }
  const input =
    usage.input_tokens + usage.cache_creation_input_tokens + usage.cache_read_input_tokens
  const output = usage.output_tokens
  return {
    inputTokens: input,
    outputTokens: output,
    totalTokens: input + output,
    estimated: Boolean(usage.estimated),
  }
}

/**
 * 给请求流套一层收尾：无论正常结束还是抛错，都把最终解析结果、停止原因、
 * 用量与结构化错误写进诊断面板，这样「正文 0 字」还是「抛了异常」一眼可辨。
 */
async function* withDiagFinish(
  source: AsyncGenerator<MessageStreamEvent>,
  diag?: DiagHandle
): AsyncGenerator<MessageStreamEvent> {
  let text = 0
  let thinking = 0
  let stopReason = ''
  let usage: MessageUsage | undefined
  try {
    for await (const event of source) {
      if (event.type === 'content_block_delta') {
        if (event.delta.type === 'text_delta') {
          text += event.delta.text.length
        } else if (event.delta.type === 'thinking_delta') {
          thinking += event.delta.thinking.length
        }
      } else if (event.type === 'message_delta') {
        stopReason = event.delta.stop_reason ?? stopReason
        if (event.usage) {
          usage = mergeUsage(usage, event.usage)
        }
      }
      yield event
    }
    diag?.finish({
      text,
      thinking,
      ...(stopReason ? { stopReason } : {}),
      ...(usage ? { usage: summarizeDiagUsage(usage) } : {}),
    })
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError'
    if (aborted) {
      diag?.finish({
        text,
        thinking,
        stopReason: 'aborted',
        ...(usage ? { usage: summarizeDiagUsage(usage) } : {}),
      })
    } else {
      const detail = toDiagErrorInfo(error)
      diag?.finish({
        text,
        thinking,
        error: detail.message,
        errorDetail: detail,
        ...(stopReason ? { stopReason } : {}),
        ...(usage ? { usage: summarizeDiagUsage(usage) } : {}),
      })
    }
    throw error
  }
}

async function* streamResponsesWithTools(
  config: ChatConfig,
  body: CreateMessageRequest,
  signal: AbortSignal,
  executeTools: ClientToolExecutor,
  diag?: DiagHandle,
  sessionId?: string
): AsyncGenerator<MessageStreamEvent> {
  const endpoint = config.endpoint
  const initial = openAIRequest('responses', body, false, config.supportsThinking) as Record<
    string,
    unknown
  >
  const inputItems: unknown[] = Array.isArray(initial.input) ? [...initial.input] : []
  let round = 1

  const send = async (payload: Record<string, unknown>) => {
    const serialized = JSON.stringify(payload)
    if (android) {
      const native = openAndroidChat(android, config, serialized, signal, diag, sessionId)
      return { response: await native.response, close: native.close }
    }
    const response = await request(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
        ...openCodeHeaders(endpoint, sessionId),
      },
      body: serialized,
      credentials: 'omit',
      redirect: 'error',
      signal,
    })
    diag?.response({
      status: response.status,
      contentType: response.headers.get('Content-Type') ?? '',
    })
    return { response, close: () => {} }
  }

  // 全程共享一个块序列：思考/正文跨轮连续，index 单调递增，
  // 避免每轮重建导致块断裂、覆盖（表现为「思考和正文混在一起」）。
  const blocks = new StreamingTextBlocks()
  // 多轮工具调用的 usage 合计（记入用量统计）
  let totalUsage: MessageUsage | undefined

  while (round <= MAX_TOOL_ROUNDS + 1) {
    const payload: Record<string, unknown> = {
      ...initial,
      input: inputItems,
      tools: [WEB_SEARCH_TOOL, WEB_READ_URL_TOOL],
      tool_choice: 'auto',
      parallel_tool_calls: true,
    }
    const { response, close } = await send(payload)
    const calls = new Map<string, ResponsesToolCall>()
    let complete = false
    let frameCount = 0
    let itemDone = false
    let roundUsage: MessageUsage | undefined
    try {
      if (!response.ok) {
        throw await readErrorResponse(response, 'http', `HTTP ${response.status}`)
      }
      let firstFrame = ''
      let lastFrame = ''
      let textChars = 0
      let thinkingChars = 0
      /** 流是否自然读到末尾（[DONE] 或 for-await 正常结束），与「服务端提前断流」区分 */
      let reachedEnd = false
      for await (const packet of readStreamPayloads(response, signal, ' responses')) {
        if (packet.done) {
          reachedEnd = true
          break
        }
        frameCount += 1
        if (firstFrame === '') firstFrame = String(packet.data).slice(0, 400)
        lastFrame = String(packet.data).slice(0, 400)
        const frame = readOpenAIFrame('responses', packet.payload)
        if (frame.error) {
          throw new ApiError('stream', frame.error.message, undefined, frame.error.code)
        }
        if (packet.eventName === 'error') {
          throw new ApiError('stream', packet.data)
        }
        if (frame.itemDone) {
          itemDone = true
        }
        if (frame.usage) {
          roundUsage = mergeUsage(roundUsage, frame.usage)
        }
        if (frame.tool) {
          mergeToolFrame(calls, frame.tool)
        }
        for (const call of frame.toolCalls ?? []) {
          mergeToolCall(calls, call)
        }
        if (frame.thinking && !(frame.thinkingSnapshot && thinkingChars > 0)) {
          thinkingChars += frame.thinking.length
          blocks.push('thinking', frame.thinking)
        }
        // response.completed 的 fallback 会从 response.output 再取一遍正文；
        // 若本轮已经通过 delta / output_item.done 收到过正文，这里就不能重复追加，
        // 否则同一条回答会显示两遍（部分网关同时发这两种事件）。
        if (frame.text && !((frame.done || frame.snapshot) && textChars > 0)) {
          textChars += frame.text.length
          blocks.push('text', frame.text)
        }
        // 同一段内的多次增量已在 StreamingTextBlocks 内合并成一次 delta，
        // 因此既能逐段刷新，又不会每个 token 触发一次 React 更新。
        yield* blocks.drain()
        if (frame.done) {
          complete = true
          break
        }
      }
      // 部分网关（如 LongCat 的 Responses 接口）既不发 response.completed，
      // 也不发 [DONE]，发完最后一个 delta 就关闭连接。此前只认 complete，
      // 于是把已经解析好的正文/思考整轮丢弃，界面表现为「思考有、正文没有」
      // 甚至什么都没有。这里把「读到流末尾」也视为正常结束。
      if (!complete && reachedEnd) {
        complete = true
      }
      logStreamSample(
        ' responses', round, firstFrame, lastFrame,
        `帧=${frameCount} 工具=${calls.size} 解析正文=${textChars}字 解析思考=${thinkingChars}字 ` +
        `累积正文=${blocks.textLength()}字 累积思考=${blocks.thinkingLength()}字 ` +
        `complete=${complete} 读到末尾=${reachedEnd}`,
        diag
      )
    } finally {
      close()
    }
    // 只在「一帧都没收到」时才判定为中断；收到过内容就交给 UI，不丢弃。
    if (!complete && frameCount === 0) {
      throw new ApiError('interrupted', '')
    }
    totalUsage = addUsage(totalUsage, roundUsage)

    const toolCalls = [...calls.values()]
    if (toolCalls.length === 0) {
      // 最后一轮：闭合当前块并把缓冲的正文/思考交给界面。
      yield* blocks.finish()
      // 没有 completed/incomplete/[DONE]，也没有正文项完成标记 → 连接被提前断开。
      const incomplete = !complete && frameCount > 0 && !itemDone
      yield {
        type: 'message_delta',
        delta: {
          stop_reason: 'end_turn',
          stop_sequence: null,
          ...(incomplete ? { incomplete: true } : {}),
        },
        ...(totalUsage ? { usage: totalUsage } : {}),
      }
      yield { type: 'message_stop' }
      return
    }

    // 工具轮：先闭合本轮已开的文本/思考块，下一轮的块才会另起 index；
    // 否则工具后的正文会被并进工具前的块（回答被当成工具前的正文塞进步骤区）。
    yield* blocks.finish()

    // 工具轮：本轮内容已在循环内逐帧下发，这里只需收尾。

    if (round > MAX_TOOL_ROUNDS) {
      throw new ApiError('protocol', { key: 'externalToolLimitReached', params: { count: MAX_TOOL_ROUNDS } })
    }

    const executable = toolCalls.slice(0, MAX_TOOL_CALLS_PER_ROUND)
    const skipped = toolCalls.slice(MAX_TOOL_CALLS_PER_ROUND)
    yield {
      type: 'external_search_status',
      status: 'searching',
      query: toolCalls.map(toolTarget).filter(Boolean).join('、'),
      results: [],
    }

    let executions: ClientToolExecution[]
    try {
      const executed = await executeTools(executable, round)
      const skippedExecutions = skipped.map((call) => ({
        call,
        query: parseToolQuery(call),
        results: [],
        output: JSON.stringify({ error: 'Too many tool calls in one round' }),
        error: 'Too many tool calls in one round',
      }))
      executions = [...executed, ...skippedExecutions]
    } catch (error) {
      yield {
        type: 'external_search_status',
        status: 'error',
        query: toolCalls.map(toolTarget).filter(Boolean).join('、'),
        results: [],
        error: error instanceof Error ? error.message : String(error),
      }
      throw error
    }

    for (let index = 0; index < executions.length; index += 1) {
      const execution = executions[index]
      if (execution.call.name !== 'web_search' && execution.call.name !== 'read_url') {
        continue
      }
      const blockId = `client-search-${round}-${index}`
      const useIndex = 1_000_000 + round * 100 + index * 2
      const resultIndex = useIndex + 1
      yield {
        type: 'content_block_start',
        index: useIndex,
        content_block: toToolUseBlock(execution, blockId),
      }
      yield { type: 'content_block_stop', index: useIndex }
      yield {
        type: 'content_block_start',
        index: resultIndex,
        content_block: toToolResultBlock(execution, blockId),
      }
      yield { type: 'content_block_stop', index: resultIndex }
    }

    const failed = executions.every((execution) => execution.error !== undefined)
    yield {
      type: 'external_search_status',
      status: failed ? 'error' : 'done',
      query: executions.map(executionTarget).filter(Boolean).join('、'),
      results: [],
      ...(failed ? { error: executions[0]?.error ?? 'Web search failed' } : {}),
    }

    for (const call of toolCalls) {
      inputItems.push({
        type: 'function_call',
        id: call.itemId || undefined,
        call_id: call.callId,
        name: call.name,
        arguments: call.arguments,
      })
    }
    for (const execution of executions) {
      inputItems.push({
        type: 'function_call_output',
        call_id: execution.call.callId,
        output: execution.output,
      })
    }
    round += 1
  }
  throw new ApiError('protocol', { key: 'externalToolLimitReached', params: { count: MAX_TOOL_ROUNDS } })
}

async function* streamChatWithTools(
  config: ChatConfig,
  body: CreateMessageRequest,
  signal: AbortSignal,
  executeTools: ClientToolExecutor,
  diag?: DiagHandle,
  sessionId?: string
): AsyncGenerator<MessageStreamEvent> {
  const endpoint = config.endpoint
  const initial = openAIRequest('chat', body, false, config.supportsThinking) as Record<string, unknown>
  const messages: unknown[] = Array.isArray(initial.messages) ? [...initial.messages] : []
  const searchTool = {
    type: 'function',
    function: {
      name: 'web_search',
      description: 'Search the public web for current information. The app executes the search.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string' }, count: { type: 'integer', minimum: 1, maximum: 5 } },
        required: ['query'],
        additionalProperties: false,
      },
    },
  }
  const readUrlTool = {
    type: 'function',
    function: {
      name: 'read_url',
      description: 'Read one public HTTP/HTTPS page. The app executes the fetch and provides the page text.',
      parameters: {
        type: 'object',
        properties: { url: { type: 'string' } },
        required: ['url'],
        additionalProperties: false,
      },
    },
  }
  let round = 1
  const send = async (payload: Record<string, unknown>) => {
    const serialized = JSON.stringify(payload)
    if (android) {
      const native = openAndroidChat(android, config, serialized, signal, diag, sessionId)
      return { response: await native.response, close: native.close }
    }
    const response = await request(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
        ...openCodeHeaders(endpoint, sessionId),
      },
      body: serialized,
      credentials: 'omit',
      redirect: 'error',
      signal,
    })
    diag?.response({
      status: response.status,
      contentType: response.headers.get('Content-Type') ?? '',
    })
    return { response, close: () => {} }
  }
  // 全程共享一个块序列（同 responses 分支）
  const blocks = new StreamingTextBlocks()
  let totalUsage: MessageUsage | undefined
  while (round <= MAX_TOOL_ROUNDS + 1) {
    const payload = { ...initial, messages, tools: [searchTool, readUrlTool], tool_choice: 'auto', parallel_tool_calls: true }
    const { response, close } = await send(payload)
    const calls = new Map<number, ResponsesToolCall>()
    let stop: StopReason | undefined
    let complete = false
    let frameCount = 0
    let roundUsage: MessageUsage | undefined
    try {
      if (!response.ok) throw await readErrorResponse(response, 'http', `HTTP ${response.status}`)
      let firstFrame = ''
      let lastFrame = ''
      let textChars = 0
      let thinkingChars = 0
      /** 流是否自然读到末尾，与「服务端发完就断连」区分 */
      let reachedEnd = false
      for await (const packet of readStreamPayloads(response, signal, ' chat')) {
        if (packet.done) { reachedEnd = true; complete = true; break }
        frameCount += 1
        if (firstFrame === '') firstFrame = String(packet.data).slice(0, 400)
        lastFrame = String(packet.data).slice(0, 400)
        const frame = readOpenAIFrame('chat', packet.payload)
        if (frame.error) throw new ApiError('stream', frame.error.message, undefined, frame.error.code)
        if (packet.eventName === 'error') throw new ApiError('stream', packet.data)
        if (frame.usage) roundUsage = mergeUsage(roundUsage, frame.usage)
        for (const delta of frame.toolDeltas ?? []) {
          const call = calls.get(delta.index) ?? { itemId: `chat-${delta.index}`, callId: '', name: '', arguments: '' }
          if (delta.id) { call.itemId = delta.id; call.callId = delta.id }
          if (delta.name) call.name = delta.name
          if (delta.arguments) call.arguments += delta.arguments
          calls.set(delta.index, call)
        }
        if (frame.thinking && !(frame.thinkingSnapshot && thinkingChars > 0)) {
          thinkingChars += frame.thinking.length
          blocks.push('thinking', frame.thinking)
        }
        if (frame.text && !(frame.snapshot && textChars > 0)) {
          textChars += frame.text.length
          blocks.push('text', frame.text)
        }
        // 每帧立即下发（同 responses 分支）
        yield* blocks.drain()
        stop = frame.stop ?? stop
      }
      // 同 responses 分支：网关发完就断连时不发 [DONE]，读到末尾也算正常结束，
      // 否则已解析的正文/思考会被整轮丢弃。
      if (!complete && reachedEnd) { complete = true }
      logStreamSample(
        ' chat', round, firstFrame, lastFrame,
        `帧=${frameCount} 工具=${calls.size} 解析正文=${textChars}字 解析思考=${thinkingChars}字 ` +
        `累积正文=${blocks.textLength()}字 累积思考=${blocks.thinkingLength()}字 ` +
        `complete=${complete} 读到末尾=${reachedEnd}`,
        diag
      )
    } finally { close() }
    // 只在「一帧都没收到」时才判定为中断。
    if (!complete && frameCount === 0) throw new ApiError('interrupted', '')
    totalUsage = addUsage(totalUsage, roundUsage)
const toolCalls = [...calls.values()]
    if (toolCalls.length === 0) {
      yield* blocks.finish()
      // 没有 finish_reason/[DONE] 就断流：保留内容并标记不完整。
      const incomplete = !complete && frameCount > 0 && stop === undefined
      yield { type: 'message_delta', delta: { stop_reason: stop && stop !== 'tool_use' ? stop : 'end_turn', stop_sequence: null, ...(incomplete ? { incomplete: true } : {}) }, ...(totalUsage ? { usage: totalUsage } : {}) }
      yield { type: 'message_stop' }
      return
    }
    // 工具轮：先闭合本轮已开的文本/思考块，下一轮的块才会另起 index。
    yield* blocks.finish()
    // 工具轮：本轮内容已在循环内逐帧下发，这里只需收尾。
    if (round > MAX_TOOL_ROUNDS) throw new ApiError('protocol', { key: 'externalToolLimitReached', params: { count: MAX_TOOL_ROUNDS } })
    const executable = toolCalls.slice(0, MAX_TOOL_CALLS_PER_ROUND)
    const skipped = toolCalls.slice(MAX_TOOL_CALLS_PER_ROUND)
    yield { type: 'external_search_status', status: 'searching', query: toolCalls.map(toolTarget).filter(Boolean).join('、'), results: [] }
    let executions: ClientToolExecution[]
    try {
      const executed = await executeTools(executable, round)
      executions = executed.concat(skipped.map((call) => ({
        call,
        query: parseToolQuery(call),
        results: [],
        output: JSON.stringify({ error: 'Too many tool calls in one round' }),
        error: 'Too many tool calls in one round',
      })))
    } catch (error) {
      yield { type: 'external_search_status', status: 'error', query: toolCalls.map(toolTarget).filter(Boolean).join('、'), results: [], error: error instanceof Error ? error.message : String(error) }
      throw error
    }
    for (let index = 0; index < executions.length; index += 1) {
      const execution = executions[index]
      if (execution.call.name !== 'web_search' && execution.call.name !== 'read_url') continue
      const blockId = `client-search-${round}-${index}`
      const useIndex = 2_000_000 + round * 100 + index * 2
      const resultIndex = useIndex + 1
      yield { type: 'content_block_start', index: useIndex, content_block: toToolUseBlock(execution, blockId) }
      yield { type: 'content_block_stop', index: useIndex }
      yield { type: 'content_block_start', index: resultIndex, content_block: toToolResultBlock(execution, blockId) }
      yield { type: 'content_block_stop', index: resultIndex }
    }
    const failed = executions.every((execution) => execution.error !== undefined)
    yield { type: 'external_search_status', status: failed ? 'error' : 'done', query: executions.map(executionTarget).filter(Boolean).join('、'), results: [], ...(failed ? { error: executions[0]?.error ?? 'Web search failed' } : {}) }
    messages.push({
      role: 'assistant', content: null,
      tool_calls: toolCalls.map((call, index) => ({ id: call.callId || `call-${round}-${index}`, type: 'function', function: { name: call.name, arguments: call.arguments } })),
    })
    for (const execution of executions) messages.push({ role: 'tool', tool_call_id: execution.call.callId, content: execution.output })
    round += 1
  }
  throw new ApiError('protocol', { key: 'externalToolLimitReached', params: { count: MAX_TOOL_ROUNDS } })
}

async function* streamAnthropicWithTools(
  config: ChatConfig,
  body: CreateMessageRequest,
  signal: AbortSignal,
  executeTools: ClientToolExecutor,
  diag?: DiagHandle,
  sessionId?: string
): AsyncGenerator<MessageStreamEvent> {
  const ANTHROPIC_SEARCH_TOOL = {
    name: 'web_search',
    description: 'Search the public web for current information. The app executes the search.',
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string' }, count: { type: 'integer', minimum: 1, maximum: 5 } },
      required: ['query'],
    },
  }
  const ANTHROPIC_READ_URL_TOOL = {
    name: 'read_url',
    description: 'Read one public HTTP/HTTPS page. The app executes the fetch and provides the page text.',
    input_schema: {
      type: 'object',
      properties: { url: { type: 'string' } },
      required: ['url'],
    },
  }
  const endpoint = config.endpoint
  const messages: unknown[] = []
  for (const message of body.messages) {
    if (message.role === 'latest_reminder') continue
    if (message.role === 'assistant') {
      const content = message.content.filter((block) => block.type === 'text')
      if (content.length) messages.push({ ...message, content })
    } else {
      messages.push(message)
    }
  }
  let round = 1
  const send = async (payload: Record<string, unknown>) => {
    const serialized = JSON.stringify(payload)
    if (android) {
      const native = openAndroidChat(android, config, serialized, signal, diag, sessionId)
      return { response: await native.response, close: native.close }
    }
    const response = await request(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        'anthropic-version': '2023-06-01',
        ...(config.apiKey ? { 'x-api-key': config.apiKey } : {}),
        ...(new URL(endpoint).hostname === 'api.anthropic.com'
          ? { 'anthropic-dangerous-direct-browser-access': 'true' }
          : {}),
        ...openCodeHeaders(endpoint, sessionId),
      },
      body: serialized,
      credentials: 'omit',
      redirect: 'error',
      signal,
    })
    diag?.response({
      status: response.status,
      contentType: response.headers.get('Content-Type') ?? '',
    })
    return { response, close: () => {} }
  }
  // 全程共享一个块序列（同 responses / chat 分支）
  const blocks = new StreamingTextBlocks()
  let totalUsage: MessageUsage | undefined
  while (round <= MAX_TOOL_ROUNDS + 1) {
    const payload = {
      model: body.model,
      system: body.system || undefined,
      max_tokens: body.max_tokens,
      messages,
      tools: [ANTHROPIC_SEARCH_TOOL, ANTHROPIC_READ_URL_TOOL],
      tool_choice: { type: 'auto' },
      stream: true,
    }
    const { response, close } = await send(payload)
    const calls = new Map<number, ResponsesToolCall>()
    let stop: StopReason | undefined
    let complete = false
    let frameCount = 0
    let roundUsage: MessageUsage | undefined
    try {
      if (!response.ok) throw await readErrorResponse(response, 'http', `HTTP ${response.status}`)
      let firstFrame = ''
      let lastFrame = ''
      let textChars = 0
      let thinkingChars = 0
      /** 流是否自然读到末尾，与「服务端发完就断连」区分 */
      let reachedEnd = false
      for await (const packet of readStreamPayloads(response, signal, ' messages')) {
        if (packet.done) { reachedEnd = true; break }
        frameCount += 1
        if (firstFrame === '') firstFrame = String(packet.data).slice(0, 400)
        lastFrame = String(packet.data).slice(0, 400)
        const event = record(packet.payload)
        if (event.type === 'error') {
          const detail = record(event.error)
          throw new ApiError('stream', asString(detail.message) ?? packet.data)
        }
        if (event.type === 'message_start') {
          roundUsage = mergeUsage(roundUsage, readAnthropicUsage(record(event.message).usage))
        }
        if (event.type === 'content_block_start') {
          const block = record(event.content_block)
          const index = typeof event.index === 'number' ? event.index : 0
          if (block.type === 'tool_use') {
            calls.set(index, {
              itemId: asString(block.id) ?? `anthropic-${index}`,
              callId: asString(block.id) ?? `call-${round}-${index}`,
              name: asString(block.name) ?? '',
              arguments: isRecord(block.input) ? JSON.stringify(block.input) : '',
            })
          }
        } else if (event.type === 'content_block_delta') {
          const delta = record(event.delta)
          const index = typeof event.index === 'number' ? event.index : 0
          if (delta.type === 'text_delta' && isString(delta.text)) {
            textChars += delta.text.length
            blocks.push('text', delta.text)
          } else if (delta.type === 'thinking_delta' && isString(delta.thinking)) {
            thinkingChars += delta.thinking.length
            blocks.push('thinking', delta.thinking)
          } else if (delta.type === 'input_json_delta' && isString(delta.partial_json)) {
            const call = calls.get(index)
            if (call) call.arguments += delta.partial_json
          }
        } else if (event.type === 'message_delta') {
          const delta = record(event.delta)
          const reason = asString(delta.stop_reason)
          stop = reason === 'tool_use' ? 'tool_use' : reason === 'max_tokens' ? 'max_tokens' : 'end_turn'
          roundUsage = mergeUsage(roundUsage, readAnthropicUsage(event.usage))
        } else if (event.type === 'message_stop') {
          complete = true
          break
        }
        // 每个事件后立即下发新增量（同 responses / chat 分支）
        yield* blocks.drain()
      }
      // 同 responses / chat 分支：读到流末尾即视为正常结束，不丢弃已解析内容。
      if (!complete && reachedEnd) { complete = true }
      logStreamSample(
        ' messages', round, firstFrame, lastFrame,
        `帧=${frameCount} 工具=${calls.size} 解析正文=${textChars}字 解析思考=${thinkingChars}字 ` +
        `累积正文=${blocks.textLength()}字 累积思考=${blocks.thinkingLength()}字 ` +
        `complete=${complete} 读到末尾=${reachedEnd}`,
        diag
      )
    } finally { close() }
    // 只在「一帧都没收到」时才判定为中断。
    if (!complete && frameCount === 0) throw new ApiError('interrupted', '')
    totalUsage = addUsage(totalUsage, roundUsage)
    const toolCalls = [...calls.values()].filter(
      (call) => call.name === 'web_search' || call.name === 'read_url'
    )
    if (toolCalls.length === 0) {
      yield* blocks.finish()
      // 没有 message_stop / finish_reason 就断流：保留内容并标记不完整。
      const incomplete = !complete && frameCount > 0 && stop === undefined
      yield { type: 'message_delta', delta: { stop_reason: stop && stop !== 'tool_use' ? stop : 'end_turn', stop_sequence: null, ...(incomplete ? { incomplete: true } : {}) }, ...(totalUsage ? { usage: totalUsage } : {}) }
      yield { type: 'message_stop' }
      return
    }
    // 工具轮：先闭合本轮已开的文本/思考块，下一轮的块才会另起 index。
    yield* blocks.finish()
    // 工具轮：本轮内容已在循环内逐帧下发，这里只需收尾。
    if (round > MAX_TOOL_ROUNDS) throw new ApiError('protocol', { key: 'externalToolLimitReached', params: { count: MAX_TOOL_ROUNDS } })
    const executable = toolCalls.slice(0, MAX_TOOL_CALLS_PER_ROUND)
    const skipped = toolCalls.slice(MAX_TOOL_CALLS_PER_ROUND)
    yield { type: 'external_search_status', status: 'searching', query: toolCalls.map(toolTarget).filter(Boolean).join('、'), results: [] }
    let executions: ClientToolExecution[]
    try {
      const executed = await executeTools(executable, round)
      executions = executed.concat(skipped.map((call) => ({
        call,
        query: parseToolQuery(call),
        results: [],
        output: JSON.stringify({ error: 'Too many tool calls in one round' }),
        error: 'Too many tool calls in one round',
      })))
    } catch (error) {
      yield { type: 'external_search_status', status: 'error', query: toolCalls.map(toolTarget).filter(Boolean).join('、'), results: [], error: error instanceof Error ? error.message : String(error) }
      throw error
    }
    for (let index = 0; index < executions.length; index += 1) {
      const execution = executions[index]
      const blockId = `client-search-${round}-${index}`
      const useIndex = 3_000_000 + round * 100 + index * 2
      yield { type: 'content_block_start', index: useIndex, content_block: toToolUseBlock(execution, blockId) }
      yield { type: 'content_block_stop', index: useIndex }
      yield { type: 'content_block_start', index: useIndex + 1, content_block: toToolResultBlock(execution, blockId) }
      yield { type: 'content_block_stop', index: useIndex + 1 }
    }
    const failed = executions.every((execution) => execution.error !== undefined)
    yield { type: 'external_search_status', status: failed ? 'error' : 'done', query: executions.map(executionTarget).filter(Boolean).join('、'), results: [], ...(failed ? { error: executions[0]?.error ?? 'Web search failed' } : {}) }
    messages.push({
      role: 'assistant',
      content: toolCalls.map((call, index) => ({
        type: 'tool_use',
        id: call.callId || `call-${round}-${index}`,
        name: call.name,
        input: (() => { try { return JSON.parse(call.arguments) } catch { return {} } })(),
      })),
    })
    messages.push({
      role: 'user',
      content: executions.map((execution) => ({
        type: 'tool_result',
        tool_use_id: execution.call.callId,
        content: execution.output,
      })),
    })
    round += 1
  }
  throw new ApiError('protocol', { key: 'externalToolLimitReached', params: { count: MAX_TOOL_ROUNDS } })
}


async function* streamCompatibleMessage(
  config: ChatConfig,
  body: CreateMessageRequest,
  signal: AbortSignal,
  deepSeek: boolean,
  sessionId?: string,
  onExtensionsFallback?: () => void,
  diag?: DiagHandle
): AsyncGenerator<MessageStreamEvent> {
  const { endpoint, format, apiKey } = config
  const serialize = (requestBody: CreateMessageRequest) =>
    JSON.stringify(
      format === 'messages'
        ? customMessagesRequest(requestBody)
        : openAIRequest(format, requestBody, deepSeek, config.supportsThinking)
    )
  signal.throwIfAborted()
  const native =
    android && !deepSeek
      ? openAndroidChat(android, config, serialize(body), signal, diag, sessionId)
      : undefined
  try {
    const send = (requestBody: CreateMessageRequest) =>
      request(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          ...(format === 'messages'
            ? {
                'anthropic-version': '2023-06-01',
                ...(apiKey ? { 'x-api-key': apiKey } : {}),
                ...(new URL(endpoint).hostname === 'api.anthropic.com'
                  ? { 'anthropic-dangerous-direct-browser-access': 'true' }
                  : {}),
              }
            : apiKey
              ? { Authorization: `Bearer ${apiKey}` }
              : {}),
          ...openCodeHeaders(endpoint, sessionId),
        },
        body: serialize(requestBody),
        credentials: 'omit',
        redirect: 'error',
        signal,
      })
    const response = native
      ? await native.response
      : deepSeek
        ? await withDeepSeekExtensionsFallback(body, send, onExtensionsFallback)
        : await send(body)
    diag?.response({
      status: response.status,
      contentType: response.headers.get('Content-Type') ?? '',
    })
    if (!response.ok) {
      throw await readErrorResponse(response, 'http', `HTTP ${response.status}`)
    }
    if (format === 'messages') {
      let text = 0
      let thinking = 0
      let events = 0
      let completed = false
      try {
        for await (const event of readAnthropicStream(response, signal)) {
          events += 1
          if (event.type === 'content_block_delta') {
            if (event.delta.type === 'text_delta') {
              text += event.delta.text.length
            } else if (event.delta.type === 'thinking_delta') {
              thinking += event.delta.thinking.length
            }
          }
          yield event
        }
        completed = true
      } finally {
        diag?.push({
          round: 1,
          kind: 'messages',
          first: '(Anthropic Messages SSE)',
          last: `events=${events} text=${text} thinking=${thinking}`,
          frames: events,
          tools: 0,
          textChars: text,
          thinkingChars: thinking,
          complete: completed,
          nonSse: '',
        })
      }
      return
    }
    let block: 'text' | 'thinking' | undefined
    let index = -1
    let stop: StopReason | undefined
    let usage: MessageUsage | undefined
    let title: string | undefined
    let complete = false
    let frameCount = 0
    let textSeen = false
    let thinkingSeen = false
    let itemDone = false
    let textChars = 0
    let thinkingChars = 0
    let firstSample = ''
    let lastSample = ''
    let samplePushed = false
    const pushSample = (finished: boolean): void => {
      if (samplePushed) {
        return
      }
      samplePushed = true
      diag?.push({
        round: 1,
        kind: format,
        first: firstSample || '(空)',
        last: lastSample || '(空)',
        frames: frameCount,
        tools: 0,
        textChars,
        thinkingChars,
        complete: finished,
        nonSse: '',
      })
    }
    for await (const packet of readStreamPayloads(response, signal)) {
      if (packet.done) {
        lastSample = '[DONE]'
        // [DONE] 代表服务端已正常收尾（chat 与 responses 都适用）。
        complete = true
        break
      }
      frameCount += 1
      if (!firstSample) {
        firstSample = packet.data
      }
      lastSample = packet.data
      const frame = readOpenAIFrame(format, packet.payload)
      if (frame.error) {
        pushSample(false)
        throw new ApiError('stream', frame.error.message, undefined, frame.error.code)
      }
      if (packet.eventName === 'error') {
        pushSample(false)
        throw new ApiError('stream', packet.data)
      }
      if (frame.itemDone) {
        itemDone = true
      }
      // response.completed / output_item.done 等整段快照会带完整正文，
      // 本轮如果已经通过增量收到过同一段正文就不再追加，避免整段回答输出两遍。
      const frameText = (frame.done || frame.snapshot) && textSeen ? undefined : frame.text
      const frameThinking =
        frame.thinking && !(frame.thinkingSnapshot && thinkingSeen) ? frame.thinking : undefined
      const deltas = [
        ['thinking', frameThinking],
        ['text', frameText],
      ] as const
      for (const [type, delta] of deltas) {
        if (!delta) {
          continue
        }
        if (type === 'text') {
          textSeen = true
          textChars += delta.length
        } else {
          thinkingSeen = true
          thinkingChars += delta.length
        }
        if (block !== type) {
          if (block) {
            yield { type: 'content_block_stop', index }
          }
          block = type
          index += 1
          yield {
            type: 'content_block_start',
            index,
            content_block:
              type === 'text' ? { type, text: '' } : { type, thinking: '', signature: '' },
          }
        }
        yield {
          type: 'content_block_delta',
          index,
          delta:
            type === 'text'
              ? { type: 'text_delta', text: delta }
              : { type: 'thinking_delta', thinking: delta },
        }
      }
      stop = frame.stop ?? stop
      // 同一轮内分帧上报的 usage 合并（如先给输入、再给输出），而不是后帧覆盖前帧。
      usage = mergeUsage(usage, frame.usage)
      title = frame.title ?? title
      if (frame.done) {
        complete = true
        break
      }
    }
    // 与工具循环一致：只有「一帧都没收到」才算被中断。部分 Responses 网关
    // 不发 response.completed、也不发 [DONE]，发完最后一个 delta 就关闭连接；
    // 此前非工具路径会把它判成 interrupted，把已收到的正文整轮丢弃。
    if (!complete && frameCount === 0) {
      pushSample(false)
      throw new ApiError('interrupted', '')
    }
    // 收到过内容但没有任何收尾标记（chat 的 finish_reason/[DONE]，responses 的
    // completed/incomplete/正文项 done）就连接关闭：保留已收到的内容并标记不完整，
    // 避免把半截回答当成正常结束（思考中途断流时表现为「只有思考、没有正文」）。
    const incomplete = !complete && frameCount > 0 && stop === undefined && !itemDone
    pushSample(!incomplete && frameCount > 0)
    if (block) {
      yield { type: 'content_block_stop', index }
    }
    yield {
      type: 'message_delta',
      delta: {
        stop_reason: stop ?? 'end_turn',
        stop_sequence: null,
        title,
        ...(incomplete ? { incomplete: true } : {}),
      },
      usage,
    }
    yield { type: 'message_stop' }
  } finally {
    native?.close()
  }
}
