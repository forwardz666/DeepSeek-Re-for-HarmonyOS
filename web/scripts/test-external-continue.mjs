import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

// node --experimental-transform-types --test scripts/test-external-continue.mjs
// 覆盖第三方 API 断流/截断后的自动续写：首交流没有收尾（incomplete）或读流中途
// 连接重置（network）时，保留已输出正文并自动再发一轮「接着写」请求，拼成完整回答。
const source = new URL('../src/', import.meta.url)
const db = new URL('./services/chat/db.ts', source).href
const databaseMock = new URL(
  'data:text/javascript,' +
    encodeURIComponent(
      [
        'export const sessions = new Map()',
        'export const files = new Map()',
        'export const saveSession = async (session, attachments = []) => {',
        '  sessions.set(session.id, structuredClone(session))',
        '  for (const { id, blob } of attachments) files.set(id, blob)',
        '}',
        'export const loadSession = async (id) => structuredClone(sessions.get(id))',
        'export const loadFile = async (id) => files.get(id)',
        'export const reportStorageError = () => (error) => { throw error }',
      ].join('\n')
    )
).href

registerHooks({
  resolve(specifier, context, next) {
    if (
      context.parentURL?.startsWith(source.href) &&
      specifier.startsWith('.') &&
      specifier.endsWith('.js')
    ) {
      const target = new URL(specifier.slice(0, -3) + '.ts', context.parentURL)
      if (target.href === db) {
        return next(databaseMock, context)
      }
      if (existsSync(target)) {
        return next(target.href, context)
      }
    }
    return next(specifier, context)
  },
})

globalThis.window = globalThis
if (typeof globalThis.addEventListener !== 'function') {
  globalThis.addEventListener = () => {}
  globalThis.removeEventListener = () => {}
}
globalThis.document = { visibilityState: 'hidden' }
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
})
globalThis.cancelAnimationFrame = () => {}
globalThis.__API_ORIGIN__ = 'https://mock.invalid'

const { normalizeChatCatalog } = await import('../src/services/api/chatConfig.ts')
const { setDraftText } = await import('../src/services/chat/drafts.ts')
const { getReplyStats } = await import('../src/services/chat/replyStats.ts')
const { sendMessage, useChatStore } = await import('../src/services/chat/store.ts')
const { sessions } = await import(databaseMock)
const { useSettings } = await import('../src/services/settings.ts')

const catalog = normalizeChatCatalog({
  version: 2,
  providers: [
    {
      id: 'opencode',
      name: 'OpenCode Go',
      kind: 'external',
      endpoint: 'https://opencode.ai/inference/openai/v1/chat/completions',
      format: 'chat',
      apiKey: 'ext-key',
      toolProtocol: 'none',
    },
    {
      id: 'longcat',
      name: 'LongCat',
      kind: 'external',
      endpoint: 'https://api.longcat.chat/openai/v1/responses',
      format: 'responses',
      apiKey: 'lc-key',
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
      contextWindow: 1_000_000,
      maxOutputTokens: 384_000,
    },
    {
      id: 'longcat:longcat-2.6-flash-preview',
      providerId: 'longcat',
      apiModelId: 'LongCat-2.6-Flash-Preview',
      displayName: 'LongCat-2.6-Flash-Preview',
      enabled: true,
      capabilities: { thinking: true, vision: true },
    },
  ],
  deepseekModels: [{ id: 'deepseek-flash', enabled: true }],
  deepseekCustomModels: [],
})

const seed = (
  id = 'session',
  providerId = 'opencode',
  modelId = 'opencode:deepseek-v4.1-flash'
) => {
  const session = {
    id,
    title: 'existing',
    createdAt: 0,
    updatedAt: 0,
    messages: [],
    providerId,
    modelId,
  }
  useSettings.setState({
    apiKey: 'test-key',
    locale: 'zh-CN',
    thinking: true,
    search: false,
    chatCatalog: catalog,
  })
  useChatStore.setState({
    ready: true,
    sessions: [session],
    sessionCache: { [id]: session },
    activeId: id,
  })
  setDraftText(id, '继续测试的问题')
  return id
}

