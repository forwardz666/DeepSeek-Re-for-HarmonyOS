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
      // 同时发两个字段：OpenAI 官方与新网关只认 max_completion_tokens，
      // DeepSeek 兼容端点和多数第三方只认 max_tokens；两类服务商对多出的
      // 同值字段都安全，因此无需按服务商分支。内置 DeepSeek 走 messages
      // 协议，不经此函数，不受影响。
      max_tokens: body.max_tokens,
      max_completion_tokens: body.max_tokens,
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * 不同 OpenAI 兼容实现可能把思考增量放在字符串字段里，也可能包成
 * { content } / { text } / { thinking } / { reasoning_content }，或包成
 * reasoning_details: [{ text }] 数组（Gemini 风格）。统一取出文本，避免
 * LongCat 或后续兼容网关的思考内容被丢弃。
 */
const reasoningText = (value: unknown): string | undefined => {
  if (typeof value === 'string') {
    return value
  }
  if (Array.isArray(value)) {
    // 兼容 reasoning_details / reasoning_parts 这类数组形态，取第一个有内容的项。
    for (const item of value) {
      const text = reasoningText(item)
      if (text !== undefined) {
        return text
      }
    }
    return undefined
  }
  if (!isRecord(value)) {
    return undefined
  }
  return (
    asString(value.content) ??
    asString(value.text) ??
    asString(value.thinking) ??
    asString(value.reasoning_content) ??
    asString(value.reasoning) ??
    // 个别网关把增量包在 { delta: { content } } 里。
    reasoningText(value.delta)
  )
}

/** 外部思考字段变体：优先标准字段，再依次尝试 DeepSeek 与第三方兼容写法。 */
const chatThinkingText = (delta: Record<string, unknown>): string | undefined =>
  reasoningText(delta.reasoning_content) ??
  reasoningText(delta.reasoning) ??
  reasoningText(delta.thinking) ??
  reasoningText(delta.reasoning_details) ??
  reasoningText(delta.reasoning_text) ??
  reasoningText(delta.reasoning_summary)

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
  // 部分第三方网关在最后一帧用 message 而非 delta 给出正文，或在 delta 上
  // 挂 text 字段。两者都不取的话界面会「有思考、无正文」。
  const message = record(choice.message)
  const finish = asString(choice.finish_reason)
  const rawToolCalls = Array.isArray(delta.tool_calls)
    ? delta.tool_calls
    : Array.isArray(message.tool_calls)
      ? message.tool_calls
      : []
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
  const text =
    asString(delta.content) ??
    asString(delta.text) ??
    asString(delta.refusal) ??
    asString(message.content) ??
    asString(message.text)
  return {
    text,
    thinking: chatThinkingText(delta) ?? chatThinkingText(message),
    stop: finish && Object.hasOwn(stopReasons, finish) ? stopReasons[finish] : undefined,
    usage: openAIUsage(payload.usage, 'chat'),
    title: asString(delta.title),
    ...(toolDeltas.length > 0 ? { toolDeltas } : {}),
  }
}

/** 思考类内容块的 type：取正文时必须排除，否则思考文字会混进正文。 */
const REASONING_PART_TYPES = new Set([
  'reasoning',
  'reasoning_text',
  'reasoning_summary',
  'reasoning_summary_text',
  'summary_text',
  'thinking',
  'analysis',
])

/**
 * 从 Responses 的 output_item 里取正文文本。
 *
 * 标准实现把增量放在 response.output_text.delta 事件里；但不少第三方网关
 * （DeepSeek 兼容、OpenRouter、部分自建网关）只在 output_item.done 给出
 * message 的完整内容，形如 { type:'message', content:[{ type:'output_text', text:'…' }] }。
 *
 * 必须按 part.type 过滤：LongCat 的 reasoning 项也带 content[].text，
 * 一视同仁地取会把思考内容当成正文，界面表现为「思考文字出现在正文区域」。
 */
