/** 一次请求的最终状态 */
export type UsageStatus = 'completed' | 'failed' | 'stopped'

/**
 * 一次模型请求的用量事实（只存数字与标识，不存 prompt / 回复正文 / 密钥）。
 * 字段对齐 BitFun / ZCode 的模型用量事实表，便于后续重算或迁移。
 */
export type UsageRecord = {
  id: string
  /** 请求开始时间（毫秒时间戳，本地时区按天分桶） */
  at: number
  durationMs: number
  /** 首字时间（毫秒）；没收到任何内容时缺省 */
  timeToFirstTokenMs?: number
  providerId: string
  providerName: string
  /** 实际发给接口的模型名（apiModelId） */
  modelId: string
  /** 展示名（发送时的快照） */
  modelName: string
  sessionId?: string
  /** 未命中缓存的输入 token */
  inputTokens: number
  outputTokens: number
  reasoningTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  /** input + cacheRead + cacheWrite + output */
  totalTokens: number
  /** 旧版估算费用字段：仅历史记录可能保留，不再写入，也不再展示 */
  costCny?: number
  costUsd?: number
  status: UsageStatus
  /** 供应商是否真的报告了 usage；失败请求没有 usage 时不填 0 冒充当真实用量 */
  usageKnown: boolean
  /** 服务商没有报告 usage，token 数由本机按字符数估算 */
  usageEstimated?: boolean
  errorType?: string
  errorMessage?: string
}
