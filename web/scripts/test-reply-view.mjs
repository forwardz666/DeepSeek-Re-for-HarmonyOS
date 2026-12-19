import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildReplyView, getAreaTitle } from '../src/services/chat/view.ts'

// ./node_modules/.bin/esbuild scripts/test-reply-view.mjs --bundle --platform=node --format=cjs --outfile=/tmp/t.cjs && node --test /tmp/t.cjs
// 覆盖流式正文在回答区/步骤区之间的稳定性：流式期间正文始终留在 answer，不落进 steps 的 text 步骤，
// 不重复出现；回答结束后的最终视图与非流式路径逐字段一致。

const message = (blocks) => ({
  id: 'msg-1',
  role: 'assistant',
  createdAt: 0,
  model: null,
  prefix: false,
  status: 'done',
  blocks,
})

const thinking = (text, elapsedSeconds = 2) => ({ type: 'thinking', thinking: text, elapsedSeconds })
const text = (value, citations) => (citations ? { type: 'text', text: value, citations } : { type: 'text', text: value })
const toolUse = (id) => ({
  type: 'server_tool_use',
  id,
  name: 'deepseek_web_search',
  input: { action: 'search', queries: ['q'] },
  caller: { type: 'direct' },
  kind: 'search',
})
const searchResult = (id, url = 'https://example.com/a') => ({
  type: 'web_search_tool_result',
  tool_use_id: id,
  kind: 'search',
  content: [
    {
      type: 'web_search_result',
      title: 'Title',
      url,
      snippet: 'snippet',
      site_icon: null,
      site_name: null,
      encrypted_content: '',
      page_age: null,
    },
  ],
})

const stepTypes = (view) => view.steps.map((step) => step.type)
const textSteps = (view) => view.steps.filter((step) => step.type === 'text').map((step) => step.markdown)

test('纯正文流式：正文始终出现在 answer，结束前后一致', () => {
  const blocks = [text('你好'), text('，世界')]
  const streaming = buildReplyView(message(blocks), true)
  assert.deepEqual(streaming.steps, [])
  assert.deepEqual(streaming.answer, { markdown: '你好，世界', text: '你好，世界' })
  const final = buildReplyView(message(blocks), false)
  assert.deepEqual(final, streaming)
})

test('[text, thinking, text]：流式期间说明文字不落进 steps，最终布局保持不变', () => {
  const blocks = [text('A'), thinking('t1'), text('B')]

  const streaming = buildReplyView(message(blocks), true)
  assert.deepEqual(stepTypes(streaming), ['thinking'])
  assert.deepEqual(textSteps(streaming), [])
  // 流式期间 answer = 已被 flush 的说明文字 + 尚未 flush 的正文，不重复
  assert.deepEqual(streaming.answer, { markdown: 'AB', text: 'AB' })

  const final = buildReplyView(message(blocks), false)
  assert.deepEqual(stepTypes(final), ['text', 'thinking'])
  assert.equal(final.steps[0].markdown, 'A')
  assert.equal(final.steps[0].key, 'text-0')
  assert.deepEqual(final.steps[1].blocks.map((block) => block.thinking), ['t1'])
  assert.deepEqual(final.answer, { markdown: 'B', text: 'B' })
})

const toolFlow = [
  thinking('t1'),
  text('A'),
  toolUse('s1'),
  searchResult('s1'),
  thinking('t2'),
  text('B'),
]

test('[thinking, text, tool, result, thinking, text]：流式步骤不含 text，最终视图与非流式一致', () => {
  const streaming = buildReplyView(message(toolFlow), true)
  assert.deepEqual(stepTypes(streaming), ['thinking', 'search', 'thinking'])
  assert.deepEqual(textSteps(streaming), [])
  // 思考与搜索步骤的相对顺序不变，正文已全部在回答区
  assert.deepEqual(
    streaming.steps[0].blocks.map((block) => block.thinking),
    ['t1']
  )
  assert.deepEqual(streaming.steps[1].queries, ['q'])
  assert.equal(streaming.steps[1].status, 'done')
  assert.deepEqual(
    streaming.steps[2].blocks.map((block) => block.thinking),
    ['t2']
  )
  assert.deepEqual(streaming.answer, { markdown: 'AB', text: 'AB' })

  const final = buildReplyView(message(toolFlow), false)
  assert.deepEqual(stepTypes(final), ['thinking', 'text', 'search', 'thinking'])
  assert.equal(final.steps[1].markdown, 'A')
  assert.equal(final.steps[1].key, 'text-1')
  assert.deepEqual(final.answer, { markdown: 'B', text: 'B' })
  assert.deepEqual(final.sources.map((source) => source.url), ['https://example.com/a'])
  assert.deepEqual(final.searchResults.map((source) => source.url), ['https://example.com/a'])
})

test('流式按前缀增量到达时，已显示的正文不会在回答区与步骤区之间跳动', () => {
  const now = 0
  let previousText = ''
  for (let count = 1; count <= toolFlow.length; count += 1) {
    const view = buildReplyView(message(toolFlow.slice(0, count)), true)
    // 流式期间永远不产生 text 步骤：已在回答区显示过的说明文字不会再跳进步骤区
    assert.deepEqual(textSteps(view), [], `prefix ${count}`)

    const current = view.answer?.text ?? ''
    assert.ok(current.startsWith(previousText), `prefix ${count}: ${current} 应延续 ${previousText}`)
    previousText = current
    if (count >= 2) {
      assert.ok(current.includes('A'), `prefix ${count}: 已显示的说明文字必须留在回答区`)
    }
    if (count === toolFlow.length) {
      assert.equal(current, 'AB')
    }

    // getAreaTitle：正文出现后 hasResponse 不再回退为 false，标题不会退回「思考中」
    const hasResponse = !!view.answer?.text
    assert.equal(hasResponse, count >= 2, `prefix ${count}`)
    const answeredTitle = getAreaTitle(view, true, now, hasResponse)
    assert.equal(getAreaTitle(view, true, now), answeredTitle, `prefix ${count}`)
    if (count >= 2) {
      assert.notEqual(answeredTitle, getAreaTitle(view, true, now, false), `prefix ${count}`)
    }
  }
})

test('引用与来源编号在流式与最终视图之间保持一致', () => {
  const citation = {
    type: 'web_search_result_location',
    url: 'https://example.com/b',
    title: 'Cited',
    cited_text: 'pre',
    encrypted_index: '',
  }
  const blocks = [
    text('pre ', [citation]),
    thinking('t1'),
    toolUse('s1'),
    searchResult('s1'),
    text('post'),
  ]
  // 来源先按搜索结果的出现顺序编号（https://example.com/a 为 1），再登记正文里的引用
  const expectedSources = [
    ['https://example.com/a', 1],
    ['https://example.com/b', 2],
  ]
  const streaming = buildReplyView(message(blocks), true)
  assert.deepEqual(textSteps(streaming), [])
  assert.deepEqual(streaming.answer, {
    markdown: 'pre[citation:2] post',
    text: 'pre post',
  })
  assert.deepEqual(
    streaming.sources.map((source) => [source.url, source.index]),
    expectedSources
  )

  const final = buildReplyView(message(blocks), false)
  assert.deepEqual(stepTypes(final), ['text', 'thinking', 'search'])
  assert.equal(final.steps[0].markdown, 'pre[citation:2] ')
  assert.deepEqual(final.answer, { markdown: 'post', text: 'post' })
  // 流式期间提前登记说明文字里的引用不能改变最终编号
  assert.deepEqual(
    final.sources.map((source) => [source.url, source.index]),
    expectedSources
  )
})
