import type { ChatApiFormat } from './chatConfig.js'
import type {
  CreateMessageRequest,
  MessageParam,
  MessageUsage,
  StopReason,
  UserBlockParam,
  WebSearchApiResult,
} from './types.js'

type OpenAIFormat = Exclude<ChatApiFormat, 'messages'>

const userPart = (format: OpenAIFormat, block: UserBlockParam, deepSeek: boolean) => {
  if (block.type === 'text') {
    return { type: format === 'chat' ? 'text' : 'input_text', text: block.text }
  }
  const { source } = block
  if (source.type === 'file') {
    if (!deepSeek) {
      return null
    }
    const type = format === 'chat' ? 'file' : block.type === 'image' ? 'input_image' : 'input_file'
    return { type, file_id: source.file_id }
  }
  const url = `data:${source.media_type};base64,${source.data}`
  if (block.type === 'image') {
    return format === 'chat'
      ? { type: 'image_url', image_url: { url } }
      : { type: 'input_image', image_url: url, detail: 'auto' }
  }
  return format === 'responses' && 'title' in block
    ? { type: 'input_file', filename: block.title, file_data: url }
    : null
}

export const openAIRequest = (
  format: OpenAIFormat,
  body: CreateMessageRequest,
  deepSeek: boolean,
  supportsThinking = false
) => {
  type InputMessage = {
    role: MessageParam['role']
    content: string | NonNullable<ReturnType<typeof userPart>>[]
  }
  const messages = body.messages.flatMap<InputMessage>(({ role, content }) => {
    if (role === 'latest_reminder') {
      return deepSeek && format === 'chat' ? [{ role, content }] : []
    }
    if (typeof content === 'string') {
      return [{ role, content }]
    }
    const parts =
      role === 'assistant'
        ? content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('')
        : content.map((block) => userPart(format, block, deepSeek)).filter((part) => part !== null)
    return parts.length ? [{ role, content: parts }] : []
  })

  const common = {
    model: body.model,
    stream: true,
    ...(deepSeek
      ? {
          safety_check: body.safety_check,
          title: body.title,
          tools: body.tools?.map(({ type }) => ({ type })),
        }
      : {}),
  }
  if (format === 'chat') {
    return {
      ...common,
      messages: body.system ? [{ role: 'system', content: body.system }, ...messages] : messages,
      // OpenAI 兼容端点普遍认 max_tokens；LongCat 官方文档也只声明了该字段。
      max_tokens: body.max_tokens,
      ...(deepSeek || supportsThinking ? { thinking: body.thinking } : {}),
    }
  }
  return {
    ...common,
    input: messages,
    instructions: body.system || undefined,
    max_output_tokens: body.max_tokens,
    reasoning: (deepSeek || supportsThinking)
      ? { effort: body.thinking.type === 'enabled' ? 'high' : 'none' }
      : undefined,
    store: false,
  }
}

export type ChatToolCallDelta = {
  index: number
  id?: string
  name?: string
  arguments?: string
}

export type OpenAIToolFrame =
  | { event: 'start'; itemId: string; callId: string; name: string; arguments: string }
  | { event: 'delta'; itemId: string; delta: string }
  | { event: 'done'; itemId: string; callId: string; name: string; arguments: string }

export type ResponsesToolCall = {
  itemId: string
  callId: string
  name: string
  arguments: string
}

export type ClientToolExecution = {
  call: ResponsesToolCall
  query: string
  results: WebSearchApiResult[]
  output: string
  error?: string
  /** read_url 返回的网页正文；web_search 时为 undefined。 */
  page?: { url: string; title: string; text: string }
}

export type ClientToolExecutor = (
  calls: ResponsesToolCall[],
  round: number
) => Promise<ClientToolExecution[]>

