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
      // OpenAI 规范的流式接口默认不回报 usage，需显式开启才在末尾帧带上。
      // 内置 DeepSeek 走 messages 协议，若经此分支（deepSeek=true）保持原样。
      ...(deepSeek ? {} : { stream_options: { include_usage: true } }),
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
  /** 收到过「正文消息产出完毕」的标记：部分网关不发送 response.completed，靠它判断正常收尾 */
  itemDone?: boolean
  /** 正文是整段快照（如 output_item.done / 末帧 message）：已收到过正文增量时丢弃，避免同一段输出出现两遍 */
  snapshot?: boolean
  /** 思考是整段快照：已收到过思考增量时丢弃 */
  thinkingSnapshot?: boolean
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

const finiteNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

/**
 * 读取 OpenAI 形态的 usage。不同兼容网关的命名与字段完整度差异很大：
 * - 主流用 prompt_tokens / completion_tokens，也有反过来的（Responses 端点返回
 *   prompt_tokens，Chat 端点返回 input_tokens），两套命名都接受，优先当前格式的标准字段；
 * - 只给其中一侧（例如只报 output_tokens）时缺失侧按 0 计；
 * - 两侧都没有数字、或都为 0 时视为没有用量，返回 undefined。
 * 保留既有归一化：未命中缓存的输入 = 输入 - 缓存，缓存读取单独记。
 */
const openAIUsage = (value: unknown, format: OpenAIFormat): MessageUsage | undefined => {
  const usage = record(value)
  const numberField = (key: string) => finiteNumber(usage[key])
  const input =
    format === 'chat'
      ? (numberField('prompt_tokens') ?? numberField('input_tokens'))
      : (numberField('input_tokens') ?? numberField('prompt_tokens'))
  const output =
    format === 'chat'
      ? (numberField('completion_tokens') ?? numberField('output_tokens'))
      : (numberField('output_tokens') ?? numberField('completion_tokens'))
  if (input === undefined && output === undefined) {
    return
  }
  const totalInput = Math.max(0, input ?? 0)
  const totalOutput = Math.max(0, output ?? 0)
  if (totalInput === 0 && totalOutput === 0) {
    return
  }
  const inputDetails = record(
    usage[format === 'chat' ? 'prompt_tokens_details' : 'input_tokens_details']
  )
  const altInputDetails = record(
    usage[format === 'chat' ? 'input_tokens_details' : 'prompt_tokens_details']
  )
  const cache = Math.max(
    0,
    finiteNumber(inputDetails.cached_tokens) ?? finiteNumber(altInputDetails.cached_tokens) ?? 0
  )
  const outputDetails = record(
    usage[format === 'chat' ? 'completion_tokens_details' : 'output_tokens_details']
  )
  const altOutputDetails = record(
    usage[format === 'chat' ? 'output_tokens_details' : 'completion_tokens_details']
  )
  const reasoning =
    finiteNumber(outputDetails.reasoning_tokens) ?? finiteNumber(altOutputDetails.reasoning_tokens)
  const normalized: MessageUsage = {
    input_tokens: Math.max(0, totalInput - cache),
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: cache,
    output_tokens: totalOutput,
  }
  if (reasoning !== undefined && reasoning > 0) {
    normalized.reasoning_tokens = reasoning
  }
  return normalized
}

const stopReasons: Record<string, StopReason> = {
  stop: 'end_turn',
  length: 'max_tokens',
  max_tokens: 'max_tokens',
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
  const deltaText = asString(delta.content) ?? asString(delta.text) ?? asString(delta.refusal)
  const messageText = asString(message.content) ?? asString(message.text)
  const text = deltaText ?? messageText
  const deltaThinking = chatThinkingText(delta)
  const messageThinking = deltaThinking === undefined ? chatThinkingText(message) : undefined
  const thinking = deltaThinking ?? messageThinking
  return {
    text,
    // 末帧用 message 给出完整内容时是快照：前面已经流过增量的话不能重复追加
    ...(deltaText === undefined && messageText !== undefined ? { snapshot: true } : {}),
    thinking,
    ...(deltaThinking === undefined && messageThinking !== undefined
      ? { thinkingSnapshot: true }
      : {}),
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

const readResponseFrame = (
  payload: Record<string, unknown>,
  response: Record<string, unknown>
): OpenAIFrame => {
  switch (payload.type) {
    case 'response.output_text.delta':
    case 'response.refusal.delta':
      return { text: asString(payload.delta) }
    // 只标记「正文已输出完」；思考类 done 事件不算，避免截断在思考阶段时误判为完成。
    case 'response.output_text.done':
      return { itemDone: true }
    // 思考增量：OpenAI 标准事件，以及部分网关把增量挂在 response.delta /
    // response.reasoning.delta 上的变体。
    case 'response.reasoning_text.delta':
    case 'response.reasoning_summary_text.delta':
    case 'response.reasoning.delta':
    case 'response.reasoning_summary.delta':
      return { thinking: reasoningText(payload.delta) ?? reasoningText(payload.text) }
    // 部分网关用 response.done 代替 response.completed 收尾。
    case 'response.completed':
    case 'response.done': {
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
        title: asString(response.title),
        ...(fallbackText !== '' ? { text: fallbackText, snapshot: true } : {}),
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
        return thinking === undefined ? {} : { thinking, thinkingSnapshot: true }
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
      return payload.type === 'response.output_item.done'
        ? { text, itemDone: true, snapshot: true }
        : {}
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

/**
 * 用量不一定只在 response.completed / response.incomplete 帧里：部分兼容网关
 * （如 LongCat）从不发送这两个事件，却会在其它帧的 response.usage 或顶层 usage
 * 上带上用量。因此任意帧都尝试读取，帧本身已带 usage 时不覆盖。
 */
const readResponseEvent = (payload: Record<string, unknown>): OpenAIFrame => {
  const response = record(payload.response)
  const frame = readResponseFrame(payload, response)
  if (frame.usage) {
    return frame
  }
  const usage = openAIUsage(response.usage, 'responses') ?? openAIUsage(payload.usage, 'responses')
  return usage ? { ...frame, usage } : frame
}

export const readOpenAIFrame = (format: OpenAIFormat, payload: unknown): OpenAIFrame =>
  format === 'chat' ? readChatChunk(record(payload)) : readResponseEvent(record(payload))
