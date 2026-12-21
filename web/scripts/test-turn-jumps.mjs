import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// node --experimental-transform-types --test scripts/test-turn-jumps.mjs
// 覆盖对话目录的轮次提取、标题清理与截断、附件占位、当前分支与滚动定位。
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

const {
  cleanTurnTitle,
  extractTurns,
  extractTurnsFromMessages,
  resolveActiveTurn,
  sameTurns,
  TURN_TITLE_MAX,
} = await import('../src/services/chat/turns.ts')

const file = (name, isImage = false) => ({
  id: name,
  serverId: null,
  name,
  size: 1024,
  isImage,
  mimeType: isImage ? 'image/png' : 'application/pdf',
})

const user = (id, content, files = [], extra = {}) => ({
  id,
  role: 'user',
  content,
  files,
  createdAt: 0,
  ...extra,
})

const assistant = (id, extra = {}) => ({
  id,
  role: 'assistant',
  createdAt: 0,
  model: null,
  status: 'done',
  blocks: [],
  ...extra,
})

test('标题清理：取首个非空行，去掉常见 Markdown 标记与多余空白', () => {
  assert.equal(cleanTurnTitle('  # 如何  优化\n\n正文'), '如何 优化')
  assert.equal(cleanTurnTitle('- 请用 **粗体** 和 `code` 以及 [链接](https://example.com)'), '请用 粗体 和 code 以及 链接')
  assert.equal(cleanTurnTitle('1. 第一步：先看日志'), '第一步：先看日志')
  assert.equal(cleanTurnTitle('> 引用的问题'), '引用的问题')
  assert.equal(cleanTurnTitle('```ts\nconst answer = 42\n```'), 'const answer = 42')
  assert.equal(cleanTurnTitle('   \n\n---\n  '), '')
})

test('标题超长按字符截断并加省略号', () => {
  const title = cleanTurnTitle('长'.repeat(60))
  assert.equal(title, `${'长'.repeat(TURN_TITLE_MAX)}…`)
  assert.equal(Array.from(title).length, TURN_TITLE_MAX + 1)
})

test('无文字消息：文件取附件名，纯图片用图片占位，空消息保留占位类型', () => {
  assert.deepEqual(extractTurnsFromMessages([user('u1', '', [file('方案.pdf')])])[0], {
    index: 0,
    userMessageId: 'u1',
    title: '方案.pdf',
    kind: 'file',
    attachmentCount: 1,
  })
  assert.deepEqual(
    extractTurnsFromMessages([user('u2', '   ', [file('a.png', true), file('b.png', true)])])[0],
    {
      index: 0,
      userMessageId: 'u2',
      title: '',
      kind: 'image',
      attachmentCount: 2,
    }
  )
  assert.deepEqual(extractTurnsFromMessages([user('u3', '')])[0], {
    index: 0,
    userMessageId: 'u3',
    title: '',
    kind: 'empty',
    attachmentCount: 0,
  })
})

test('有文字时优先文字标题，并统计全部附件', () => {
  const turn = extractTurnsFromMessages([
    user('u1', '解释一下这个报错', [file('log.txt'), file('shot.png', true)]),
  ])[0]
  assert.equal(turn.title, '解释一下这个报错')
  assert.equal(turn.kind, 'text')
  assert.equal(turn.attachmentCount, 2)
})

test('线性消息按用户提问生成轮次并跳过助手消息', () => {
  const turns = extractTurnsFromMessages([
    user('u1', '第一问'),
    assistant('a1'),
    user('u2', '第二问'),
    assistant('a2'),
    user('u3', '第三问'),
  ])
  assert.deepEqual(
    turns.map((turn) => [turn.index, turn.userMessageId, turn.title]),
    [
      [0, 'u1', '第一问'],
      [1, 'u2', '第二问'],
      [2, 'u3', '第三问'],
    ]
  )
})

test('分支会话只取当前选中路径上的轮次', () => {
  const session = {
    id: 's1',
    title: '分支',
    createdAt: 0,
    updatedAt: 0,
    rootMessageId: 'u1',
    messages: [
      user('u1', '第一问', [], { parentId: null, selectedChildId: 'a1' }),
      assistant('a1', { parentId: 'u1', selectedChildId: 'u2a' }),
      user('u2a', '选中的第二问', [], { parentId: 'a1', selectedChildId: 'a2a' }),
      assistant('a2a', { parentId: 'u2a' }),
      user('u2b', '另一分支的问题', [], { parentId: 'a1', selectedChildId: 'a2b' }),
      assistant('a2b', { parentId: 'u2b' }),
    ],
  }
  const turns = extractTurns(session)
  assert.deepEqual(
    turns.map((turn) => [turn.index, turn.userMessageId, turn.title]),
    [
      [0, 'u1', '第一问'],
      [1, 'u2a', '选中的第二问'],
    ]
  )
})

test('当前轮次由已挂载消息位置确定，未挂载时回退到上一轮', () => {
  const turns = extractTurnsFromMessages([
    user('u1', '一'),
    user('u2', '二'),
    user('u3', '三'),
  ])
  const atBottom = resolveActiveTurn(turns, new Map(), 120, true)
  assert.equal(atBottom, 2)

  const positioned = new Map([
    ['u1', -480],
    ['u2', -80],
    ['u3', 260],
  ])
  assert.equal(resolveActiveTurn(turns, positioned, 120, false), 1)

  // 前两轮未挂载，只挂载了第 3 轮且位于取景线下方：回退到上一轮（索引 1）。
  assert.equal(resolveActiveTurn(turns, new Map([['u3', 300]]), 120, false), 1)
  // 已挂载的轮次都在取景线内：取最靠后的一个。
  assert.equal(
    resolveActiveTurn(turns, new Map([['u2', 20], ['u3', 100]]), 120, false),
    2
  )
  assert.equal(resolveActiveTurn([], new Map(), 120, false), -1)
})

test('轮次相同内容复用，标题或附件变化时重新生成', () => {
  const before = extractTurnsFromMessages([user('u1', '问题')])
  const same = extractTurnsFromMessages([user('u1', '问题')])
  const changed = extractTurnsFromMessages([user('u1', '改过的问题')])
  assert.equal(sameTurns(before, same), true)
  assert.equal(sameTurns(before, changed), false)
})