const encoder = new TextEncoder()
const sse = (events) =>
  events
    .map((event) => `data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`)
    .join('')
const chatChunk = (delta, finish = null, usage) => ({
  choices: [{ delta, finish_reason: finish }],
  ...(usage ? { usage } : {}),
})
const sseResponse = (body) =>
  new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })

const finish = async (id) => {
  for (let attempt = 0; useChatStore.getState().streaming[id] && attempt < 400; attempt++) {
    await delay(10)
  }
  assert.equal(useChatStore.getState().streaming[id], undefined)
  return sessions.get(id)
}

const replies = (session) =>
  session.messages.filter((message) => message.role === 'assistant')
const replyText = (reply) => reply.blocks.map((block) => (block.type === 'text' ? block.text : '')).join('')

const installFetch = (responders) => {
  const requests = []
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    requests.push({ url, body, headers: init.headers })
    const next = responders.shift()
    assert.ok(next, 'unexpected extra request')
    return next(body)
  }
  return requests
}

test('连接干净断开（无 finish_reason/[DONE]）时自动续写并拼接正文', async () => {
  const responses = [
    () =>
      sseResponse(
        sse([
          chatChunk({ reasoning_content: '先想一下' }),
          chatChunk({ content: '前半段' }, null, { prompt_tokens: 1000, completion_tokens: 300 }),
          // 没有 finish_reason 也没有 [DONE]，模拟网关中途关闭
        ])
      ),
    (body) => {
      assert.equal(body.thinking?.type, 'disabled')
      assert.equal('tools' in body, false)
      const messages = body.messages
      const last = messages.at(-1)
      const before = messages.at(-2)
      assert.equal(before.role, 'assistant')
      assert.equal(before.content, '前半段')
      assert.equal(last.role, 'user')
      assert.match(last.content, /继续写下去/)
      return sseResponse(
        sse([
          chatChunk({ content: '后半段' }),
          chatChunk({}, 'stop', { prompt_tokens: 1100, completion_tokens: 200 }),
          '[DONE]',
        ])
      )
    },
  ]
  const requests = installFetch(responses)
  const id = seed()
  assert.equal(sendMessage(id), true)
  const saved = await finish(id)
  assert.equal(requests.length, 2)
  assert.equal(requests[0].headers.Authorization, 'Bearer ext-key')
  assert.equal(requests[1].headers['x-opencode-session'], 'session')
  const reply = replies(saved).at(-1)
  assert.equal(reply.status, 'done')
  assert.equal(reply.error, undefined)
  assert.equal(reply.incomplete, undefined)
  assert.equal(reply.stopReason, 'end_turn')
  assert.equal(replyText(reply), '前半段后半段')
  // 任务统计：两段请求的用量累加（1000+300+1100+200），并记录耗时/首 token 时间
  const metrics = reply.metrics
  assert.ok(metrics)
  assert.equal(metrics.totalTokens, 2600)
  assert.equal(metrics.outputTokens, 500)
  assert.ok(metrics.firstTokenAt !== undefined)
  assert.ok(metrics.firstTokenAt >= metrics.startedAt)
  assert.ok(metrics.finishedAt >= metrics.firstTokenAt)
  const stats = getReplyStats(reply)
  assert.equal(stats.totalTokens, 2600)
  assert.equal(stats.ttftMs, metrics.firstTokenAt - metrics.startedAt)
  assert.equal(stats.durationMs, metrics.finishedAt - metrics.startedAt)
  assert.ok(stats.speed > 0)
  // 续写请求的上下文按模型真实上限计算（不是旧的 4096）
  assert.equal(requests[0].body.max_tokens, 384_000)
})

