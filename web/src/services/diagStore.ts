/**
 * 开发者诊断：收集每次模型请求、错误与警告，供设置页查看并导出成日志。
 *
 * 为什么需要它：第三方/内置接口的 SSE 形态和错误差异很大，很多问题只靠界面
 * 现象无法定位。这里把请求参数、响应状态、每轮帧样本、错误堆栈、桥投递节奏、
 * 渲染统计和整个应用运行期间的错误/警告统一收集到有上限的环形缓冲里。
 *
 * 不上传任何内容；导出完全由用户触发。API Key / Authorization 等敏感字段统一脱敏。
 * 最近的诊断会写入 localStorage 小容量缓存，重启后仍可导出上次出问题的日志。
 */

import { useSyncExternalStore } from 'react'

export type DiagFrame = {
  /** 第几轮（工具循环的轮次，从 1 开始） */
  round: number
  /** chat / responses / messages / direct 等协议或路径 */
  kind: string
  /** 该轮首帧原文（脱敏截断） */
  first: string
  /** 该轮末帧原文（脱敏截断） */
  last: string
  frames: number
  tools: number
  textChars: number
  thinkingChars: number
  complete: boolean
  /** 该轮是否非 SSE 响应 */
  nonSse: string
}

export type DiagErrorInfo = {
  name: string
  message: string
  kind?: string
  status?: number
  code?: string
  stack?: string
}

export type DiagUsage = {
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  estimated?: boolean
}

export type DiagRender = {
  /** 实际提交渲染的次数 */
  commits: number
  /** 累计渲染耗时（毫秒） */
  costMs: number
  /** 最近一次提交的内容长度 */
  lastLength: number
}

export type DiagPace = {
  /** 原生投递的分块总数 */
  chunks: number
  /** 首块到末块跨越的毫秒数 */
  spanMs: number
  /** 分块字节数样本（首尾各若干），用于判断是否被合并成大批 */
  sizes: number[]
  /** 相邻投递的间隔毫秒样本（首尾各若干） */
  gaps: number[]
  /** 上一次投递的时间戳，内部使用 */
  lastAt: number
  /** 首个投递的时间戳，内部使用 */
  firstAt: number
}

export type DiagEventLevel = 'error' | 'warn' | 'info'

export type DiagEvent = {
  at: number
  level: DiagEventLevel
  source: string
  message: string
  detail?: string
}

export type DiagEntry = {
  id: string
  at: number
  sessionId: string
  /** deepseek / external / unknown */
  providerKind: string
  providerName: string
  providerId: string
  endpoint: string
  format: string
  toolProtocol: string
  model: string
  /** 请求体里是否带 stream:true、tools 等 */
  requestFlags: string
  /** 请求规模、思考/搜索开关、max_tokens 等摘要，不含正文与密钥 */
  requestDetail: string
  rounds: DiagFrame[]
  /** 最终解析结果：正文/思考字数 */
  resultText: number
  resultThinking: number
  error: string
  errorDetail?: DiagErrorInfo
  stopReason?: string
  responseStatus?: number
  responseType?: string
  usage?: DiagUsage
  durationMs?: number
  finishedAt?: number
  /** 原生桥投递节奏：首个分块到末个分块的耗时与批次数 */
  pace?: DiagPace
}

export type DiagState = {
  entries: DiagEntry[]
  events: DiagEvent[]
  enabled: boolean
}

const MAX_ENTRIES = 20
const MAX_EVENTS = 200
const MAX_FRAME_CHARS = 2000
const MAX_EVENT_MESSAGE_CHARS = 600
const MAX_EVENT_DETAIL_CHARS = 2400
const MAX_STACK_CHARS = 2400
const STORAGE_KEY = 'replica:diagnostics-v1'
const MAX_PERSIST_CHARS = 420_000

const SECRET_PATTERN =
  /("?(?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|secret|password|token|opencode-session)"?\s*[:=]\s*)("[^"]*"|'[^']*'|(?:Bearer\s+)?[^\s,}&"'\\]+)/gi
const BEARER_PATTERN = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi
const SK_PATTERN = /\bsk-[A-Za-z0-9_-]{6,}/g

/** 对诊断内容做最后的敏感信息兜底脱敏。 */
export const redactSensitive = (value: string): string =>
  value
    .replace(BEARER_PATTERN, '$1***')
    .replace(SK_PATTERN, 'sk-***')
    .replace(SECRET_PATTERN, '$1***')

