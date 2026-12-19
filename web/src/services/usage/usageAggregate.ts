import type { UsageRecord } from './types.js'

/** 用量统计范围 */
export type UsageRange = 'today' | '7d' | '30d' | 'all'

const pad = (value: number) => String(value).padStart(2, '0')

export const dayKeyOf = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

/** 范围起点（本地自然日零点） */
export const rangeStart = (range: UsageRange, now = new Date()): number => {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  if (range === 'today') {
    return start.getTime()
  }
  if (range === '7d') {
    start.setDate(start.getDate() - 6)
    return start.getTime()
  }
  if (range === '30d') {
    start.setDate(start.getDate() - 29)
    return start.getTime()
  }
  return 0
}

export const filterRecordsByRange = (
  records: UsageRecord[],
  range: UsageRange,
  now = new Date()
): UsageRecord[] => {
  if (range === 'all') {
    return records
  }
  const start = rangeStart(range, now)
  return records.filter((record) => record.at >= start)
}

export type UsageTotals = {
  requests: number
  failed: number
  unknownUsage: number
  /** 服务商未报告用量、由字符数估算 token 的请求数 */
  estimatedUsage: number
  inputTokens: number
  outputTokens: number
  reasoningTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  totalTokens: number
  /** 命中缓存 / (输入 + 缓存读 + 缓存写)；没有报告过 usage 时为 null */
  cacheHitRate: number | null
}

export const sumUsage = (records: UsageRecord[]): UsageTotals => {
  const totals: UsageTotals = {
    requests: 0,
    failed: 0,
    unknownUsage: 0,
    estimatedUsage: 0,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 0,
    cacheHitRate: null,
  }
  let cacheDenominator = 0
  for (const record of records) {
    totals.requests += 1
    if (record.status === 'failed') {
      totals.failed += 1
    }
    if (!record.usageKnown) {
      totals.unknownUsage += 1
    }
    if (record.usageEstimated) {
      totals.estimatedUsage += 1
    }
    totals.inputTokens += record.inputTokens
    totals.outputTokens += record.outputTokens
    totals.reasoningTokens += record.reasoningTokens
    totals.cacheReadTokens += record.cacheReadTokens
    totals.cacheWriteTokens += record.cacheWriteTokens
    totals.totalTokens += record.totalTokens
    if (record.usageKnown) {
      cacheDenominator += record.inputTokens + record.cacheReadTokens + record.cacheWriteTokens
    }
  }
  totals.cacheHitRate = cacheDenominator > 0 ? totals.cacheReadTokens / cacheDenominator : null
  return totals
}

export type UsageBucket = {
  key: string
  name: string
  /** 按模型分组时带上供应商名（界面显示「模型 · 供应商」） */
  providerName?: string
  requests: number
  totalTokens: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
}

const groupUsage = (
  records: UsageRecord[],
  keyOf: (record: UsageRecord) => { key: string; name: string; providerName?: string }
): UsageBucket[] => {
  const map = new Map<string, UsageBucket>()
  for (const record of records) {
    const { key, name, providerName } = keyOf(record)
    let bucket = map.get(key)
    if (!bucket) {
      bucket = {
        key,
        name,
        ...(providerName ? { providerName } : {}),
        requests: 0,
        totalTokens: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
      }
      map.set(key, bucket)
    }
    bucket.requests += 1
    bucket.totalTokens += record.totalTokens
    bucket.inputTokens += record.inputTokens
    bucket.outputTokens += record.outputTokens
    bucket.cacheReadTokens += record.cacheReadTokens
  }
  return [...map.values()].sort((a, b) => b.totalTokens - a.totalTokens || b.requests - a.requests)
}

export const usageByModel = (records: UsageRecord[]): UsageBucket[] =>
  groupUsage(records, (record) => ({
    key: `${record.providerId}:${record.modelId}`,
    name: record.modelName || record.modelId,
    providerName: record.providerName || record.providerId,
  }))

export const usageByProvider = (records: UsageRecord[]): UsageBucket[] =>
  groupUsage(records, (record) => ({
    key: record.providerId,
    name: record.providerName || record.providerId,
  }))

