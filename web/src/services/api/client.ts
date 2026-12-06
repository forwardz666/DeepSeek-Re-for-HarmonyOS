import { android } from '../../app/android.js'
import { translate, type TranslationMessage } from '../../i18n/index.js'
import { CHAT_API_PATHS, type ChatConfig } from './chatConfig.js'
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

const withDeepSeekExtensionsFallback = (
  body: CreateMessageRequest,
  send: (requestBody: CreateMessageRequest) => Promise<Response>
) =>
  send(body).catch((error: unknown) => {
    if (
      !(body.tools?.length || body.safety_check || body.title?.enabled) ||
      !(error instanceof ApiError) ||
      error.status !== 400 ||
      !/\buser input too long, \d+ tokens exceeds max 32768 tokens\b/i.test(error.message)
    ) {
      throw error
    }
    // 扩展模式在生成前拒绝长输入时，用同一协议的基础模式发送同一上下文。
    return send({ ...body, tools: undefined, safety_check: undefined, title: undefined })
  })

/**
 * POST /anthropic/v1/messages（stream: true），逐个产出流式事件，收到 message_stop 时结束。
 * ping、保活注释与无法解析的内容不产出；中止请求时抛出 signal 的 AbortError。
 */
async function* streamMessage(apiKey: string, body: CreateMessageRequest, signal: AbortSignal) {
  const response = await withDeepSeekExtensionsFallback(body, (requestBody) =>
    openMessageStream(apiKey, requestBody, signal)
  )
  yield* readAnthropicStream(response, signal)
}

async function* readStreamPayloads(response: Response, signal: AbortSignal) {
  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.body || !contentType.toLowerCase().includes('text/event-stream')) {
    throw await readErrorResponse(response, 'protocol', '')
  }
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
  signal.throwIfAborted()
}