const outputItemText = (item: Record<string, unknown>): string | undefined => {
  // 整个 item 就是思考项时，不产出正文
  const itemType = asString(item.type)
  if (itemType !== undefined && REASONING_PART_TYPES.has(itemType)) {
    return undefined
  }
  const content = item.content
  if (Array.isArray(content)) {
    const parts: string[] = []
    for (const part of content) {
      const recordPart = record(part)
      const partType = asString(recordPart.type)
      if (partType !== undefined && REASONING_PART_TYPES.has(partType)) {
        continue
      }
      const text =
        asString(recordPart.text) ??
        asString(recordPart.content) ??
        asString(recordPart.output_text)
      if (typeof text === 'string') {
        parts.push(text)
      }
    }
    const joined = parts.join('')
    return joined === '' ? undefined : joined
  }
  // content 不是数组时才退回到 item 上的裸字段
  const direct = asString(item.text) ?? asString(item.content)
  return typeof direct === 'string' && direct !== '' ? direct : undefined
}

/** 从思考类 output_item 里取文本（与 outputItemText 相反：只取思考内容）。 */
const reasoningItemText = (item: Record<string, unknown>): string | undefined => {
  const content = item.content
  if (Array.isArray(content)) {
    const parts: string[] = []
    for (const part of content) {
      const recordPart = record(part)
      const text =
        asString(recordPart.text) ??
        asString(recordPart.content) ??
        asString(recordPart.reasoning) ??
        asString(recordPart.reasoning_text)
      if (typeof text === 'string') {
        parts.push(text)
      }
    }
    const joined = parts.join('')
    if (joined !== '') {
      return joined
    }
  }
  return (
    asString(item.text) ??
    asString(item.summary) ??
    asString(item.reasoning) ??
    reasoningText(item.summary_text)
  )
}

const readResponseEvent = (payload: Record<string, unknown>): OpenAIFrame => {
  const response = record(payload.response)
  switch (payload.type) {
    case 'response.output_text.delta':
    case 'response.refusal.delta':
      return { text: asString(payload.delta) }
    // 思考增量：OpenAI 标准事件，以及部分网关把增量挂在 response.delta /
    // response.reasoning.delta 上的变体。
    case 'response.reasoning_text.delta':
    case 'response.reasoning_summary_text.delta':
    case 'response.reasoning.delta':
    case 'response.reasoning_summary.delta':
      return { thinking: reasoningText(payload.delta) ?? reasoningText(payload.text) }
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
      // 部分网关把正文直接放在 response.output 的 message 项里，而不是走
      // response.output_text.delta。done 帧到此才到，若不取这里就彻底丢了。
      const fallbackText = output.flatMap((value) => {
        const item = record(value)
        if (item.type === 'function_call') {
          return []
        }
        const text = outputItemText(item)
        return typeof text === 'string' && text !== '' ? [text] : []
      }).join('')
      return {
        done: true,
        stop: toolCalls.length > 0 ? 'tool_use' : 'end_turn',
        usage: openAIUsage(response.usage, 'responses'),
        title: asString(response.title),
        ...(fallbackText !== '' ? { text: fallbackText } : {}),
        ...(toolCalls.length > 0 ? { toolCalls } : {}),
      }
    }
    case 'response.output_item.added':
    case 'response.output_item.done': {
      const item = record(payload.item)
      if (item.type === 'function_call') {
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
      // 思考项：归到 thinking，绝不能当成正文（否则思考文字会出现在正文区）。
      const itemType = asString(item.type)
      if (itemType !== undefined && REASONING_PART_TYPES.has(itemType)) {
        if (payload.type !== 'response.output_item.done') {
          return {}
        }
        const thinking = reasoningItemText(item)
        return thinking === undefined ? {} : { thinking }
      }
      // 部分第三方网关不流式下发 response.output_text.delta，而是在
      // output_item.done 里一次性给出完整 message（content[].text）。
      // 不取这里的话界面会「思考有、正文完全没有」。
      // 注意不要在这里回传 stop：只有 response.completed 才代表整轮结束，
      // 中途一个 message 项结束就改 stop_reason 会让后续内容被误判为已收尾。
      const text = outputItemText(item)
      if (text === undefined) {
        return {}
      }
      return payload.type === 'response.output_item.done' ? { text } : {}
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
