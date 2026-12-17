/**
 * 开发者诊断：把第三方 API 请求的关键现场收集到内存，供设置页「开发者诊断」
 * 面板直接展示。
 *
 * 为什么需要它：第三方服务商返回的 SSE 形态差异很大，正文可能藏在
 * choices[].message、choices[].delta.text、output_item.done 的 content[] 等
 * 不同位置。只靠读代码无法确定真实形态，必须看到真实数据。
 *
 * 只保留最近一次请求的环形缓冲（有上限），不写盘、不上传。
 */

import { useSyncExternalStore } from 'react'

export type DiagFrame = {
  /** 第几轮（工具循环的轮次，从 1 开始） */
  round: number
  /** chat / responses / messages / direct */
  kind: string
  /** 该轮首帧原文（截断） */
  first: string
  /** 该轮末帧原文（截断） */
  last: string
  frames: number
  tools: number
  textChars: number
  thinkingChars: number
  complete: boolean
  /** 该轮是否非 SSE 响应 */
  nonSse: string
}

export type DiagEntry = {
  at: number
  endpoint: string
  format: string
  toolProtocol: string
  model: string
  /** 请求体里是否带 stream:true、tools */
  requestFlags: string
  rounds: DiagFrame[]
  /** 最终解析结果：正文/思考字数 */
  resultText: number
  resultThinking: number
  error: string
  /** 原生桥投递节奏：首个分块到末个分块的耗时与批次数 */
  pace?: DiagPace
  /** 渲染层实际刷新次数与累计耗时，用来验证流式是否真的在刷新 */
  render?: DiagRender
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

const MAX_ENTRIES = 5
const MAX_FRAME_CHARS = 600

type State = {
  entries: DiagEntry[]
  enabled: boolean
}

let state: State = { entries: [], enabled: true }

const listeners = new Set<() => void>()

const emit = (): void => {
  for (const listener of listeners) {
    listener()
  }
}

/** 合并高频更新：每个 SSE 分块都 emit 会触发成百上千次渲染 */
let emitTimer = 0
const scheduleEmit = (): void => {
  if (emitTimer !== 0) {
    return
  }
  emitTimer = window.setTimeout(() => {
    emitTimer = 0
    // useSyncExternalStore 比较快照引用：必须换新对象，否则订阅方不会刷新
    state = { ...state, entries: [...state.entries] }
    emit()
  }, 150)
}

export const diagStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  getSnapshot(): State {
    return state
  },
  setEnabled(enabled: boolean): void {
    state = { ...state, enabled }
    emit()
  },
  clear(): void {
    state = { ...state, entries: [] }
    emit()
  },
}

/**
 * 诊断数据脱敏：endpoint 可能带 query 鉴权参数，SSE 帧也可能含 token / 密钥。
 * 面板要能展示排障信息，但不能把凭据直接暴露给截图。
 */
const SECRET_PATTERN =
  /("?(?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|secret|password|token)"?\s*[:=]\s*"?)([^"\s,}&]+)/gi

const redactSensitive = (value: string): string => value.replace(SECRET_PATTERN, '$1***')

/** 只保留 origin + pathname，丢掉 query / fragment 中的鉴权参数。 */
const sanitizeEndpoint = (value: string): string => {
  try {
    const url = new URL(value)
    return `${url.origin}${url.pathname}`
  } catch {
    return value.replace(/[?#].*$/, '')
  }
}

const truncate = (value: string): string => {
  const safe = redactSensitive(value)
  return safe.length > MAX_FRAME_CHARS ? `${safe.slice(0, MAX_FRAME_CHARS)}…(截断)` : safe
}

/**
 * 开始一次请求的记录。返回一个句柄，供逐轮追加与结束。
 */
export const diagBegin = (info: {
  endpoint: string
  format: string
  toolProtocol: string
  model: string
  stream: boolean
  hasTools: boolean
}): DiagHandle => {
  const entry: DiagEntry = {
    at: Date.now(),
    endpoint: sanitizeEndpoint(info.endpoint),
    format: info.format,
    toolProtocol: info.toolProtocol,
    model: info.model,
    requestFlags: `stream=${info.stream} tools=${info.hasTools}`,
    rounds: [],
    resultText: 0,
    resultThinking: 0,
    error: '',
  }
  if (state.enabled) {
    state = { ...state, entries: [entry, ...state.entries].slice(0, MAX_ENTRIES) }
    emit()
  }
  return {
    entry,
    push(frame: Omit<DiagFrame, 'kind'> & { kind: string }): void {
      if (!state.enabled) {
        return
      }
      entry.rounds.push({
        ...frame,
        first: truncate(frame.first),
        last: truncate(frame.last),
      })
      scheduleEmit()
    },
    finish(result: { text: number; thinking: number; error?: string }): void {
      if (!state.enabled) {
        return
      }
      entry.resultText = result.text
      entry.resultThinking = result.thinking
      entry.error = result.error ?? ''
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
  finish: (result: { text: number; thinking: number; error?: string }) => void
  /** 记录一次原生桥数据投递，用于判断「一口气输出」出在桥还是渲染 */
  dataChunk: (bytes: number) => void
}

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

/** 订阅诊断状态，供设置面板实时刷新 */
export const useDiag = (): State =>
  useSyncExternalStore(diagStore.subscribe, diagStore.getSnapshot, diagStore.getSnapshot)
