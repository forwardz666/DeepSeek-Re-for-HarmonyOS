import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  formatCompactTokens,
  formatElapsed,
  formatSpeed,
  formatTtft,
  getReplyStats,
} from '../src/services/chat/replyStats.ts'

// node --experimental-transform-types --test scripts/test-reply-stats.mjs
// 覆盖任务尾行统计的计算与格式化（tokens / TTFT / t/s / 总耗时）。

const message = (fields) => ({
  id: 'm1',
  role: 'assistant',
  createdAt: 0,
  model: null,
  prefix: false,
  status: 'done',
  blocks: [{ type: 'text', text: '回答', citations: [] }],
  ...fields,
})

test('task metrics 计算 tokens、TTFT、速度与总耗时', () => {
  const stats = getReplyStats(
    message({
      metrics: {
        startedAt: 1_000,
        firstTokenAt: 1_000 + 4_180,
        finishedAt: 1_000 + 1_117_000,
        totalTokens: 19_160_000,
        outputTokens: 94_000,
      },
    })
  )
  assert.equal(stats.totalTokens, 19_160_000)
  assert.equal(stats.ttftMs, 4_180)
  assert.equal(stats.durationMs, 1_117_000)
  assert.ok(Math.abs(stats.speed - 94_000 / 1_112.82) < 0.01)
  assert.equal(formatCompactTokens(stats.totalTokens), '19.16M')
  assert.equal(formatTtft(stats.ttftMs, 'zh-CN'), '4.18秒')
  assert.equal(formatTtft(stats.ttftMs, 'en-US'), '4.18s')
  assert.equal(formatSpeed(stats.speed), '84.5')
  assert.equal(formatElapsed(stats.durationMs, 'zh-CN'), '18分钟 37秒')
  assert.equal(formatElapsed(stats.durationMs, 'en-US'), '18m 37s')
})

test('旧消息没有 metrics 时退回 usage 里的 tokens，不编造耗时', () => {
  const stats = getReplyStats(
    message({
      usage: {
        input_tokens: 100,
        cache_creation_input_tokens: 50,
        cache_read_input_tokens: 200,
        output_tokens: 30,
        estimated: true,
      },
    })
  )
  assert.equal(stats.totalTokens, 380)
  assert.equal(stats.estimated, true)
  assert.equal(stats.ttftMs, undefined)
  assert.equal(stats.durationMs, undefined)
  assert.equal(stats.speed, undefined)
})

test('既没有 metrics 也没有 usage 时不显示统计行', () => {
  assert.equal(getReplyStats(message({})), null)
})

test('数字与时长格式', () => {
  assert.equal(formatCompactTokens(950), '950')
  assert.equal(formatCompactTokens(2_600), '2.6K')
  assert.equal(formatCompactTokens(1_000_000), '1M')
  assert.equal(formatElapsed(42_000, 'zh-CN'), '42秒')
  assert.equal(formatElapsed(42_000, 'en-US'), '42s')
  assert.equal(formatElapsed(3_600_000 + 120_000, 'zh-CN'), '1小时 2分钟')
  assert.equal(formatSpeed(84.44), '84.4')
  assert.equal(formatTtft(0, 'zh-CN'), '0.00秒')
})

test('没有输出 token 或时长为 0 时不计算速度', () => {
  const stats = getReplyStats(
    message({
      metrics: {
        startedAt: 100,
        firstTokenAt: 150,
        finishedAt: 150,
        totalTokens: 500,
        outputTokens: 0,
      },
    })
  )
  assert.equal(stats.speed, undefined)
  assert.equal(stats.ttftMs, 50)
  assert.equal(stats.durationMs, 50)
})
