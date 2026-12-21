import { android, saveAndroidHistory, shareExportedHtml } from '../app/android.js'
import {
  diagRenderSnapshot,
  diagStore,
  redactSensitive,
  type DiagEntry,
  type DiagEvent,
  type DiagRender,
} from './diagStore.js'

export type DiagLogEnvironment = Record<string, string>

export type DiagLogInput = {
  entries: readonly DiagEntry[]
  events: readonly DiagEvent[]
  render: DiagRender
  environment: DiagLogEnvironment
  generatedAt: Date
}

const pad2 = (value: number): string => String(value).padStart(2, '0')

/** 生成按时间排序、可安全分享的 ASCII 日志文件名。 */
export const diagnosticLogFileName = (date: Date): string =>
  `deepseek-re-diagnostics-${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(
    date.getDate()
  )}-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}.txt`

const formatTime = (at: number): string => {
  const date = new Date(at)
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(
    date.getHours()
  )}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
}

const readAppVersion = (): string => {
  try {
    return (
      android?.appVersion?.() ||
      document.querySelector<HTMLMetaElement>('meta[name="application-version"]')?.content ||
      'unknown'
    )
  } catch {
    return 'unknown'
  }
}

/** 采集设备和运行环境；不包含 API Key、账户资料或任何对话正文。 */
export const collectDiagEnvironment = (): DiagLogEnvironment => {
  const env: DiagLogEnvironment = {
    appVersion: readAppVersion(),
    runtime: android ? 'HarmonyOS ArkWeb (native bridge)' : 'Web browser',
    userAgent: typeof navigator === 'undefined' ? 'unknown' : navigator.userAgent,
    language: typeof navigator === 'undefined' ? 'unknown' : navigator.language,
    locale: typeof document === 'undefined' ? 'unknown' : document.documentElement.lang || 'unknown',
    theme:
      typeof document !== 'undefined' && document.body.hasAttribute('data-ds-dark-theme')
        ? 'dark'
        : 'light',
    viewport:
      typeof window === 'undefined' ? 'unknown' : `${window.innerWidth}x${window.innerHeight}`,
    screen:
      typeof screen === 'undefined' ? 'unknown' : `${screen.width}x${screen.height}`,
    devicePixelRatio: typeof window === 'undefined' ? 'unknown' : String(window.devicePixelRatio),
    timezone:
      typeof Intl === 'undefined'
        ? 'unknown'
        : Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown',
    online:
      typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean'
        ? 'unknown'
        : String(navigator.onLine),
    touch:
      typeof navigator === 'undefined'
        ? 'unknown'
        : String(navigator.maxTouchPoints > 0 || 'ontouchstart' in window),
    nativeBridge: String(Boolean(android)),
  }
  if (android) {
    try {
      env.bridgeMethods = Object.keys(android)
        .filter((key) => typeof (android as unknown as Record<string, unknown>)[key] === 'function')
        .sort()
        .join(', ')
      env.statusInset = String(android.statusInset())
      env.buttonNavigationInset = String(android.buttonNavigationInset())
      env.systemFontScale = String(android.systemFontScale())
    } catch (error) {
      env.bridgeError = error instanceof Error ? error.message : String(error)
    }
  }
  return env
}

