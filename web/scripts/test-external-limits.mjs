import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  normalizeChatCatalog,
  resolveChatTarget,
} from '../src/services/api/chatConfig.ts'
import { readOpenAIFrame } from '../src/services/api/openaiChat.ts'
import { canContinueExternalReply } from '../src/services/chat/reply.ts'

// node --experimental-transform-types --test scripts/test-external-limits.mjs
// 覆盖第三方 API 输出上限修复：目录里的 context/output 元数据保存与解析，
// 以及 Responses 收尾标记（用于识别思考中途断流，避免误当正常结束）。

const externalCatalog = (contextWindow, maxOutputTokens) =>
  normalizeChatCatalog({
    version: 2,
    providers: [
      {
        id: 'opencode',
        name: 'OpenCode Go',
        kind: 'external',
        endpoint: 'https://opencode.ai/inference/openai/v1/chat/completions',
        format: 'chat',
        apiKey: 'test-key',
        toolProtocol: 'none',
      },
    ],
    models: [
      {
        id: 'opencode:deepseek-v4.1-flash',
        providerId: 'opencode',
        apiModelId: 'deepseek-v4.1-flash',
        displayName: 'DeepSeek V4.1 Flash',
        enabled: true,
        capabilities: { thinking: true, vision: true },
        ...(contextWindow !== undefined ? { contextWindow } : {}),
        ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
      },
    ],
    deepseekModels: [{ id: 'deepseek-flash', enabled: true }],
    deepseekCustomModels: [],
  })

test('外部模型从目录带出的 contextWindow / maxOutputTokens 能保存并解析到目标', () => {
  const catalog = externalCatalog(1_000_000, 384_000)
  const saved = catalog.models[0]
  assert.equal(saved.contextWindow, 1_000_000)
  assert.equal(saved.maxOutputTokens, 384_000)
  const target = resolveChatTarget(catalog, {
    providerId: 'opencode',
    modelId: 'opencode:deepseek-v4.1-flash',
  })
  assert.equal(target?.contextWindow, 1_000_000)
  assert.equal(target?.maxOutputTokens, 384_000)
})

test('旧数据没有上限字段仍可解析（运行时退回默认输出预算）', () => {
  const catalog = externalCatalog(undefined, undefined)
  assert.equal(catalog.models[0].contextWindow, undefined)
  assert.equal(catalog.models[0].maxOutputTokens, undefined)
  const target = resolveChatTarget(catalog, {
    providerId: 'opencode',
    modelId: 'opencode:deepseek-v4.1-flash',
  })
  assert.equal(target?.contextWindow, undefined)
  assert.equal(target?.maxOutputTokens, undefined)
  assert.equal(target?.ready, true)
})

test('非法上限值被丢弃，不会写入 catalog', () => {
  const catalog = normalizeChatCatalog({
    version: 2,
    providers: [
      {
        id: 'opencode',
        name: 'OpenCode Go',
        kind: 'external',
        endpoint: 'https://opencode.ai/inference/openai/v1/chat/completions',
        format: 'chat',
        apiKey: 'test-key',
        toolProtocol: 'none',
      },
    ],
    models: [
      {
        id: 'bad',
        providerId: 'opencode',
        apiModelId: 'bad',
        displayName: 'Bad',
        enabled: true,
        capabilities: { thinking: false, vision: false },
        contextWindow: -1,
        maxOutputTokens: Number.NaN,
      },
    ],
    deepseekModels: [],
    deepseekCustomModels: [],
  })
  assert.equal(catalog.models[0].contextWindow, undefined)
  assert.equal(catalog.models[0].maxOutputTokens, undefined)
})

test('Responses 正文项完成 / output_text.done 会标记 itemDone，思考项完成不会', () => {
  const messageDone = readOpenAIFrame('responses', {
    type: 'response.output_item.done',
    item: {
      type: 'message',
      content: [{ type: 'output_text', text: '最终回答' }],
    },
  })
  assert.equal(messageDone.text, '最终回答')
  assert.equal(messageDone.itemDone, true)
  assert.equal(messageDone.snapshot, true)

  const textDone = readOpenAIFrame('responses', { type: 'response.output_text.done' })
  assert.equal(textDone.itemDone, true)

  const reasoningDone = readOpenAIFrame('responses', {
    type: 'response.output_item.done',
    item: { type: 'reasoning', content: [{ type: 'reasoning_text', text: '思考' }] },
  })
  assert.equal(reasoningDone.thinking, '思考')
  assert.notEqual(reasoningDone.itemDone, true)
  assert.equal(reasoningDone.thinkingSnapshot, true)

  const chatFinalMessage = readOpenAIFrame('chat', {
    choices: [{ message: { role: 'assistant', content: '完整正文' }, finish_reason: 'stop' }],
  })
  assert.equal(chatFinalMessage.text, '完整正文')
  assert.equal(chatFinalMessage.snapshot, true)
})

test('Chat 帧的 finish_reason=length 映射为 max_tokens，思考与正文解析正常', () => {
  const chunk = readOpenAIFrame('chat', {
    choices: [
      {
        delta: { reasoning_content: '想一想', content: '' },
        finish_reason: 'length',
      },
    ],
  })
  assert.equal(chunk.thinking, '想一想')
  assert.equal(chunk.stop, 'max_tokens')
})

const assistantReply = (fields) => ({
  id: 'm1',
  role: 'assistant',
  createdAt: 0,
  model: null,
  prefix: false,
  status: 'done',
  blocks: [{ type: 'text', text: '已经输出的正文', citations: [] }],
  ...fields,
})

test('第三方回答正常结束时不出「继续生成」，断流/报错/达到上限时可以续写', () => {
  assert.equal(canContinueExternalReply(assistantReply({ stopReason: 'end_turn' })), false)
  assert.equal(canContinueExternalReply(assistantReply({ status: 'streaming' })), false)
  assert.equal(
    canContinueExternalReply(assistantReply({ stopReason: 'end_turn', incomplete: true })),
    true
  )
  assert.equal(canContinueExternalReply(assistantReply({ stopReason: 'max_tokens' })), true)
  assert.equal(
    canContinueExternalReply(assistantReply({ status: 'error', error: { kind: 'interrupted', message: '' } })),
    true
  )
  // 没有可见正文时（只有思考）不能续写，避免空续写
  assert.equal(
    canContinueExternalReply(
      assistantReply({
        status: 'error',
        blocks: [{ type: 'thinking', thinking: '思考', signature: '' }],
      })
    ),
    false
  )
})
