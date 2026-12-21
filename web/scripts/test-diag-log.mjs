import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// node --experimental-transform-types --test scripts/test-diag-log.mjs
// 覆盖开发者诊断：所有请求的诊断记录、错误事件、脱敏、完整文本日志与文件名。
const source = new URL('../src/', import.meta.url)
registerHooks({
  resolve(specifier, context, next) {
    if (
      context.parentURL?.startsWith(source.href) &&
      specifier.startsWith('.') &&
      specifier.endsWith('.js')
    ) {
      const target = new URL(specifier.slice(0, -3) + '.ts', context.parentURL)
      if (existsSync(target)) {
        return next(target.href, context)
      }
    }
    return next(specifier, context)
  },
})

globalThis.window = globalThis
const storage = new Map()
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
}

const {
  buildDiagnosticLog,
  diagnosticLogFileName,
  collectDiagEnvironment,
} = await import('../src/services/diagLog.ts')
const {
  diagBegin,
  diagEvent,
  diagStore,
  redactSensitive,
  toDiagErrorInfo,
  diagRenderSnapshot,
} = await import('../src/services/diagStore.ts')

test('脱敏覆盖 Authorization / Bearer / JSON 密钥与 sk- 开头密钥', () => {
  const raw = [
    'Authorization: Bearer topsecret.token',
    '"api_key": "abc123"',
    'access_token=xyz',
    'sk-1234567890abcdef',
    'https://api.example.com/v1/chat?token=querysecret#frag',
  ].join('\n')
  const safe = redactSensitive(raw)
  assert.equal(safe.includes('topsecret.token'), false)
  assert.equal(safe.includes('abc123'), false)
  assert.equal(safe.includes('xyz'), false)
  assert.equal(safe.includes('1234567890abcdef'), false)
  assert.equal(safe.includes('querysecret'), false)
  assert.match(safe, /Authorization: \*\*\*/)
})

test('请求诊断记录完整字段、轮次帧与错误，并自动进入事件流', async () => {
  diagStore.clear()
  const ok = diagBegin({
    endpoint: 'https://api.example.com/v1/chat/completions?api_key=hidden#x',
    format: 'chat',
    toolProtocol: 'openai-chat',
    model: 'test-model',
    stream: true,
    hasTools: true,
    providerKind: 'external',
    providerName: 'TestProvider',
    providerId: 'test-provider',
    sessionId: 'session-1',
    requestDetail: 'messages=5 max_tokens=4096 thinking=enabled search=true',
  })
  assert.equal(ok.entry.endpoint, 'https://api.example.com/v1/chat/completions')
  ok.response({ status: 200, contentType: 'text/event-stream; charset=utf-8' })
  ok.push({
    round: 1,
    kind: 'chat',
    first: '{"choices":[{"delta":{"content":"你好"}}],"api_key":"first-secret"}',
    last: '{"choices":[{"finish_reason":"stop"}]}',
    frames: 12,
    tools: 2,
    textChars: 10,
    thinkingChars: 4,
    complete: true,
    nonSse: '',
  })
  ok.finish({
    text: 10,
    thinking: 4,
    stopReason: 'end_turn',
    usage: { inputTokens: 5, outputTokens: 10, totalTokens: 15 },
  })
  const failed = diagBegin({
    endpoint: 'https://api.example.com/v1/messages',
    format: 'messages',
    toolProtocol: 'none',
    model: 'test-model',
    stream: true,
    hasTools: false,
    providerKind: 'external',
    providerName: 'TestProvider',
    sessionId: 'session-1',
  })
  failed.response({ status: 429, contentType: 'application/json' })
  failed.finish({
    text: 0,
    thinking: 0,
    ...(() => {
      const error = Object.assign(new Error('rate limited Bearer leaksecret'), {
        kind: 'http',
        status: 429,
        code: 'rate_limit',
      })
      return { error: error.message, errorDetail: toDiagErrorInfo(error) }
    })(),
  })
  diagEvent('warn', 'test', 'Authorization: Bearer another-secret', 'stack api_key=stacksecret')
  await new Promise((resolve) => setTimeout(resolve, 220))

  const snapshot = diagStore.getSnapshot()
  assert.equal(snapshot.entries.length, 2)
  assert.equal(snapshot.events.length >= 2, true)
  const [second, first] = snapshot.entries
  assert.equal(first.id.startsWith(`${Date.now().toString(36).slice(0, 2)}`), true)
  assert.equal(first.responseStatus, 200)
  assert.match(first.responseType, /text\/event-stream/)
  assert.equal(first.stopReason, 'end_turn')
  assert.deepEqual(first.usage, { inputTokens: 5, outputTokens: 10, totalTokens: 15 })
  assert.equal(first.rounds.length, 1)
  assert.equal(first.rounds[0].first.includes('first-secret'), false)
  assert.equal(second.errorDetail.status, 429)
  assert.equal(second.errorDetail.kind, 'http')
  assert.equal(second.errorDetail.message.includes('leaksecret'), false)
  assert.equal(JSON.stringify(snapshot).includes('stacksecret'), false)
  assert.equal(JSON.stringify(snapshot).includes('another-secret'), false)
  diagStore.clear()
})