test('读流中途连接重置（network）时保留正文并自动续写', async () => {
  const resetStream = () => {
    let step = 0
    return new Response(
      new ReadableStream({
        pull(controller) {
          if (step === 0) {
            step += 1
            controller.enqueue(encoder.encode(sse([chatChunk({ reasoning_content: '想' })])))
          } else if (step === 1) {
            step += 1
            controller.enqueue(encoder.encode(sse([chatChunk({ content: '已输出的内容' })])))
          } else {
            controller.error(new Error('socket reset by peer'))
          }
        },
      }),
      { headers: { 'Content-Type': 'text/event-stream' } }
    )
  }
  const responses = [
    () => resetStream(),
    (body) => {
      const messages = body.messages
      assert.equal(messages.at(-2).role, 'assistant')
      assert.equal(messages.at(-2).content, '已输出的内容')
      assert.equal(messages.at(-1).role, 'user')
      return sseResponse(
        sse([chatChunk({ content: '，补完的内容' }), chatChunk({}, 'stop'), '[DONE]'])
      )
    },
  ]
  const requests = installFetch(responses)
  const id = seed()
  // 新会话 id 与上一用例复用：清空消息重新开始
  const fresh = useChatStore.getState().sessionCache[id]
  fresh.messages = []
  useChatStore.setState({ sessionCache: { [id]: fresh } })
  assert.equal(sendMessage(id), true)
  const saved = await finish(id)
  assert.equal(requests.length, 2)
  const reply = replies(saved).at(-1)
  assert.equal(reply.status, 'done')
  assert.equal(reply.error, undefined)
  assert.equal(replyText(reply), '已输出的内容，补完的内容')
  // 服务商没有报 usage 时，统计行用估算值并标注 estimated
  assert.ok(reply.metrics.totalTokens > 0)
  assert.equal(reply.metrics.estimated, true)
  assert.ok(reply.metrics.firstTokenAt !== undefined)
})

test('Responses 网关先流式增量、再发 output_item.done / completed：正文与思考都只出现一次', async () => {
  const completed = {
    id: 'resp_1',
    object: 'response',
    status: 'completed',
    output: [
      {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: '前半段后半段', annotations: [] }],
      },
    ],
    usage: {
      input_tokens: 120,
      output_tokens: 80,
      output_tokens_details: { reasoning_tokens: 20 },
      input_tokens_details: { cached_tokens: 0 },
    },
  }
  const events = [
    { type: 'response.created', response: { id: 'resp_1', status: 'in_progress' } },
    { type: 'response.reasoning_text.delta', delta: '先思考' },
    {
      type: 'response.output_item.done',
      item: {
        id: 'rs_1',
        type: 'reasoning',
        content: [{ type: 'reasoning_text', text: '先思考' }],
      },
    },
    { type: 'response.output_text.delta', delta: '前半段' },
    { type: 'response.output_text.delta', delta: '后半段' },
    {
      type: 'response.output_item.done',
      item: {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: '前半段后半段', annotations: [] }],
      },
    },
    { type: 'response.output_text.done' },
    { type: 'response.completed', response: completed },
  ]
  const requests = installFetch([
    () =>
      sseResponse(
        sse(events.map((event) => ({ sequence_number: 0, ...event })))
      ),
  ])
  const id = seed('longcat-dup', 'longcat', 'longcat:longcat-2.6-flash-preview')
  assert.equal(sendMessage(id), true)
  const saved = await finish(id)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].headers.Authorization, 'Bearer lc-key')
  assert.equal(requests[0].url, 'https://api.longcat.chat/openai/v1/responses')
  const reply = replies(saved).at(-1)
  assert.equal(reply.status, 'done')
  assert.equal(replyText(reply), '前半段后半段')
  const thinking = reply.blocks
    .filter((block) => block.type === 'thinking')
    .map((block) => block.thinking)
    .join('')
  assert.equal(thinking, '先思考')
  assert.equal(reply.metrics.totalTokens, 200)
  assert.equal(reply.metrics.outputTokens, 80)
})
