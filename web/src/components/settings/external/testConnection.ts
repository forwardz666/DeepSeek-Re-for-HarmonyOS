import { android } from '../../../app/android.js'
import type {
  ChatApiFormat,
  ChatTarget,
  ExternalToolProtocol,
} from '../../../services/api/chatConfig.js'

export type TestEvent = {
  id: string
  ok: boolean
  status?: number
  message?: string
  body?: string
}

export type TestResult = { status: number; models: string[] }

export const parseModels = (body: string): string[] => {
  try {
    const value = JSON.parse(body) as { data?: Array<{ id?: unknown }> }
    if (!Array.isArray(value.data)) {
      return []
    }
    return value.data
      .map((item) => (typeof item.id === 'string' ? item.id : ''))
      .filter((id) => id !== '')
  } catch {
    return []
  }
}

export const testDirect = async (url: string, apiKey: string): Promise<TestResult> => {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}` },
    credentials: 'omit',
    redirect: 'error',
  })
  const body = await response.text()
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}${body ? `: ${body.slice(0, 240)}` : ''}`)
  }
  return { status: response.status, models: parseModels(body) }
}

export const testNative = (url: string, apiKey: string): Promise<TestResult> =>
  new Promise((resolve, reject) => {
    const device = android
    if (!device?.testExternalApi) {
      reject(new Error('native tester unavailable'))
      return
    }
    const id = device.testExternalApi(url, apiKey)
    if (!id) {
      reject(new Error('native tester unavailable'))
      return
    }
    const finish = (error?: Error, result?: TestResult) => {
      window.removeEventListener('android-external-api-test', onResult)
      window.clearTimeout(timer)
      if (error) {
        reject(error)
      } else if (result) {
        resolve(result)
      }
    }
    const onResult = (event: Event) => {
      try {
        const detail = JSON.parse((event as CustomEvent<string>).detail) as TestEvent
        if (detail.id !== id) {
          return
        }
        if (!detail.ok) {
          finish(new Error(detail.message || `HTTP ${detail.status ?? 0}`))
          return
        }
        finish(undefined, {
          status: detail.status ?? 200,
          models: parseModels(detail.body ?? ''),
        })
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)))
      }
    }
    const timer = window.setTimeout(() => finish(new Error('timeout')), 25_000)
    window.addEventListener('android-external-api-test', onResult)
  })

export const targetValue = (target: ChatTarget) => JSON.stringify(target)

/** 各协议格式允许的联网搜索工具协议；保存时用于校验与降级。 */
export const TOOL_PROTOCOL_BY_FORMAT: Record<ChatApiFormat, readonly ExternalToolProtocol[]> = {
  chat: ['none', 'openai-chat'],
  responses: ['none', 'openai-responses'],
  messages: ['none', 'anthropic-messages'],
}

export const isToolProtocolAllowed = (
  format: ChatApiFormat,
  protocol: ExternalToolProtocol
): boolean => TOOL_PROTOCOL_BY_FORMAT[format].includes(protocol)

/** 地址结尾需要能对应到某个协议格式；不含路径时视为 base URL，交给推导逻辑兜底。 */
const COMPLETE_ENDPOINT_SUFFIXES = ['/chat/completions', '/responses', '/messages'] as const

/**
 * 思考参数不被支持时的常见 400 文案关键词；命中则提示检查 thinking 开关。
 * 刻意不含 invalid_request_error 这类通用错误码——那会把任何 400 都提示成
 * 思考参数问题，反而误导用户。
 */
const THINKING_UNSUPPORTED_KEYWORDS = [
  'thinking',
  'reasoning',
  'unsupported parameter',
  'unknown parameter',
  'unrecognized argument',
  'unsupported field',
  '不支持',
  '无法识别',
  '未知参数',
  '参数错误',
] as const

export const isThinkingRelatedMessage = (message: string): boolean => {
  const lowered = message.toLowerCase()
  return THINKING_UNSUPPORTED_KEYWORDS.some((keyword) => lowered.includes(keyword))
}

/** 地址结尾需要能对应到某个协议格式。 */
export const hasCompleteEndpointSuffix = (value: string): boolean =>
  COMPLETE_ENDPOINT_SUFFIXES.some((suffix) => value.toLowerCase().endsWith(suffix))

/** 地址含路径但结尾不对应任何协议格式时，提示可能不完整；纯 base URL 由推导逻辑兜底。 */
export const endpointMayBeIncomplete = (value: string): boolean => {
  const trimmed = value.trim()
  if (!trimmed || hasCompleteEndpointSuffix(trimmed)) {
    return false
  }
  try {
    const url = new URL(trimmed)
    const path = url.pathname.replace(/\/+$/, '')
    return path !== '' && path !== '/'
  } catch {
    return true
  }
}

export const parseTarget = (value: string): ChatTarget | null => {
  try {
    const parsed = JSON.parse(value) as Partial<ChatTarget>
    return typeof parsed.providerId === 'string' && typeof parsed.modelId === 'string'
      ? { providerId: parsed.providerId, modelId: parsed.modelId }
      : null
  } catch {
    return null
  }
}