test('完整日志包含环境、事件、请求详情、堆栈与 JSON 快照', () => {
  const at = new Date(2026, 0, 2, 3, 4, 5)
  const entries = [
    {
      id: 'rec-1',
      at: at.getTime(),
      sessionId: 's1',
      providerKind: 'external',
      providerName: 'ProviderA',
      providerId: 'p1',
      endpoint: 'https://api.example.com/v1/chat/completions',
      format: 'chat',
      toolProtocol: 'openai-chat',
      model: 'model-a',
      requestFlags: 'stream=true tools=true',
      requestDetail: 'messages=2 max_tokens=1024 thinking=enabled search=true',
      rounds: [
        {
          round: 1,
          kind: 'chat',
          first: 'data: {"api_key":"secret-value","text":"hi"}',
          last: 'data: [DONE]',
          frames: 3,
          tools: 1,
          textChars: 2,
          thinkingChars: 1,
          complete: true,
          nonSse: '',
        },
      ],
      resultText: 2,
      resultThinking: 1,
      error: '',
      stopReason: 'end_turn',
      responseStatus: 200,
      responseType: 'text/event-stream',
      durationMs: 120,
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15, estimated: false },
    },
  ]
  const events = [
    {
      at: at.getTime(),
      level: 'error',
      source: 'chat',
      message: 'TypeError: boom Authorization: Bearer hidden-token',
      detail: 'Error: boom\n at test (app.js:1)',
    },
  ]
  const content = buildDiagnosticLog({
    entries,
    events,
    render: { commits: 4, costMs: 12, lastLength: 20 },
    environment: { appVersion: '1.0.83', runtime: 'HarmonyOS ArkWeb', viewport: '390x844' },
    generatedAt: at,
  })
  assert.match(content, /DeepSeek Re 开发者诊断日志/)
  assert.match(content, /appVersion: 1\.0\.83/)
  assert.match(content, /渲染提交 4 次 · 累计 12ms · 最后内容 20 字/)
  assert.match(content, /\[错误与警告事件\] \(1\)/)
  assert.match(content, /TypeError: boom/)
  assert.match(content, /\[请求诊断\] \(1\)/)
  assert.match(content, /ProviderA/)
  assert.match(content, /HTTP 200/)
  assert.match(content, /end_turn/)
  assert.match(content, /input=10 output=5 total=15/)
  assert.match(content, /桥投递|轮次 \(1\)/)
  assert.match(content, /\[完整 JSON 快照\]/)
  assert.equal(content.includes('secret-value'), false)
  assert.equal(content.includes('hidden-token'), false)
  const jsonStart = content.indexOf('{\n  "generatedAt"')
  assert.notEqual(jsonStart, -1)
  const parsed = JSON.parse(content.slice(jsonStart))
  assert.equal(parsed.entries.length, 1)
  assert.equal(parsed.render.commits, 4)
})

test('日志文件名使用本地时间且为安全的 .txt', () => {
  const name = diagnosticLogFileName(new Date(2026, 10, 21, 9, 8, 7))
  assert.equal(name, 'deepseek-re-diagnostics-20261121-090807.txt')
})

test('环境信息不包含 API Key', () => {
  const env = collectDiagEnvironment()
  assert.equal(env.appVersion.length > 0, true)
  assert.equal(JSON.stringify(env).includes('apiKey'), false)
  assert.equal(JSON.stringify(env).includes('api_key'), false)
})
