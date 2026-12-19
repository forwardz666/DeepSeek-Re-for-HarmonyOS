import type { AssistantMessage } from './types.js'

/** 回答结束后展示的任务统计（tokens / TTFT / 速度 / 总耗时） */
export type ReplyStats = {
  /** 累计输入（含缓存）+ 输出 tokens */
  totalTokens?: number
  /** tokens 为按字符数估算（服务商未报告用量） */
  estimated?: boolean
  /** 首 token 延迟（毫秒） */
  ttftMs?: number
  /** 任务总耗时（毫秒） */
  durationMs?: number
  /** 生成速度（输出 tokens / 秒，从首 token 到结束） */
  speed?: number
}

const sumUsageTokens = (usage: NonNullable<AssistantMessage['usage']>) =>
  usage.input_tokens +
  usage.cache_creation_input_tokens +
  usage.cache_read_input_tokens +
  usage.output_tokens

/**
 * 从回答的 metrics 取任务统计；旧消息没有 metrics 时退回到 usage 里能拿到的 tokens。
 * 没有任何可展示数据时返回 null（不显示统计行）。
 */
export const getReplyStats = (message: AssistantMessage): ReplyStats | null => {
  const metrics = message.metrics
  let totalTokens = metrics?.totalTokens
  let outputTokens = metrics?.outputTokens
  let estimated = metrics?.estimated === true
  if (totalTokens === undefined && message.usage) {
    totalTokens = sumUsageTokens(message.usage)
    outputTokens = message.usage.output_tokens
    estimated = message.usage.estimated === true
  }
  const stats: ReplyStats = {}
  if (totalTokens !== undefined && totalTokens > 0) {
    stats.totalTokens = totalTokens
    if (estimated) {
      stats.estimated = true
    }
  }
  const startedAt = metrics?.startedAt
  const firstTokenAt = metrics?.firstTokenAt
  const finishedAt = metrics?.finishedAt
  if (startedAt !== undefined && finishedAt !== undefined && finishedAt >= startedAt) {
    stats.durationMs = finishedAt - startedAt
  }
  if (
    startedAt !== undefined &&
    firstTokenAt !== undefined &&
    firstTokenAt >= startedAt &&
    finishedAt !== undefined &&
    finishedAt >= firstTokenAt
  ) {
    stats.ttftMs = firstTokenAt - startedAt
    const generationMs = finishedAt - firstTokenAt
    if (outputTokens !== undefined && outputTokens > 0 && generationMs > 0) {
      stats.speed = outputTokens / (generationMs / 1000)
    }
  }
  return Object.keys(stats).length > 0 ? stats : null
}

/** 19.16M / 2.6K / 950 这种紧凑 token 数 */
export const formatCompactTokens = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) {
    return '0'
  }
  const trim = (text: string) => text.replace(/\.?0+$/, '')
  if (value >= 1_000_000) {
    return `${trim((value / 1_000_000).toFixed(2))}M`
  }
  if (value >= 1_000) {
    return `${trim((value / 1_000).toFixed(2))}K`
  }
  return String(Math.round(value))
}

/** 生成速度：保留 1 位小数，如 84.4 t/s */
export const formatSpeed = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) {
    return '0.0'
  }
  return value >= 1000 ? value.toFixed(0) : value.toFixed(1)
}

/** TTFT：4.18秒 / 4.18s */
export const formatTtft = (ms: number, locale: string): string => {
  const seconds = (Math.max(0, ms) / 1000).toFixed(2)
  return locale === 'zh-CN' ? `${seconds}秒` : `${seconds}s`
}

/** 总耗时：18分钟 37秒 / 18m 37s；不足 1 分钟显示秒 */
export const formatElapsed = (ms: number, locale: string): string => {
  const zh = locale === 'zh-CN'
  if (ms < 1000) {
    const rounded = Math.max(1, Math.round(ms))
    return zh ? `${rounded}毫秒` : `${rounded}ms`
  }
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) {
    return zh ? `${seconds}秒` : `${seconds}s`
  }
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  if (hours > 0) {
    return zh ? `${hours}小时 ${minutes}分钟` : `${hours}h ${minutes}m`
  }
  return zh ? `${minutes}分钟 ${rest}秒` : `${minutes}m ${rest}s`
}