/** 没有关联会话（旧记录 / 请求未带上会话）时归入这一桶，界面按当前语言显示名称 */
export const EARLIER_SESSION_KEY = '__earlier__'

export const usageBySession = (
  records: UsageRecord[],
  titles: ReadonlyMap<string, string>
): UsageBucket[] =>
  groupUsage(records, (record) => {
    const sessionId = record.sessionId
    if (!sessionId) {
      return { key: EARLIER_SESSION_KEY, name: 'Earlier' }
    }
    const title = titles.get(sessionId)?.trim()
    return { key: sessionId, name: title ? title : sessionId }
  })

export type TrendPart = { key: string; tokens: number }
export type TrendBucket = { label: string; totalTokens: number; parts: TrendPart[] }
export type TrendSeries = { key: string; name: string; totalTokens: number }
export type TrendResult = { buckets: TrendBucket[]; series: TrendSeries[] }

/** 超出前 N 名的系列合并成这一项，名称由界面按当前语言给出 */
export const OTHER_SERIES_KEY = '__other__'
const TREND_SERIES_LIMIT = 6

/** 同一模型挂在不同供应商下算不同系列，避免不同供应商的同名模型混在一起 */
const trendSeriesKey = (record: UsageRecord): string => `${record.providerId}|${record.modelId}`

type RawTrendBucket = { label: string; totalTokens: number; tokens: Map<string, number> }

/**
 * 跨模型堆叠趋势：today 为 24 个小时桶，7d 为最近 7 天，30d / all 为最近 30 天。
 * 桶始终覆盖整个区间（没有数据的桶 tokens 为 0），每个桶的 parts 只含非零系列。
 */
export const trendSeries = (
  records: UsageRecord[],
  range: UsageRange,
  now = new Date()
): TrendResult => {
  const raw: RawTrendBucket[] = []
  const index = new Map<string, number>()
  if (range === 'today') {
    for (let hour = 0; hour < 24; hour += 1) {
      index.set(`hour-${hour}`, raw.length)
      raw.push({ label: `${hour}`, totalTokens: 0, tokens: new Map() })
    }
  } else {
    const days = range === '7d' ? 7 : 30
    for (let offset = days - 1; offset >= 0; offset -= 1) {
      const date = new Date(now)
      date.setHours(0, 0, 0, 0)
      date.setDate(date.getDate() - offset)
      index.set(dayKeyOf(date), raw.length)
      raw.push({
        label: `${date.getMonth() + 1}/${date.getDate()}`,
        totalTokens: 0,
        tokens: new Map(),
      })
    }
  }

  const todayKey = dayKeyOf(now)
  const totals = new Map<string, TrendSeries>()
  for (const record of records) {
    const date = new Date(record.at)
    const bucketKey =
      range === 'today'
        ? dayKeyOf(date) === todayKey
          ? `hour-${date.getHours()}`
          : null
        : dayKeyOf(date)
    const bucketIndex = bucketKey === null ? undefined : index.get(bucketKey)
    if (bucketIndex === undefined) {
      continue
    }
    const key = trendSeriesKey(record)
    const bucket = raw[bucketIndex]
    bucket.totalTokens += record.totalTokens
    bucket.tokens.set(key, (bucket.tokens.get(key) ?? 0) + record.totalTokens)
    const series = totals.get(key)
    if (series) {
      series.totalTokens += record.totalTokens
    } else {
      totals.set(key, {
        key,
        // 系列按「供应商 + 模型」区分，图例里带上供应商名，
        // 避免不同服务商的同名模型在同一个图例里看起来一样。
        name: [record.modelName || record.modelId, record.providerName]
          .filter((part) => part && part.length > 0)
          .join(' · '),
        totalTokens: record.totalTokens,
      })
    }
  }

  const ordered = [...totals.values()]
    .filter((series) => series.totalTokens > 0)
    .sort((a, b) => b.totalTokens - a.totalTokens)
  const series = ordered.slice(0, TREND_SERIES_LIMIT)
  const rest = ordered.slice(TREND_SERIES_LIMIT)
  if (rest.length > 0) {
    series.push({
      key: OTHER_SERIES_KEY,
      name: '其他',
      totalTokens: rest.reduce((sum, item) => sum + item.totalTokens, 0),
    })
  }

  const buckets: TrendBucket[] = raw.map((bucket) => {
    const parts: TrendPart[] = []
    for (const entry of series) {
      const tokens =
        entry.key === OTHER_SERIES_KEY
          ? rest.reduce((sum, item) => sum + (bucket.tokens.get(item.key) ?? 0), 0)
          : (bucket.tokens.get(entry.key) ?? 0)
      if (tokens > 0) {
        parts.push({ key: entry.key, tokens })
      }
    }
    return { label: bucket.label, totalTokens: bucket.totalTokens, parts }
  })

  return { buckets, series }
}