type OpenAIFrame = {
  text?: string
  thinking?: string
  stop?: StopReason
  done?: boolean
  usage?: MessageUsage
  title?: string
  error?: { message: string; code?: string }
  tool?: OpenAIToolFrame
  toolCalls?: ResponsesToolCall[]
  toolDeltas?: ChatToolCallDelta[]
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

const asString = (value: unknown) => (typeof value === 'string' ? value : undefined)

/**
 * 不同 OpenAI 兼容实现可能把思考增量放在字符串字段里，也可能包成
 * { content } / { text } / { thinking }。统一取出文本，避免 LongCat
 * 或后续兼容网关的思考内容被丢弃。
 */
const reasoningText = (value: unknown): string | undefined => {
  const direct = asString(value)
  if (direct !== undefined) {
    return direct
  }
  const detail = record(value)
  return (
    asString(detail.content) ??
    asString(detail.text) ??
    asString(detail.thinking) ??
    asString(detail.reasoning_content)
  )
}

const openAIUsage = (value: unknown, format: OpenAIFormat): MessageUsage | undefined => {
  const usage = record(value)
  const input = format === 'chat' ? usage.prompt_tokens : usage.input_tokens
  const output = format === 'chat' ? usage.completion_tokens : usage.output_tokens
  const details = format === 'chat' ? usage.prompt_tokens_details : usage.input_tokens_details
  const cached = record(details).cached_tokens
  if (typeof input !== 'number' || typeof output !== 'number') {
    return
  }
  const cache = typeof cached === 'number' ? cached : 0
  return {
    input_tokens: Math.max(0, input - cache),
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: cache,
    output_tokens: output,
  }
}

const stopReasons: Record<string, StopReason> = {
  stop: 'end_turn',
  length: 'max_tokens',
  tool_calls: 'tool_use',
  function_call: 'tool_use',
  content_filter: 'refusal',
}

const readChatChunk = (payload: Record<string, unknown>): OpenAIFrame => {
  const choice = record(Array.isArray(payload.choices) ? payload.choices[0] : null)
  const delta = record(choice.delta)
  const finish = asString(choice.finish_reason)
  const rawToolCalls = Array.isArray(delta.tool_calls) ? delta.tool_calls : []
  const toolDeltas = rawToolCalls.flatMap((value, fallbackIndex): ChatToolCallDelta[] => {
    const item = record(value)
    const fn = record(item.function)
    const index = typeof item.index === 'number' ? item.index : fallbackIndex
    const id = asString(item.id)
    const name = asString(fn.name)
    const args = asString(fn.arguments)
    if (id === undefined && name === undefined && args === undefined) {
      return []
    }
    return [
      {
        index,
        ...(id !== undefined ? { id } : {}),
        ...(name !== undefined ? { name } : {}),
        ...(args !== undefined ? { arguments: args } : {}),
      },
    ]
  })
  return {
    text: asString(delta.content) ?? asString(delta.refusal),
    thinking: reasoningText(delta.reasoning_content) ?? reasoningText(delta.reasoning) ?? reasoningText(delta.thinking),
    stop: finish && Object.hasOwn(stopReasons, finish) ? stopReasons[finish] : undefined,
    usage: openAIUsage(payload.usage, 'chat'),
    title: asString(delta.title),
    ...(toolDeltas.length > 0 ? { toolDeltas } : {}),
  }
}

const readResponseEvent = (payload: Record<string, unknown>): OpenAIFrame => {
  const response = record(payload.response)
  switch (payload.type) {
    case 'response.output_text.delta':
    case 'response.refusal.delta':
      return { text: asString(payload.delta) }
    case 'response.reasoning_text.delta':
    case 'response.reasoning_summary_text.delta':
      return { thinking: asString(payload.delta) }
    case 'response.completed': {
      const output = Array.isArray(response.output) ? response.output : []
      const toolCalls = output.flatMap((value): ResponsesToolCall[] => {
        const item = record(value)
        if (item.type !== 'function_call') {
          return []
        }
        return [
          {
            itemId: asString(item.id) ?? '',
            callId: asString(item.call_id) ?? '',
            name: asString(item.name) ?? '',
            arguments: asString(item.arguments) ?? '',
          },
        ]
      })
      return {
        done: true,
        stop: toolCalls.length > 0 ? 'tool_use' : 'end_turn',
        usage: openAIUsage(response.usage, 'responses'),
        title: asString(response.title),
        ...(toolCalls.length > 0 ? { toolCalls } : {}),
      }
    }
    case 'response.output_item.added':
    case 'response.output_item.done': {
      const item = record(payload.item)
      if (item.type !== 'function_call') {
        return {}
      }
      return {
        tool: {
          event: payload.type === 'response.output_item.added' ? 'start' : 'done',
          itemId: asString(item.id) ?? '',
          callId: asString(item.call_id) ?? '',
          name: asString(item.name) ?? '',
          arguments: asString(item.arguments) ?? '',
        },
      }
    }
    case 'response.function_call_arguments.delta':
      return {
        tool: {
          event: 'delta',
          itemId: asString(payload.item_id) ?? '',
          delta: asString(payload.delta) ?? '',
        },
      }
    case 'response.function_call_arguments.done':
      return {
        tool: {
          event: 'done',
          itemId: asString(payload.item_id) ?? '',
          callId: asString(payload.call_id) ?? '',
          name: asString(payload.name) ?? '',
          arguments: asString(payload.arguments) ?? '',
        },
      }
    case 'response.incomplete': {
      const reason = record(response.incomplete_details).reason
      return {
        done: true,
        stop: reason === 'content_filter' ? 'refusal' : 'max_tokens',
        usage: openAIUsage(response.usage, 'responses'),
        title: asString(response.title),
      }
    }
    case 'response.failed':
    case 'error': {
      const error = payload.type === 'error' ? payload : record(response.error)
      return {
        error: { message: asString(error.message) ?? '', code: asString(error.code) },
      }
    }
    default:
      return {}
  }
}

export const readOpenAIFrame = (format: OpenAIFormat, payload: unknown): OpenAIFrame =>
  format === 'chat' ? readChatChunk(record(payload)) : readResponseEvent(record(payload))
