import type { ResolvedChatTarget } from '../api/chatConfig.js'
import type { MessageUsage } from '../api/types.js'
import { readLedger } from '../usageLedger.js'
import { recordUsageRecord, recordUsageRecords, readUsageRecords } from './usageStore.js'
import type { UsageRecord } from './types.js'

let sequence = 0
const newUsageId = () => `u-${Date.now().toString(36)}-${(++sequence).toString(36)}`

export type ChatUsageRecordInput = {
  target: ResolvedChatTarget
  sessionId?: string
  usage?: MessageUsage
  status: UsageRecord['status']
  startedAt: number
  /** 第一次收到内容（首个内容块 / 增量）的时间 */
  firstTokenAt?: number
  error?: { kind?: string; message?: string }
}

/** 记一次模型请求的用量事实（成功、失败、被停止都写） */
export const recordChatRequestUsage = async (input: ChatUsageRecordInput): Promise<void> => {
  const { target, usage, status, startedAt } = input
  try {
    const finishedAt = Date.now()
    const usageKnown = usage !== undefined
    const inputTokens = Math.max(0, usage?.input_tokens ?? 0)
    const cacheReadTokens = Math.max(0, usage?.cache_read_input_tokens ?? 0)
    const cacheWriteTokens = Math.max(0, usage?.cache_creation_input_tokens ?? 0)
    const outputTokens = Math.max(0, usage?.output_tokens ?? 0)
    const reasoningTokens = Math.max(0, usage?.reasoning_tokens ?? 0)
    const totalTokens = usageKnown
      ? inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens
      : 0

    const record: UsageRecord = {
      id: newUsageId(),
      at: startedAt,
      durationMs: Math.max(0, finishedAt - startedAt),
      providerId: target.providerId,
      providerName: target.providerName,
      modelId: target.apiModelId || target.modelName,
      modelName: target.modelName || target.apiModelId,
      inputTokens,
      outputTokens,
      reasoningTokens,
      cacheReadTokens,
      cacheWriteTokens,
      totalTokens,
      status,
      usageKnown,
      usageEstimated: usage?.estimated === true,
    }
    if (input.firstTokenAt !== undefined) {
      record.timeToFirstTokenMs = Math.max(0, input.firstTokenAt - startedAt)
    }
    if (input.sessionId) {
      record.sessionId = input.sessionId
    }
    if (input.error?.kind) {
      record.errorType = input.error.kind
    }
    if (input.error?.message) {
      record.errorMessage = input.error.message.slice(0, 300)
    }
    await recordUsageRecord(record)
  } catch {
    // 统计失败不影响聊天
  }
}

let migrated = false

/**
 * 把旧版 localStorage 账本（按天 + 模型聚合，仅 DeepSeek 官方）一次性迁移成用量记录。
 * 只在新库里没有任何记录时执行；迁移后旧账本不再写入。
 */
export const ensureLegacyUsageMigrated = async (): Promise<void> => {
  if (migrated) {
    return
  }
  migrated = true
  try {
    const existing = await readUsageRecords()
    if (existing.length > 0) {
      return
    }
    const ledger = readLedger()
    if (ledger.length === 0) {
      return
    }
    const migratedRecords: UsageRecord[] = []
    for (const day of ledger) {
      const [year, month, date] = day.day.split('-').map(Number)
      if (!year || !month || !date) {
        continue
      }
      const at = new Date(year, month - 1, date, 12).getTime()
      for (const [model, usage] of Object.entries(day.models)) {
        const requests = usage.peak.requests + usage.offPeak.requests
        if (requests <= 0) {
          continue
        }
        const inputTokens = usage.peak.input + usage.offPeak.input
        const cacheReadTokens = usage.peak.cacheHit + usage.offPeak.cacheHit
        const outputTokens = usage.peak.output + usage.offPeak.output
        migratedRecords.push({
          id: `legacy-${day.day}-${model}`,
          at,
          durationMs: 0,
          providerId: 'deepseek',
          providerName: 'DeepSeek',
          modelId: model,
          modelName: model,
          inputTokens,
          outputTokens,
          reasoningTokens: 0,
          cacheReadTokens,
          cacheWriteTokens: 0,
          totalTokens: inputTokens + cacheReadTokens + outputTokens,
          status: 'completed',
          usageKnown: true,
        })
      }
    }
    await recordUsageRecords(migratedRecords)
  } catch {
    // 旧账本迁移失败不影响使用
  }
}