/** 只保留 origin + pathname，丢掉 query / fragment 中的鉴权参数。 */
export const sanitizeEndpoint = (value: string): string => {
  try {
    const url = new URL(value)
    return `${url.origin}${url.pathname}`
  } catch {
    return value.replace(/[?#].*$/, '')
  }
}

const truncate = (value: string, max: number): string => {
  const safe = redactSensitive(value)
  return safe.length > max ? `${safe.slice(0, max)}…(截断)` : safe
}

const errorDetail = (error: unknown): DiagErrorInfo => {
  if (error instanceof Error) {
    const api = error as Error & { kind?: string; status?: number; code?: string }
    const detail: DiagErrorInfo = {
      name: error.name || 'Error',
      message: truncate(error.message, MAX_EVENT_MESSAGE_CHARS),
    }
    if (typeof api.kind === 'string') {
      detail.kind = api.kind
    }
    if (typeof api.status === 'number') {
      detail.status = api.status
    }
    if (typeof api.code === 'string') {
      detail.code = api.code
    }
    if (error.stack) {
      detail.stack = truncate(error.stack, MAX_STACK_CHARS)
    }
    return detail
  }
  return { name: typeof error, message: redactSensitive(String(error)) }
}

const loadPersisted = (): { entries: DiagEntry[]; events: DiagEvent[] } => {
  try {
    if (typeof localStorage === 'undefined') {
      return { entries: [], events: [] }
    }
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return { entries: [], events: [] }
    }
    const parsed = JSON.parse(raw) as Partial<{ entries: DiagEntry[]; events: DiagEvent[] }>
    const entries = Array.isArray(parsed.entries)
      ? parsed.entries.filter((item) => item && typeof item === 'object').slice(0, MAX_ENTRIES)
      : []
    const events = Array.isArray(parsed.events)
      ? parsed.events.filter((item) => item && typeof item === 'object').slice(0, MAX_EVENTS)
      : []
    return { entries, events }
  } catch {
    return { entries: [], events: [] }
  }
}

const initial = loadPersisted()
let state: DiagState = { entries: initial.entries, events: initial.events, enabled: true }

const listeners = new Set<() => void>()

const emit = (): void => {
  for (const listener of listeners) {
    listener()
  }
}

const persistNow = (): void => {
  try {
    if (typeof localStorage === 'undefined') {
      return
    }
    let entries = [...state.entries]
    let events = [...state.events]
    for (;;) {
      const raw = JSON.stringify({ entries, events })
      if (raw.length <= MAX_PERSIST_CHARS || entries.length + events.length <= 1) {
        localStorage.setItem(STORAGE_KEY, raw)
        return
      }
      if (entries.length > 1) {
        entries = entries.slice(0, -1)
      } else if (events.length > 1) {
        events = events.slice(1)
      } else {
        return
      }
    }
  } catch {
    // 存储空间不足或隐私模式禁用 localStorage 时忽略，内存诊断仍可用。
  }
}

let persistTimer: ReturnType<typeof setTimeout> | 0 = 0
const schedulePersist = (): void => {
  if (persistTimer !== 0) {
    return
  }
  persistTimer = setTimeout(() => {
    persistTimer = 0
    persistNow()
  }, 400)
}

/** 合并高频更新：每个 SSE 分块都 emit 会触发成百上千次渲染 */
let emitTimer: ReturnType<typeof setTimeout> | 0 = 0
const scheduleEmit = (): void => {
  schedulePersist()
  if (emitTimer !== 0) {
    return
  }
  emitTimer = setTimeout(() => {
    emitTimer = 0
    // useSyncExternalStore 比较快照引用：必须换新对象，否则订阅方不会刷新
    state = { ...state, entries: [...state.entries], events: [...state.events] }
    emit()
  }, 150)
}

const pushEvent = (
  level: DiagEventLevel,
  source: string,
  message: string,
  detail?: string
): void => {
  const event: DiagEvent = {
    at: Date.now(),
    level,
    source: truncate(source, 80),
    message: truncate(message, MAX_EVENT_MESSAGE_CHARS),
  }
  if (detail) {
    event.detail = truncate(detail, MAX_EVENT_DETAIL_CHARS)
  }
  state = {
    ...state,
    events: [event, ...state.events].slice(0, MAX_EVENTS),
  }
  if (level === 'error') {
    persistNow()
  }
  scheduleEmit()
}

/** 记录一条应用级事件（错误/警告/信息），供诊断日志与面板查看。 */
export const diagEvent = (
  level: DiagEventLevel,
  source: string,
  message: string,
  detail?: string
): void => {
  if (!state.enabled) {
    return
  }
  pushEvent(level, source, message, detail)
}

export type DiagBeginInfo = {
  endpoint: string
  format: string
  toolProtocol: string
  model: string
  stream: boolean
  hasTools: boolean
  providerKind?: string
  providerName?: string
  providerId?: string
  sessionId?: string
  requestDetail?: string
}

export const diagStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  getSnapshot(): DiagState {
    return state
  },
  setEnabled(enabled: boolean): void {
    state = { ...state, enabled }
    emit()
  },
  clear(): void {
    state = { ...state, entries: [], events: [] }
    if (persistTimer !== 0) {
      clearTimeout(persistTimer)
      persistTimer = 0
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(STORAGE_KEY)
      }
    } catch {
      // ignore
    }
    emit()
  },
}

