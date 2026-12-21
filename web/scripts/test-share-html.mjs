import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// node --experimental-transform-types --test scripts/test-share-html.mjs
// 覆盖「分享为单 HTML」：只导出当前分支、思考/正文/代码/表格/引用与外部来源、
// 用户内容转义、菜单与标签文案、KaTeX 资源内嵌。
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
  load(url, context, next) {
    if (url.endsWith('.css')) {
      return { format: 'module', source: 'export default {}', shortCircuit: true }
    }
    return next(url, context)
  },
})

globalThis.window = globalThis
if (typeof globalThis.addEventListener !== 'function') {
  globalThis.addEventListener = () => {}
  globalThis.removeEventListener = () => {}
}
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
})
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
globalThis.__API_ORIGIN__ = 'https://mock.invalid'

const { buildShareHtml, shareHtmlFileName } = await import('../src/services/chat/shareHtml.ts')
const { KATEX_CSS } = await import('../src/services/share/katexAssets.ts')
const user = (id, content, files = []) => ({
  id,
  role: 'user',
  content,
  files,
  createdAt: 0,
})
const assistant = (id, parentId, fields) => ({
  id,
  role: 'assistant',
  parentId,
  createdAt: 0,
  model: null,
  prefix: true,
  status: 'done',
  blocks: [],
  ...fields,
})

const session = {
  id: 'share-test',
  title: '测试 / 对话:*?',
  createdAt: 0,
  updatedAt: 0,
  providerId: 'deepseek',
  modelId: 'deepseek-flash',
  rootMessageId: 'u1',
  messages: [
    {
      ...user('u1', '你好 <script>alert(1)</script>', [
        { id: 'f1', name: '资料.pdf', size: 2048, isImage: false, mimeType: 'application/pdf', serverId: null },
      ]),
      parentId: null,
      selectedChildId: 'a1',
    },
    assistant('a1', 'u1', {
      thinking: true,
      search: true,
      blocks: [
        { type: 'thinking', thinking: '**想一想**\n\n- 先分析 <b>标签</b>', elapsedSeconds: 5 },
        {
          type: 'text',
          text: '# 标题\n\n| 列A | 列B |\n| --- | --- |\n| 1 | 2 |\n\n```js\nconst a = 1 < 2\n```\n\n```mermaid\ngraph TD\nA-->B\n```\n\n这是正文，带引用。公式 $a^2+b^2=c^2$。',
          citations: [{ url: 'https://example.com/a', title: '示例来源' }],
        },
      ],
      externalSearch: {
        status: 'done',
        query: '测试',
        results: [
          {
            url: 'https://example.com/a',
            title: '示例来源',
            siteName: 'example.com',
            summary: '这是来源摘要',
          },
          {
            url: 'https://example.com/b',
            title: '第二个来源',
            siteName: 'example.org',
            snippet: '另一段摘要',
          },
        ],
      },
    }),
    assistant('a2', 'u1', {
      blocks: [{ type: 'text', text: '未选中的旧分支，不应导出' }],
    }),
  ],
}

test('分享 HTML 只导出当前分支并还原分享页内容', async () => {
  const html = await buildShareHtml(session, {
    locale: 'zh-CN',
    diagrams: false,
    loadFile: async () => undefined,
  })

  assert.match(html, /^<!doctype html>/)
  assert.match(html, /<html lang="zh-CN">/)
  assert.match(html, /<title>来自分享的对话 - DeepSeek<\/title>/)
  assert.match(html, /class="share-header">来自分享的对话<\/header>/)
  assert.match(html, /该对话来自分享，由 AI 生成，请仔细甄别。/)
  assert.match(html, /内容由 AI 生成，请仔细甄别<\/footer>/)

  // 用户消息与附件：HTML 转义，非图片附件显示文件名与大小
  assert.match(html, /你好 &lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.ok(!html.includes('<script>alert(1)</script>'))
  assert.match(html, /资料\.pdf/)
  assert.match(html, /2 KB/)

  // 思考与用时（elapsedSeconds）
  assert.match(html, /<details class="process" open>/)
  assert.match(html, /已思考（用时 5 秒）/)
  assert.match(html, /<strong>想一想<\/strong>/)
  assert.ok(!html.includes('<b>标签</b>'))
  assert.match(html, /&lt;b&gt;<\/span>标签<span class="ds-markdown-html">&lt;\/b&gt;<\/span>/)

  // 正文 Markdown：标题、表格、代码高亮、Mermaid 回退、引用角标
  assert.match(html, /<h1>标题<\/h1>/)
  assert.match(html, /<div class="markdown-table-wrapper"><table>/)
  assert.match(html, /class="copy-code" data-copy-code/)
  assert.match(html, /class="language-javascript"/)
  assert.match(html, /<span class="token keyword">const<\/span>/)
  assert.match(html, /<span class="code-lang">mermaid<\/span>/)
  assert.match(html, /class="ds-markdown-cite" href="https:\/\/example\.com\/a"/)
  assert.match(html, />1<\/a>/)
  // 公式由 KaTeX 渲染，同时内嵌 KaTeX 样式与 woff2 字体
  assert.match(html, /class="katex"/)
  assert.ok(html.includes('data:font/woff2;base64,'))

  // 滚动条改细：轨道透明、手机更窄
  assert.match(html, /::-webkit-scrollbar\{width:6px;height:6px\}/)
  assert.match(html, /::-webkit-scrollbar-track,::-webkit-scrollbar-corner\{background:transparent\}/)
  assert.match(html, /@media \(max-width:640px\)\{\s*::-webkit-scrollbar\{width:4px;height:4px\}/)

  // 底部来源（引用与外部搜索合并去重后共 2 个）与复制回答
  assert.match(html, /2 个网页/)
  assert.match(html, /href="https:\/\/example\.com\/b"/)
  assert.match(html, /第二个来源/)
  assert.match(html, /这是来源摘要/)
  assert.match(html, /data-copy-answer/)
  assert.match(html, /navigator\.clipboard/)

  // 仅当前分支；未选中分支不导出
  assert.ok(!html.includes('未选中的旧分支'))
  // 不包含安装包/上传说明等无关内容
  assert.ok(!html.includes('## 安装包'))
  assert.ok(!html.includes('SHA-256'))
})

test('英文语言包与文件名清洗', async () => {
  const html = await buildShareHtml(session, {
    locale: 'en-US',
    diagrams: false,
    loadFile: async () => undefined,
  })
  assert.match(html, /<html lang="en">/)
  assert.match(html, /Shared conversation/)
  assert.match(html, /Thought for 5 seconds/)
  assert.match(html, /2 web pages/)

  const name = shareHtmlFileName('测试 / 对话:*?')
  assert.match(name, /^DeepSeek-测试 对话-\d{4}-\d{2}-\d{2}\.html$/)
  assert.ok(!/[\\/:*?"<>|]/.test(name))
})

test('KaTeX 样式内嵌 woff2 data URL，且没有残留外部字体地址', () => {
  assert.ok(KATEX_CSS.includes('@font-face'))
  assert.ok(KATEX_CSS.includes('data:font/woff2;base64,'))
  assert.ok(!KATEX_CSS.includes('url(fonts/'))
})