const formatEntry = (entry: DiagEntry, index: number): string[] => {
  const lines: string[] = []
  lines.push(`--- 记录 #${index + 1} · ${formatTime(entry.at)} ---`)
  if (entry.id) {
    lines.push(`ID: ${entry.id}`)
  }
  if (entry.sessionId) {
    lines.push(`会话: ${entry.sessionId}`)
  }
  const provider = [entry.providerKind, entry.providerName, entry.providerId]
    .filter((part, position, list) => part && list.indexOf(part) === position)
    .join(' / ')
  lines.push(`服务商: ${provider || 'unknown'}`)
  lines.push(`模型: ${entry.model || 'unknown'}`)
  lines.push(`协议: ${entry.format} · 工具协议: ${entry.toolProtocol}`)
  lines.push(`地址: ${entry.endpoint}`)
  lines.push(`请求参数: ${entry.requestFlags}`)
  if (entry.requestDetail) {
    lines.push(`请求摘要: ${entry.requestDetail}`)
  }
  const responseLine = [
    entry.responseStatus !== undefined ? `HTTP ${entry.responseStatus}` : '',
    entry.responseType || '',
  ]
    .filter(Boolean)
    .join(' · ')
  if (responseLine) {
    lines.push(`响应: ${responseLine}`)
  }
  if (entry.durationMs !== undefined) {
    lines.push(`耗时: ${entry.durationMs}ms`)
  }
  if (entry.stopReason) {
    lines.push(`结束原因: ${entry.stopReason}`)
  }
  if (entry.usage) {
    lines.push(
      `用量: input=${entry.usage.inputTokens ?? '-'} output=${entry.usage.outputTokens ?? '-'} total=${
        entry.usage.totalTokens ?? '-'
      }${entry.usage.estimated ? ' (estimated)' : ''}`
    )
  }
  lines.push(`解析结果: 正文 ${entry.resultText} 字 / 思考 ${entry.resultThinking} 字`)
  if (entry.pace && entry.pace.chunks > 0) {
    lines.push(
      `桥投递: ${entry.pace.chunks} 块 / 跨 ${entry.pace.spanMs}ms / 均块 ${Math.round(
        entry.pace.sizes.reduce((sum, size) => sum + size, 0) / entry.pace.sizes.length
      )}B / 间隔样本 ${entry.pace.gaps.slice(0, 12).join(',') || '-'}`
    )
  }
  if (entry.error) {
    lines.push(`错误: ${entry.error}`)
  }
  if (entry.errorDetail) {
    lines.push(
      `错误详情: ${JSON.stringify({
        name: entry.errorDetail.name,
        kind: entry.errorDetail.kind,
        status: entry.errorDetail.status,
        code: entry.errorDetail.code,
        message: entry.errorDetail.message,
        stack: entry.errorDetail.stack,
      })}`
    )
  }
  if (entry.rounds.length > 0) {
    lines.push(`轮次 (${entry.rounds.length}):`)
    entry.rounds.forEach((round) => {
      lines.push(
        `  [轮 ${round.round} · ${round.kind}] 帧=${round.frames} 工具=${round.tools} 正文=${round.textChars} 思考=${round.thinkingChars} ${
          round.complete ? '完整' : '未完整'
        }${round.nonSse ? ` 非SSE=${round.nonSse}` : ''}`
      )
      lines.push(`    首帧: ${round.first || '(无)'}`)
      lines.push(`    末帧: ${round.last || '(无)'}`)
    })
  }
  return lines
}

const sanitizeDeep = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return redactSensitive(value)
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeDeep)
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        sanitizeDeep(item),
      ])
    )
  }
  return value
}

/** 把诊断快照格式化为完整、可读的文本日志；末尾附带完整 JSON 快照。 */
export const buildDiagnosticLog = ({
  entries,
  events,
  render,
  environment,
  generatedAt,
}: DiagLogInput): string => {
  const lines: string[] = []
  lines.push('============================================================')
  lines.push('DeepSeek Re 开发者诊断日志')
  lines.push(`生成时间: ${generatedAt.toISOString()} (${formatTime(generatedAt.getTime())})`)
  lines.push('============================================================')
  lines.push('')
  lines.push('[运行环境]')
  for (const [key, value] of Object.entries(environment)) {
    lines.push(`${key}: ${value}`)
  }
  lines.push('')
  lines.push('[渲染统计]')
  lines.push(
    `渲染提交 ${render.commits} 次 · 累计 ${render.costMs}ms · 最后内容 ${render.lastLength} 字`
  )
  lines.push('')
  lines.push(`[错误与警告事件] (${events.length})`)
  if (events.length === 0) {
    lines.push('(无)')
  } else {
    for (const event of events) {
      lines.push(
        `${formatTime(event.at)} [${event.level}] [${event.source}] ${event.message}`
      )
      if (event.detail) {
        lines.push(
          ...event.detail.split('\n').map((line) => `    ${line}`)
        )
      }
    }
  }
  lines.push('')
  lines.push(`[请求诊断] (${entries.length})`)
  if (entries.length === 0) {
    lines.push('(无)')
  } else {
    entries.forEach((entry, index) => {
      lines.push(...formatEntry(entry, index))
      lines.push('')
    })
  }
  const snapshot = sanitizeDeep({
    generatedAt: generatedAt.toISOString(),
    environment,
    render,
    events,
    entries,
  })
  lines.push('[完整 JSON 快照]')
  lines.push(JSON.stringify(snapshot, null, 2))
  lines.push('')
  return redactSensitive(lines.join('\n'))
}

export type DiagExportResult = {
  name: string
  saved: boolean
  shared: boolean
}

/**
 * 导出诊断日志：与对话分享一致，原生端保存到公共 Download/DeepSeek Re/，
 * 随后把同一份文件交给系统分享面板；浏览器环境走下载。
 */
export const exportDiagnosticLog = async (): Promise<DiagExportResult> => {
  const generatedAt = new Date()
  const name = diagnosticLogFileName(generatedAt)
  const snapshot = diagStore.getSnapshot()
  const content = buildDiagnosticLog({
    entries: snapshot.entries,
    events: snapshot.events,
    render: diagRenderSnapshot(),
    environment: collectDiagEnvironment(),
    generatedAt,
  })
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  if (android) {
    const saved = await saveAndroidHistory(name, blob)
    if (!saved) {
      return { name, saved: false, shared: false }
    }
    return { name, saved: true, shared: shareExportedHtml(name) }
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return { name, saved: true, shared: false }
}
