import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { DEEPSEEK_MODELS } from '../../services/api/chatConfig.js'
import { useSettings } from '../../services/settings.js'
import {
  activityCalendar,
  filterRecordsByRange,
  OTHER_SERIES_KEY,
  recentUsageRecords,
  sumUsage,
  trendSeries,
  usageByModel,
  usageByProvider,
  type UsageBucket,
  type UsageRange,
} from '../../services/usage/usageAggregate.js'
import { ensureLegacyUsageMigrated } from '../../services/usage/usageRecorder.js'
import { clearUsageRecords, readUsageRecords } from '../../services/usage/usageStore.js'
import type { UsageRecord } from '../../services/usage/types.js'
import { ScrollingText, SettingsButton, SettingsGroup, SettingsNote, SettingsTabs } from './ui/index.js'
import styles from './UsagePanel.module.css'

/** 紧凑数字：中文万/亿，英文 K/M */
const compactTokens = (value: number, zh: boolean): string => {
  if (zh) {
    if (value >= 100_000_000) {
      return `${(value / 100_000_000).toFixed(1)} 亿`
    }
    if (value >= 10_000) {
      return `${(value / 10_000).toFixed(1)} 万`
    }
    return Math.round(value).toLocaleString('en-US')
  }
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1)}K`
  }
  return Math.round(value).toLocaleString('en-US')
}

/** 堆叠趋势的固定调色板：按系列在 trend.series 里的下标取色，同一系列配色稳定 */
const TREND_COLORS = [
  '#4f8cff',
  '#22c55e',
  '#f59e0b',
  '#ef4444',
  '#a855f7',
  '#06b6d4',
  '#ec4899',
  '#84cc16',
  '#f97316',
  '#64748b',
]

const trendColor = (index: number): string => TREND_COLORS[index % TREND_COLORS.length]

/** 用量面板：嵌在设置页「用量统计」里，只展示本机记录的 token 事实 */
export const UsagePanel = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const catalog = useSettings((state) => state.chatCatalog)
  const zh = locale === 'zh-CN'
  const tr = (chinese: string, english: string) => (zh ? chinese : english)
  const [records, setRecords] = useState<UsageRecord[] | null>(null)
  const [range, setRange] = useState<UsageRange>('today')
  const [tab, setTab] = useState<'model' | 'provider'>('model')
  const [confirming, setConfirming] = useState(false)

  const reload = useCallback(async () => {
    await ensureLegacyUsageMigrated()
    setRecords(await readUsageRecords())
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const filtered = useMemo(
    () => (records ? filterRecordsByRange(records, range) : []),
    [records, range]
  )
  const totals = useMemo(() => sumUsage(filtered), [filtered])
  const modelBuckets = useMemo(() => usageByModel(filtered).slice(0, 8), [filtered])
  const providerBuckets = useMemo(() => usageByProvider(filtered).slice(0, 8), [filtered])
  const trend = useMemo(() => trendSeries(filtered, range), [filtered, range])
  const calendar = useMemo(() => activityCalendar(records ?? [], 12), [records])
  const recent = useMemo(() => recentUsageRecords(records ?? [], 8), [records])
  /** 当前目录里还存在的供应商 / 模型，用于给已删除的条目打标记 */
  const catalogState = useMemo(() => {
    const providerIds = new Set(catalog.providers.map((provider) => provider.id))
    const externalModels = new Set(
      catalog.models.map((model) => `${model.providerId}|${model.apiModelId}`)
    )
    const deepSeekModels = new Set<string>()
    for (const model of [...DEEPSEEK_MODELS, ...(catalog.deepseekCustomModels ?? [])]) {
      deepSeekModels.add(model.id)
      deepSeekModels.add(model.apiModelId)
    }
    return { providerIds, externalModels, deepSeekModels }
  }, [catalog])

  if (records === null) {
    return <p className={styles.empty}>{tr('正在加载用量…', 'Loading usage…')}</p>
  }

  const deletedSuffix = tr('（已删除）', ' (deleted)')

  const providerLabel = (providerId: string, providerName: string): string => {
    const name = providerName || providerId
    if (providerId === 'deepseek' || catalogState.providerIds.has(providerId)) {
      return name
    }
    return `${name}${deletedSuffix}`
  }

  const isModelDeleted = (providerId: string, modelId: string): boolean => {
    if (providerId === 'deepseek') {
      return !catalogState.deepSeekModels.has(modelId)
    }
    if (!catalogState.providerIds.has(providerId)) {
      return true
    }
    return !catalogState.externalModels.has(`${providerId}|${modelId}`)
  }

  const modelLabel = (providerId: string, modelId: string, modelName: string): string => {
    const name = modelName || modelId
    return isModelDeleted(providerId, modelId) ? `${name}${deletedSuffix}` : name
  }

  const bucketLabel = (bucket: UsageBucket): string => {
    if (tab === 'provider') {
      return providerLabel(bucket.key, bucket.name)
    }
    // 按模型的 key 是 `${providerId}:${modelId}`，providerId 不含冒号
    const separator = bucket.key.indexOf(':')
    const providerId = separator >= 0 ? bucket.key.slice(0, separator) : bucket.key
    const modelId = separator >= 0 ? bucket.key.slice(separator + 1) : ''
    const model = modelLabel(providerId, modelId, bucket.name)
    // 模型后面备注服务商：不同服务商的同名模型一眼能分清
    const provider = providerLabel(providerId, bucket.providerName ?? providerId)
    return `${model} · ${provider}`
  }

  const buckets = tab === 'model' ? modelBuckets : providerBuckets
  const seriesColor = new Map(
    trend.series.map((series, index) => [series.key, trendColor(index)] as const)
  )
  const seriesName = (key: string): string =>
    key === OTHER_SERIES_KEY
      ? tr('其他', 'Other')
      : (trend.series.find((series) => series.key === key)?.name ?? key)
  const maxTrend = trend.buckets.reduce((max, bucket) => Math.max(max, bucket.totalTokens), 0)
  const hasTrend = trend.series.length > 0

  return (
    <>
      <div className={styles.tabBar}>
        <SettingsTabs
          value={range}
          onChange={setRange}
          label={tr('统计范围', 'Range')}
          options={[
            { id: 'today' as const, label: t('settingsUsageToday') },
            { id: '7d' as const, label: t('settingsUsage7Days') },
            { id: '30d' as const, label: t('settingsUsage30Days') },
            { id: 'all' as const, label: tr('全部', 'All') },
          ]}
        />
      </div>

      <SettingsGroup label={tr('总览', 'Overview')}>
        <div className={styles.metrics}>
          <div className={styles.metric}>
            <span className={styles.metricLabel}>{tr('总 Token', 'Total tokens')}</span>
            <span className={styles.metricValue}>{compactTokens(totals.totalTokens, zh)}</span>
            <span className={styles.metricSub}>
              {totals.requests} {t('settingsUsageRequests')}
            </span>
          </div>
          <div className={styles.metric}>
            <span className={styles.metricLabel}>{tr('缓存命中率', 'Cache hit')}</span>
            <span className={styles.metricValue}>
              {totals.cacheHitRate === null ? '—' : `${Math.round(totals.cacheHitRate * 100)}%`}
            </span>
            <span className={styles.metricSub}>
              {compactTokens(totals.cacheReadTokens, zh)} {tr('命中', 'hit')}
            </span>
          </div>
          <div className={styles.metric}>
            <span className={styles.metricLabel}>{tr('未报告用量', 'No usage')}</span>
            <span className={styles.metricValue}>{totals.unknownUsage}</span>
            <span className={styles.metricSub}>
              {tr(`失败 ${totals.failed} 次`, `${totals.failed} failed`)}
            </span>
          </div>
        </div>
        <div className={styles.breakdown}>
          <div className={styles.breakdownRow}>
            <span>{tr('输入（未命中缓存）', 'Input (uncached)')}</span>
            <span>{totals.inputTokens.toLocaleString('en-US')}</span>
          </div>
          <div className={styles.breakdownRow}>
            <span>{tr('缓存读取', 'Cache read')}</span>
            <span>{totals.cacheReadTokens.toLocaleString('en-US')}</span>
          </div>
          <div className={styles.breakdownRow}>
            <span>{tr('缓存写入', 'Cache write')}</span>
            <span>{totals.cacheWriteTokens.toLocaleString('en-US')}</span>
          </div>
          <div className={styles.breakdownRow}>
            <span>{tr('输出', 'Output')}</span>
            <span>{totals.outputTokens.toLocaleString('en-US')}</span>
          </div>
          {totals.reasoningTokens > 0 ? (
            <div className={styles.breakdownRow}>
              <span>{tr('推理（含在输出内）', 'Reasoning (inside output)')}</span>
              <span>{totals.reasoningTokens.toLocaleString('en-US')}</span>
            </div>
          ) : null}
          {totals.estimatedUsage > 0 ? (
            <div className={styles.breakdownRow}>
              <span>{tr('估算 token 的请求', 'Requests with estimated tokens')}</span>
              <span>{tr(`${totals.estimatedUsage} 次`, `${totals.estimatedUsage} req`)}</span>
            </div>
          ) : null}
        </div>
      </SettingsGroup>

      <SettingsGroup label={tr('趋势', 'Trend')}>
        {!hasTrend ? (
          <p className={styles.empty}>{t('settingsUsageEmpty')}</p>
        ) : (
          <>
            <div className={styles.trendLegend}>
              {trend.series.map((series) => (
                <span
                  className={styles.trendLegendItem}
                  key={series.key}
                  title={seriesName(series.key)}
                >
                  <span
                    className={styles.trendSwatch}
                    style={{ background: seriesColor.get(series.key) }}
                  />
                  <span className={styles.trendLegendName}>{seriesName(series.key)}</span>
                </span>
              ))}
            </div>
            <div className={styles.trend}>
              {trend.buckets.map((bucket, index) => {
                const tooltip = [
                  `${bucket.label} ${tr('总', 'total')} ${bucket.totalTokens}`,
                  ...bucket.parts.map((part) => `${seriesName(part.key)} ${part.tokens}`),
                ].join('\n')
                return (
                  <div
                    className={styles.trendSlot}
                    key={`${bucket.label}-${index}`}
                    title={tooltip}
                  >
                    {bucket.totalTokens > 0 ? (
                      <div
                        className={styles.trendBar}
                        style={{
                          height: `${Math.max(
                            4,
                            maxTrend > 0 ? (bucket.totalTokens / maxTrend) * 100 : 0
                          )}%`,
                        }}
                      >
                        {bucket.parts.map((part) => (
                          <span
                            key={part.key}
                            className={styles.trendSeg}
                            style={{
                              flexGrow: part.tokens,
                              background: seriesColor.get(part.key),
                            }}
                          />
                        ))}
                      </div>
                    ) : (
                      <div className={styles.trendBar} data-empty="" />
                    )}
                  </div>
                )
              })}
            </div>
            <div className={styles.trendAxis}>
              <span>{trend.buckets[0]?.label}</span>
              <span>{trend.buckets[Math.floor(trend.buckets.length / 2)]?.label}</span>
              <span>{trend.buckets[trend.buckets.length - 1]?.label}</span>
            </div>
          </>
        )}
      </SettingsGroup>

      <SettingsGroup label={tr('分布', 'Breakdown')}>
        <div className={styles.tabWrap}>
          <SettingsTabs
            value={tab}
            onChange={setTab}
            options={[
              { id: 'model' as const, label: tr('按模型', 'By model') },
              { id: 'provider' as const, label: tr('按供应商', 'By provider') },
            ]}
          />
        </div>
        {buckets.length === 0 ? (
          <p className={styles.empty}>{t('settingsUsageEmpty')}</p>
        ) : (
          <div className={styles.bucketList}>
            {buckets.map((bucket) => (
              <div className={styles.bucketRow} key={bucket.key}>
                <span className={styles.bucketName}>
                  <ScrollingText>{bucketLabel(bucket)}</ScrollingText>
                </span>
                <span className={styles.bucketMeta}>
                  {bucket.requests} {tr('次', 'req')} · {compactTokens(bucket.totalTokens, zh)}
                </span>
              </div>
            ))}
          </div>
        )}
      </SettingsGroup>

      <SettingsGroup label={tr('活跃日历（近 12 周）', 'Activity (last 12 weeks)')}>
        <div className={styles.calendarWrap}>
          <div className={styles.calendar}>
            {calendar.weeks.map((week, weekIndex) => (
              <div className={styles.calendarWeek} key={weekIndex}>
                {week.map((cell) => (
                  <span
                    key={cell.date}
                    className={styles.calendarCell}
                    data-level={cell.level}
                    title={`${cell.date}: ${cell.tokens}`}
                  />
                ))}
              </div>
            ))}
          </div>
          <p className={styles.calendarMeta}>
            {tr(
              `活跃 ${calendar.activeDays} 天 · 当前连续 ${calendar.currentStreak} 天 · 最长 ${calendar.longestStreak} 天`,
              `${calendar.activeDays} active days · streak ${calendar.currentStreak} · longest ${calendar.longestStreak}`
            )}
          </p>
        </div>
      </SettingsGroup>

      <SettingsGroup label={tr('最近请求', 'Recent requests')}>
        {recent.length === 0 ? (
          <p className={styles.empty}>{t('settingsUsageEmpty')}</p>
        ) : (
          <div className={styles.bucketList}>
            {recent.map((record) => (
              <div className={styles.requestRow} key={record.id}>
                <div className={styles.requestMain}>
                  <span className={styles.bucketName}>
                    <ScrollingText>
                      {modelLabel(record.providerId, record.modelId, record.modelName)}
                      {record.usageEstimated ? (
                        <span className={styles.estimatedTag}>{tr('估算', 'est.')}</span>
                      ) : null}
                    </ScrollingText>
                  </span>
                  <span className={styles.bucketMeta}>
                    <ScrollingText>
                      {new Date(record.at).toLocaleString(zh ? 'zh-CN' : 'en-US', {
                        month: 'numeric',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {' · '}
                      {providerLabel(record.providerId, record.providerName)}
                      {' · '}
                      {record.usageKnown
                        ? `${record.usageEstimated ? '≈ ' : ''}${compactTokens(record.totalTokens, zh)} tokens`
                        : tr('无用量数据', 'no usage')}
                    </ScrollingText>
                  </span>
                </div>
                <span className={styles.requestStatus} data-status={record.status}>
                  {record.status === 'completed'
                    ? tr('完成', 'ok')
                    : record.status === 'failed'
                      ? tr('失败', 'failed')
                      : tr('停止', 'stopped')}
                </span>
              </div>
            ))}
          </div>
        )}
      </SettingsGroup>

      <div className={styles.clearRow}>
        <SettingsButton
          variant="danger"
          onClick={() => {
            if (!confirming) {
              setConfirming(true)
              return
            }
            void (async () => {
              await clearUsageRecords()
              setConfirming(false)
              await reload()
            })()
          }}
          onBlur={() => setConfirming(false)}
        >
          {confirming ? t('settingsUsageClearConfirm') : t('settingsUsageClear')}
        </SettingsButton>
      </div>

      <SettingsNote>
        {tr(
          '统计只保存在本机：只记录 token 数、模型名与时间，不保存对话内容或密钥。未报告用量的供应商按字符数估算 token，并标记为「估算」。',
          'Usage stays on this device: token counts, model names and timestamps only. Providers that do not report usage are estimated from character counts and marked as estimated.'
        )}
      </SettingsNote>
    </>
  )
}