export type CalendarCell = { date: string; tokens: number; level: 0 | 1 | 2 | 3 | 4 }

export type UsageCalendar = {
  /** weeks 列 × 7 天（周一起始）；最后一周可能包含今天之后的日期（tokens 为 0） */
  weeks: CalendarCell[][]
  activeDays: number
  currentStreak: number
  longestStreak: number
  peakTokens: number
  totalTokens: number
}

const levelFor = (tokens: number, peak: number): CalendarCell['level'] => {
  if (tokens <= 0 || peak <= 0) {
    return 0
  }
  const ratio = tokens / peak
  if (ratio > 0.75) return 4
  if (ratio > 0.5) return 3
  if (ratio > 0.25) return 2
  return 1
}

const dayNumber = (key: string): number => {
  const [year, month, day] = key.split('-').map(Number)
  return Math.floor(Date.UTC(year, (month ?? 1) - 1, day ?? 1) / 86_400_000)
}

export const activityCalendar = (
  records: UsageRecord[],
  weeks = 12,
  now = new Date()
): UsageCalendar => {
  const dayTokens = new Map<string, number>()
  for (const record of records) {
    const key = dayKeyOf(new Date(record.at))
    dayTokens.set(key, (dayTokens.get(key) ?? 0) + record.totalTokens)
  }
  let peakTokens = 0
  let totalTokens = 0
  for (const tokens of dayTokens.values()) {
    peakTokens = Math.max(peakTokens, tokens)
    totalTokens += tokens
  }

  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const weekday = (today.getDay() + 6) % 7 // 周一 = 0
  const weekStart = new Date(today)
  weekStart.setDate(weekStart.getDate() - weekday)
  const gridStart = new Date(weekStart)
  gridStart.setDate(gridStart.getDate() - (weeks - 1) * 7)

  const columns: CalendarCell[][] = []
  let activeDays = 0
  for (let week = 0; week < weeks; week += 1) {
    const column: CalendarCell[] = []
    for (let day = 0; day < 7; day += 1) {
      const date = new Date(gridStart)
      date.setDate(gridStart.getDate() + week * 7 + day)
      const key = dayKeyOf(date)
      const tokens = dayTokens.get(key) ?? 0
      if (tokens > 0) {
        activeDays += 1
      }
      column.push({ date: key, tokens, level: levelFor(tokens, peakTokens) })
    }
    columns.push(column)
  }

  // 连续活跃：longest 取数据里最长的连续天；current 从今天往回数
  const activeKeys = [...dayTokens.entries()]
    .filter(([, tokens]) => tokens > 0)
    .map(([key]) => dayNumber(key))
    .sort((a, b) => a - b)
  let longestStreak = 0
  let run = 0
  let previous: number | null = null
  for (const value of activeKeys) {
    run = previous !== null && value === previous + 1 ? run + 1 : 1
    longestStreak = Math.max(longestStreak, run)
    previous = value
  }
  let currentStreak = 0
  let cursor = dayNumber(dayKeyOf(today))
  while (dayTokens.has(dayNumberKey(cursor)) && (dayTokens.get(dayNumberKey(cursor)) ?? 0) > 0) {
    currentStreak += 1
    cursor -= 1
  }

  return { weeks: columns, activeDays, currentStreak, longestStreak, peakTokens, totalTokens }
}

const dayNumberKey = (value: number): string => {
  const date = new Date(value * 86_400_000)
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

/** 最近 N 条请求（新的在前） */
export const recentUsageRecords = (records: UsageRecord[], limit = 10): UsageRecord[] =>
  [...records].sort((a, b) => b.at - a.at).slice(0, limit)