let entrySeq = 0

/**
 * 开始一次请求的记录。返回一个句柄，供逐轮追加与结束。
 */
export const diagBegin = (info: DiagBeginInfo): DiagHandle => {
  const entry: DiagEntry = {
    id: `${Date.now().toString(36)}-${(entrySeq += 1)}`,
    at: Date.now(),
    sessionId: info.sessionId ?? '',
    providerKind: info.providerKind ?? 'unknown',
    providerName: redactSensitive(info.providerName ?? ''),
    providerId: redactSensitive(info.providerId ?? ''),
    endpoint: sanitizeEndpoint(info.endpoint),
    format: info.format,
    toolProtocol: info.toolProtocol,
    model: info.model,
    requestFlags: `stream=${info.stream} tools=${info.hasTools}`,
    requestDetail: redactSensitive(info.requestDetail ?? ''),
    rounds: [],
    resultText: 0,
    resultThinking: 0,
    error: '',
  }
  if (state.enabled) {
    state = { ...state, entries: [entry, ...state.entries].slice(0, MAX_ENTRIES) }
    emit()
    schedulePersist()
  }
  return {
    entry,
    push(frame: Omit<DiagFrame, 'kind'> & { kind: string }): void {
      if (!state.enabled) {
        return
      }
      entry.rounds.push({
        ...frame,
        first: truncate(frame.first, MAX_FRAME_CHARS),
        last: truncate(frame.last, MAX_FRAME_CHARS),
      })
      scheduleEmit()
    },
    response(response: { status: number; contentType: string }): void {
      if (!state.enabled) {
        return
      }
      entry.responseStatus = response.status
      entry.responseType = response.contentType
      scheduleEmit()
    },
    finish(result: {
      text: number
      thinking: number
      error?: string
      errorDetail?: DiagErrorInfo
      stopReason?: string
      usage?: DiagUsage
    }): void {
      if (!state.enabled) {
        return
      }
      entry.resultText = result.text
      entry.resultThinking = result.thinking
      entry.durationMs = Math.max(0, Date.now() - entry.at)
      if (result.stopReason) {
        entry.stopReason = result.stopReason
      }
      if (result.usage) {
        entry.usage = result.usage
      }
      if (result.error) {
        entry.error = truncate(result.error, MAX_EVENT_MESSAGE_CHARS)
        entry.errorDetail = result.errorDetail ?? {
          name: 'Error',
          message: truncate(result.error, MAX_EVENT_MESSAGE_CHARS),
        }
        pushEvent(
          'error',
          'request',
          `${entry.providerName || entry.providerKind} · ${entry.model} · ${entry.endpoint}: ${entry.error}`,
          entry.errorDetail.stack
        )
      }
      entry.finishedAt = Date.now()
      // 触发一次更新，让面板显示最终结果
      scheduleEmit()
    },
    dataChunk(bytes: number): void {
      if (!state.enabled) {
        return
      }
      const pace: DiagPace = entry.pace ?? {
        chunks: 0,
        spanMs: 0,
        sizes: [],
        gaps: [],
        lastAt: 0,
        firstAt: 0,
      }
      const now = Date.now()
      if (pace.chunks > 0) {
        pace.gaps.push(now - pace.lastAt)
        pace.spanMs = now - pace.firstAt
      } else {
        pace.firstAt = now
      }
      pace.lastAt = now
      pace.chunks += 1
      pace.sizes.push(bytes)
      if (pace.sizes.length > 12) {
        pace.sizes = [...pace.sizes.slice(0, 6), ...pace.sizes.slice(-6)]
      }
      if (pace.gaps.length > 12) {
        pace.gaps = [...pace.gaps.slice(0, 6), ...pace.gaps.slice(-6)]
      }
      entry.pace = pace
      scheduleEmit()
    },
  }
}