async function* readAnthropicStream(response: Response, signal: AbortSignal) {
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
    const event = readMessageEvent(payload)
    if (!event) {
      continue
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
  | { type: 'error'; message?: string }
  | { type: 'end' }
)

const openAndroidChat = (
  device: NonNullable<typeof android>,
  config: ChatConfig,
  body: string,
  signal: AbortSignal
) => {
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
        break
      case 'end':
        close()
        receiver.close()
        break
      case 'error':
        fail(new ApiError('network', chunk.message ?? ''))
        break
    }
  }
  window.addEventListener('android-custom-chat', onChunk)
  signal.addEventListener('abort', onAbort, { once: true })
  id = device.beginChatRequest(
    config.endpoint,
    config.format,
    body,
    config.providerId ?? ''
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
  toolExecutor?: ClientToolExecutor
) => {
  if (config.endpoint) {
    if (toolExecutor && body.search) {
      if (config.format === 'responses' && config.toolProtocol === 'openai-responses') {
        return streamResponsesWithTools(config, body, signal, toolExecutor)
      }
      if (config.format === 'chat' && config.toolProtocol === 'openai-chat') {
        return streamChatWithTools(config, body, signal, toolExecutor)
      }
      if (config.format === 'messages' && config.toolProtocol === 'anthropic-messages') {
        return streamAnthropicWithTools(config, body, signal, toolExecutor)
      }
    }
    return streamCompatibleMessage(config, body, signal, false)
  }
  if (config.format === 'messages') {
    return streamMessage(apiKey, body, signal)
  }
  const endpoint = `${API_ORIGIN}${CHAT_API_PATHS[config.format]}`
  return streamCompatibleMessage({ ...config, endpoint, apiKey }, body, signal, true)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const isString = (value: unknown): value is string => typeof value === 'string'
const asString = (value: unknown) => (typeof value === 'string' ? value : undefined)
const record = (value: unknown): Record<string, unknown> =>
  isRecord(value) ? value : {}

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

function* partsToEvents(parts: TextPart[], startIndex = 0): Generator<MessageStreamEvent> {
  let index = startIndex
  for (const part of parts) {
    yield {
      type: 'content_block_start',
      index,
      content_block:
        part.type === 'text'
          ? { type: 'text', text: '' }
          : { type: 'thinking', thinking: '', signature: '' },
    }
    yield {
      type: 'content_block_delta',
      index,
      delta:
        part.type === 'text'
          ? { type: 'text_delta', text: part.text }
          : { type: 'thinking_delta', thinking: part.text },
    }
    yield { type: 'content_block_stop', index }
    index += 1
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

async function* streamResponsesWithTools(
  config: ChatConfig,
  body: CreateMessageRequest,
  signal: AbortSignal,
  executeTools: ClientToolExecutor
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
      const native = openAndroidChat(android, config, serialized, signal)
      return { response: await native.response, close: native.close }
    }
    const response = await request(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: serialized,
      credentials: 'omit',
      redirect: 'error',
      signal,
    })
    return { response, close: () => {} }
  }

  while (round <= MAX_TOOL_ROUNDS + 1) {
    const payload: Record<string, unknown> = {
      ...initial,
      input: inputItems,
      tools: [WEB_SEARCH_TOOL, WEB_READ_URL_TOOL],
      tool_choice: 'auto',
      parallel_tool_calls: true,
    }
    const { response, close } = await send(payload)
    const parts: TextPart[] = []
    const calls = new Map<string, ResponsesToolCall>()
    let complete = false
    try {
      if (!response.ok) {
        throw await readErrorResponse(response, 'http', `HTTP ${response.status}`)
      }
      for await (const packet of readStreamPayloads(response, signal)) {
        if (packet.done) {
          break
        }
        const frame = readOpenAIFrame('responses', packet.payload)
        if (frame.error) {
          throw new ApiError('stream', frame.error.message, undefined, frame.error.code)
        }
        if (packet.eventName === 'error') {
          throw new ApiError('stream', packet.data)
        }
        if (frame.tool) {
          mergeToolFrame(calls, frame.tool)
        }
        for (const call of frame.toolCalls ?? []) {
          mergeToolCall(calls, call)
        }
        if (frame.thinking) {
          const last = parts.at(-1)
          if (last?.type === 'thinking') {
            last.text += frame.thinking
          } else {
            parts.push({ type: 'thinking', text: frame.thinking })
          }
        }
        if (frame.text) {
          const last = parts.at(-1)
          if (last?.type === 'text') {
            last.text += frame.text
          } else {
            parts.push({ type: 'text', text: frame.text })
          }
        }
        if (frame.done) {
          complete = true
          break
        }
      }
    } finally {
      close()
    }
    if (!complete) {
      throw new ApiError('interrupted', '')
    }

    const toolCalls = [...calls.values()]
    if (toolCalls.length === 0) {
      yield* partsToEvents(parts)
      yield {
        type: 'message_delta',
        delta: { stop_reason: 'end_turn', stop_sequence: null },
      }
      yield { type: 'message_stop' }
      return
    }

    // 工具轮中只保留模型的思考过程，不把可能包含工具意图的正文展示出来。
    yield* partsToEvents(parts.filter((part) => part.type === 'thinking'))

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
  executeTools: ClientToolExecutor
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
      const native = openAndroidChat(android, config, serialized, signal)
      return { response: await native.response, close: native.close }
    }
    const response = await request(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: serialized,
      credentials: 'omit',
      redirect: 'error',
      signal,
    })
    return { response, close: () => {} }
  }
  while (round <= MAX_TOOL_ROUNDS + 1) {
    const payload = { ...initial, messages, tools: [searchTool, readUrlTool], tool_choice: 'auto', parallel_tool_calls: true }
    const { response, close } = await send(payload)
    const parts: TextPart[] = []
    const calls = new Map<number, ResponsesToolCall>()
    let stop: StopReason | undefined
    let complete = false
    try {
      if (!response.ok) throw await readErrorResponse(response, 'http', `HTTP ${response.status}`)
      for await (const packet of readStreamPayloads(response, signal)) {
        if (packet.done) { complete = true; break }
        const frame = readOpenAIFrame('chat', packet.payload)
        if (frame.error) throw new ApiError('stream', frame.error.message, undefined, frame.error.code)
        if (packet.eventName === 'error') throw new ApiError('stream', packet.data)
        for (const delta of frame.toolDeltas ?? []) {
          const call = calls.get(delta.index) ?? { itemId: `chat-${delta.index}`, callId: '', name: '', arguments: '' }
          if (delta.id) { call.itemId = delta.id; call.callId = delta.id }
          if (delta.name) call.name = delta.name
          if (delta.arguments) call.arguments += delta.arguments
          calls.set(delta.index, call)
        }
        if (frame.thinking) {
          const last = parts.at(-1)
          if (last?.type === 'thinking') last.text += frame.thinking
          else parts.push({ type: 'thinking', text: frame.thinking })
        }
        if (frame.text) {
          const last = parts.at(-1)
          if (last?.type === 'text') last.text += frame.text
          else parts.push({ type: 'text', text: frame.text })
        }
        stop = frame.stop ?? stop
      }
    } finally { close() }
    if (!complete) throw new ApiError('interrupted', '')
const toolCalls = [...calls.values()]
    if (toolCalls.length === 0) {
      yield* partsToEvents(parts)
      yield { type: 'message_delta', delta: { stop_reason: stop && stop !== 'tool_use' ? stop : 'end_turn', stop_sequence: null } }
      yield { type: 'message_stop' }
      return
    }
    yield* partsToEvents(parts.filter((part) => part.type === 'thinking'))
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
  executeTools: ClientToolExecutor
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
      const native = openAndroidChat(android, config, serialized, signal)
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
      },
      body: serialized,
      credentials: 'omit',
      redirect: 'error',
      signal,
    })
    return { response, close: () => {} }
  }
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
    const parts: TextPart[] = []
    const calls = new Map<number, ResponsesToolCall>()
    let stop: StopReason | undefined
    let complete = false
    try {
      if (!response.ok) throw await readErrorResponse(response, 'http', `HTTP ${response.status}`)
      for await (const packet of readStreamPayloads(response, signal)) {
        if (packet.done) break
        const event = record(packet.payload)
        if (event.type === 'error') {
          const detail = record(event.error)
          throw new ApiError('stream', asString(detail.message) ?? packet.data)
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
            const last = parts.at(-1)
            if (last?.type === 'text') last.text += delta.text
            else parts.push({ type: 'text', text: delta.text })
          } else if (delta.type === 'thinking_delta' && isString(delta.thinking)) {
            const last = parts.at(-1)
            if (last?.type === 'thinking') last.text += delta.thinking
            else parts.push({ type: 'thinking', text: delta.thinking })
          } else if (delta.type === 'input_json_delta' && isString(delta.partial_json)) {
            const call = calls.get(index)
            if (call) call.arguments += delta.partial_json
          }
        } else if (event.type === 'message_delta') {
          const delta = record(event.delta)
          const reason = asString(delta.stop_reason)
          stop = reason === 'tool_use' ? 'tool_use' : reason === 'max_tokens' ? 'max_tokens' : 'end_turn'
        } else if (event.type === 'message_stop') {
          complete = true
          break
        }
      }
    } finally { close() }
    if (!complete) throw new ApiError('interrupted', '')
    const toolCalls = [...calls.values()].filter((call) => call.name === 'web_search')
    if (toolCalls.length === 0) {
      yield* partsToEvents(parts)
      yield { type: 'message_delta', delta: { stop_reason: stop && stop !== 'tool_use' ? stop : 'end_turn', stop_sequence: null } }
      yield { type: 'message_stop' }
      return
    }
    yield* partsToEvents(parts.filter((part) => part.type === 'thinking'))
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
  deepSeek: boolean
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
    android && !deepSeek ? openAndroidChat(android, config, serialize(body), signal) : undefined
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
        },
        body: serialize(requestBody),
        credentials: 'omit',
        redirect: 'error',
        signal,
      })
    const response = native
      ? await native.response
      : deepSeek
        ? await withDeepSeekExtensionsFallback(body, send)
        : await send(body)
    if (!response.ok) {
      throw await readErrorResponse(response, 'http', `HTTP ${response.status}`)
    }
    if (format === 'messages') {
      yield* readAnthropicStream(response, signal)
      return
    }
    let block: 'text' | 'thinking' | undefined
    let index = -1
    let stop: StopReason | undefined
    let usage: MessageUsage | undefined
    let title: string | undefined
    let complete = false
    for await (const packet of readStreamPayloads(response, signal)) {
      if (packet.done) {
        complete = format === 'chat' && (index >= 0 || stop !== undefined)
        break
      }
      const frame = readOpenAIFrame(format, packet.payload)
      if (frame.error) {
        throw new ApiError('stream', frame.error.message, undefined, frame.error.code)
      }
      if (packet.eventName === 'error') {
        throw new ApiError('stream', packet.data)
      }
      const deltas = [
        ['thinking', frame.thinking],
        ['text', frame.text],
      ] as const
      for (const [type, delta] of deltas) {
        if (!delta) {
          continue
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
      usage = frame.usage ?? usage
      title = frame.title ?? title
      if (frame.done) {
        complete = true
        break
      }
    }
    if (!complete && !(format === 'chat' && stop)) {
      throw new ApiError('interrupted', '')
    }
    if (block) {
      yield { type: 'content_block_stop', index }
    }
    yield {
      type: 'message_delta',
      delta: { stop_reason: stop ?? 'end_turn', stop_sequence: null, title },
      usage,
    }
    yield { type: 'message_stop' }
  } finally {
    native?.close()
  }
}