export type DiagHandle = {
  entry: DiagEntry
  push: (frame: Omit<DiagFrame, 'kind'> & { kind: string }) => void
  response: (response: { status: number; contentType: string }) => void
  finish: (result: {
    text: number
    thinking: number
    error?: string
    errorDetail?: DiagErrorInfo
    stopReason?: string
    usage?: DiagUsage
  }) => void
  /** 记录一次原生桥数据投递，用于判断「一口气输出」出在桥还是渲染 */
  dataChunk: (bytes: number) => void
}

/**
 * 把一次请求异常转成诊断面板/日志使用的结构化错误。
 */
export const toDiagErrorInfo = (error: unknown): DiagErrorInfo => errorDetail(error)

/**
 * 渲染层统计。全局单例（不绑定某一次请求），因为一次回答可能跨多个 Markdown 视图。
 * 开发者诊断面板读取它，用来验证流式期间界面是否真的在刷新。
 */
const renderStats: DiagRender = { commits: 0, costMs: 0, lastLength: 0 }

export const diagRenderCommit = (length: number, costMs: number): void => {
  renderStats.commits += 1
  renderStats.costMs += costMs
  renderStats.lastLength = length
  if (state.enabled) {
    // 通知面板刷新：useSyncExternalStore 只有在快照引用变化时才重渲染
    scheduleEmit()
  }
}

export const diagRenderSnapshot = (): DiagRender => ({ ...renderStats })

const formatConsoleArg = (value: unknown): string => {
  if (typeof value === 'string') {
    return value
  }
  if (value instanceof Error) {
    return `${value.name}: ${value.message}${value.stack ? `\n${value.stack}` : ''}`
  }
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/**
 * 安装全局错误/警告采集：控制台 error/warn、未捕获异常和未处理的 Promise 拒绝。
 * 只写入内存诊断缓冲，不上报。重复调用无副作用。
 */
let captureInstalled = false
export const installDiagCapture = (): void => {
  if (captureInstalled || typeof window === 'undefined') {
    return
  }
  captureInstalled = true
  const originalError = console.error.bind(console)
  const originalWarn = console.warn.bind(console)
  console.error = (...args: unknown[]) => {
    originalError(...args)
    const text = args.map(formatConsoleArg).join(' ')
    const error = args.find((arg) => arg instanceof Error)
    pushEvent('error', 'console', text, error instanceof Error ? error.stack : undefined)
  }
  console.warn = (...args: unknown[]) => {
    originalWarn(...args)
    const text = args.map(formatConsoleArg).join(' ')
    const error = args.find((arg) => arg instanceof Error)
    pushEvent('warn', 'console', text, error instanceof Error ? error.stack : undefined)
  }
  window.addEventListener('error', (event) => {
    const error = (event as ErrorEvent).error
    pushEvent(
      'error',
      'window',
      event.message || 'Uncaught error',
      `${event.filename || ''}:${event.lineno || 0}:${event.colno || 0}${
        error instanceof Error && error.stack ? `\n${error.stack}` : ''
      }`
    )
  })
  window.addEventListener('unhandledrejection', (event) => {
    const reason = (event as PromiseRejectionEvent).reason
    const detail = reason instanceof Error ? reason.stack : formatConsoleArg(reason)
    pushEvent('error', 'promise', reason instanceof Error ? reason.message : String(reason), detail)
  })
}

/** 订阅诊断状态，供设置面板实时刷新 */
export const useDiag = (): DiagState =>
  useSyncExternalStore(diagStore.subscribe, diagStore.getSnapshot, diagStore.getSnapshot)
