import Prism from 'prismjs'
import { formatDate } from '../../utils/format.js'
import { getHighlightLang, isHighlightLoaded, loadHighlight } from '../markdown/highlight.js'
import { ensureKatex, type Katex } from '../markdown/katex.js'
import { renderMermaid } from '../markdown/mermaid.js'
import { toMdAst } from '../markdown/parse.js'
import { getVisibleMessages } from './branches.js'
import { describeReply } from './describe.js'
import {
  buildReplyView,
  getTotalThinkingSeconds,
  type ReplyView,
  type Source,
  type Step,
} from './view.js'
import type {
  AssistantMessage,
  Session,
  ThinkingPart,
  UserMessage,
} from './types.js'

/**
 * 把一条对话导出成「类似 DeepSeek 分享页」的单文件 HTML：
 * - 全部 CSS、少量交互 JS、图片与 KaTeX 字体都内嵌，离线双击即可打开；
 * - 只导出当前选中的分支（与分享链接一致），不含 API Key、用量统计和诊断信息；
 * - 思考过程、搜索/打开网页步骤、正文、引用来源与复制按钮按分享页样式还原。
 */

export type ShareHtmlOptions = {
  locale?: string
  /** 读取图片附件原件的回调；默认从本地 IndexedDB 读取 */
  loadFile?: (id: string) => Promise<Blob | undefined>
  /** 关闭 Mermaid 渲染（测试或降级用），图表会退回代码块 */
  diagrams?: boolean
  /** 测试可注入固定时间，避免思考用时变化 */
  now?: number
}

type ShareLabels = {
  sharedTitle: string
  notice: string
  disclaimer: string
  thought: string
  thoughtDuration: (seconds: number) => string
  thoughtProcess: string
  searchCount: (count: number) => string
  openCount: (count: number) => string
  readLinkCount: (count: number) => string
  findCount: (count: number) => string
  sourceCount: (count: number) => string
  copy: string
  copied: string
  copyAnswer: string
  pageTitle: string
}

const makeLabels = (locale: string): ShareLabels => {
  const zh = locale.toLowerCase().startsWith('zh')
  return zh
    ? {
        sharedTitle: '来自分享的对话',
        notice: '该对话来自分享，由 AI 生成，请仔细甄别。',
        disclaimer: '内容由 AI 生成，请仔细甄别',
        thought: '已思考',
        thoughtDuration: (seconds) => `已思考（用时 ${seconds} 秒）`,
        thoughtProcess: '思考与搜索过程',
        searchCount: (count) => `搜索到 ${count} 个网页`,
        openCount: (count) => `打开 ${count} 个网页`,
        readLinkCount: (count) => `阅读 ${count} 个链接`,
        findCount: (count) => `在页面中查找 ${count} 个关键词`,
        sourceCount: (count) => `${count} 个网页`,
        copy: '复制',
        copied: '已复制',
        copyAnswer: '复制回答',
        pageTitle: '来自分享的对话 - DeepSeek',
      }
    : {
        sharedTitle: 'Shared conversation',
        notice: 'This conversation was shared and is AI-generated. Please verify important information.',
        disclaimer: 'Content is AI-generated. Please verify important information.',
        thought: 'Thought',
        thoughtDuration: (seconds) =>
          `Thought for ${seconds} second${seconds === 1 ? '' : 's'}`,
        thoughtProcess: 'Thinking and search',
        searchCount: (count) => `Searched ${count} web page${count === 1 ? '' : 's'}`,
        openCount: (count) => `Opened ${count} web page${count === 1 ? '' : 's'}`,
        readLinkCount: (count) => `Read ${count} link${count === 1 ? '' : 's'}`,
        findCount: (count) => `Searched ${count} keyword${count === 1 ? '' : 's'} in page`,
        sourceCount: (count) => `${count} web page${count === 1 ? '' : 's'}`,
        copy: 'Copy',
        copied: 'Copied',
        copyAnswer: 'Copy answer',
        pageTitle: 'Shared conversation - DeepSeek',
      }
}

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

const sanitizeUrl = (raw: string): string | undefined => {
  let url = raw.trim()
  if (!url) {
    return undefined
  }
  if (!/^[a-zA-Z]+:\/\//.test(url) && !url.startsWith('mailto:')) {
    url = `https://${url}`
  }
  try {
    const parsed = new URL(url)
    return ['http:', 'https:', 'mailto:'].includes(parsed.protocol) ? parsed.toString() : undefined
  } catch {
    return undefined
  }
}

const safeSiteName = (source: Source): string => {
  if (source.siteName && source.siteName.trim()) {
    return source.siteName.trim()
  }
  try {
    return new URL(source.url).hostname.replace(/^www\./, '')
  } catch {
    return source.url
  }
}

const SITE_COLORS = ['#4d6bfe', '#7c5cff', '#e0603c', '#17a673', '#d99a1a', '#3b82c4', '#d0548b']
const siteColor = (name: string): string => {
  let hash = 0
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  }
  return SITE_COLORS[hash % SITE_COLORS.length]
}

const siteLetter = (name: string): string => {
  const trimmed = name.trim()
  return trimmed ? Array.from(trimmed)[0].toUpperCase() : '·'
}

const renderSiteStack = (sources: Source[], max = 4): string => {
  if (sources.length === 0) {
    return ''
  }
  const dots = sources
    .slice(0, max)
    .map((source) => {
      const name = safeSiteName(source)
      return `<span class="site-dot" style="background:${siteColor(name)}" aria-hidden="true">${escapeHtml(siteLetter(name))}</span>`
    })
    .join('')
  return `<span class="site-stack">${dots}</span>`
}

const renderSourcePanel = (sources: Source[]): string => {
  if (sources.length === 0) {
    return ''
  }
  return sources
    .map((source) => {
      const name = safeSiteName(source)
      const href = sanitizeUrl(source.url)
      const title = source.title || source.url
      const snippet = source.snippet ? `<span class="source-snippet">${escapeHtml(source.snippet)}</span>` : ''
      const body = `<span class="source-avatar" style="background:${siteColor(name)}" aria-hidden="true">${escapeHtml(siteLetter(name))}</span><span class="source-body"><span class="source-site">${escapeHtml(name)}</span><span class="source-title">${escapeHtml(title)}</span>${snippet}</span>`
      return href
        ? `<a class="source-item" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${body}</a>`
        : `<span class="source-item">${body}</span>`
    })
    .join('')
}

const formatBytes = (bytes: number): string => {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`
  }
  return `${bytes} B`
}

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

type RenderContext = {
  locale: string
  labels: ShareLabels
  katex?: Katex | null
  diagrams: Map<string, { dark?: string; light?: string }>
  diagramsEnabled: boolean
  usedKatex: boolean
}

const getKatex = async (ctx: RenderContext): Promise<Katex | null> => {
  if (ctx.katex !== undefined) {
    return ctx.katex
  }
  try {
    ctx.katex = await Promise.resolve(ensureKatex())
  } catch {
    ctx.katex = null
  }
  return ctx.katex
}

type AstNode = {
  type?: string
  [key: string]: unknown
}

const walkAst = (node: unknown, visit: (node: AstNode) => void): void => {
  if (!node || typeof node !== 'object') {
    return
  }
  const item = node as AstNode
  visit(item)
  if (Array.isArray(item.children)) {
    for (const child of item.children) {
      walkAst(child, visit)
    }
  }
}

const prepareMarkdown = async (root: unknown, ctx: RenderContext): Promise<void> => {
  let hasMath = false
  const langs = new Set<string>()
  const mermaidCodes: string[] = []
  walkAst(root, (node) => {
    if (node.type === 'inlineMath' || node.type === 'math') {
      hasMath = true
    }
    if (node.type === 'code' && typeof node.value === 'string') {
      const lang = typeof node.lang === 'string' ? node.lang : ''
      if (lang.toLowerCase() === 'mermaid') {
        if (ctx.diagramsEnabled && !ctx.diagrams.has(node.value)) {
          mermaidCodes.push(node.value)
        }
        return
      }
      const name = getHighlightLang(lang)
      if (name && !isHighlightLoaded(name)) {
        langs.add(name)
      }
    }
  })
  if (hasMath) {
    await getKatex(ctx)
  }
  await Promise.all(
    [...langs].map(async (lang) => {
      try {
        await loadHighlight(lang)
      } catch {
        // 语言包加载失败按纯文本显示
      }
    })
  )
  for (const code of mermaidCodes) {
    const entry: { dark?: string; light?: string } = {}
    try {
      const dark = await renderMermaid(code, true, () => false)
      if (dark) {
        entry.dark = dark
      }
    } catch {
      // 图表失败时退回代码块
    }
    try {
      const light = await renderMermaid(code, false, () => false)
      if (light) {
        entry.light = light
      }
    } catch {
      // 同上
    }
    ctx.diagrams.set(code, entry)
  }
}

const renderMathHtml = (value: string, displayMode: boolean, ctx: RenderContext): string => {
  const katex = ctx.katex
  if (katex) {
    try {
      const html = katex.renderToString(value, {
        throwOnError: true,
        strict: false,
        displayMode,
      })
      ctx.usedKatex = true
      return html
    } catch {
      // 落到纯文本回退
    }
  }
  return `<code class="ds-markdown-math-fallback">${escapeHtml(value)}</code>`
}

const renderTextWithBreaks = (value: string): string =>
  value
    .split(/\r?\n/)
    .map(escapeHtml)
    .join('<br>')

const renderInlineNodes = (nodes: unknown, ctx: RenderContext): string => {
  if (!Array.isArray(nodes)) {
    return ''
  }
  return nodes.map((node) => renderInline(node as AstNode, ctx)).join('')
}

const renderInline = (node: AstNode, ctx: RenderContext): string => {
  switch (node.type) {
    case 'text':
      return renderTextWithBreaks(typeof node.value === 'string' ? node.value : '')
    case 'break':
      return '<br>'
    case 'emphasis':
      return `<em>${renderInlineNodes(node.children, ctx)}</em>`
    case 'strong':
      return `<strong>${renderInlineNodes(node.children, ctx)}</strong>`
    case 'delete':
      return `<del>${renderInlineNodes(node.children, ctx)}</del>`
    case 'inlineCode':
      return `<code>${escapeHtml(typeof node.value === 'string' ? node.value : '')}</code>`
    case 'inlineMath':
      return renderMathHtml(typeof node.value === 'string' ? node.value : '', false, ctx)
    case 'html': {
      const value = typeof node.value === 'string' ? node.value : ''
      return /^<br\s*\/?>$/i.test(value)
        ? '<br>'
        : `<span class="ds-markdown-html">${escapeHtml(value)}</span>`
    }
    case 'link': {
      const href = sanitizeUrl(typeof node.url === 'string' ? node.url : '')
      const label = renderInlineNodes(node.children, ctx)
      if (!href || href.startsWith('mailto:')) {
        return label
      }
      const title = typeof node.title === 'string' && node.title ? ` title="${escapeHtml(node.title)}"` : ''
      return `<a href="${escapeHtml(href)}"${title} target="_blank" rel="noopener noreferrer">${label}</a>`
    }
    case 'image': {
      const href = sanitizeUrl(typeof node.url === 'string' ? node.url : '')
      const alt = typeof node.alt === 'string' ? node.alt : ''
      return href
        ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(alt || href)}</a>`
        : escapeHtml(alt)
    }
    case 'citation': {
      const source = node.source as Source | undefined
      if (!source) {
        return ''
      }
      const href = sanitizeUrl(source.url)
      const title = escapeHtml(source.title || source.url)
      const label = escapeHtml(String(source.index))
      return href
        ? `<a class="ds-markdown-cite" href="${escapeHtml(href)}" title="${title}" target="_blank" rel="noopener noreferrer">${label}</a>`
        : `<span class="ds-markdown-cite" title="${title}">${label}</span>`
    }
    default:
      return ''
  }
}

const renderCodeBlock = (node: AstNode, ctx: RenderContext): string => {
  const code = typeof node.value === 'string' ? node.value : ''
  const lang = typeof node.lang === 'string' ? node.lang : ''
  const labels = ctx.labels
  if (lang.toLowerCase() === 'mermaid') {
    const diagram = ctx.diagrams.get(code)
    if (diagram && (diagram.dark || diagram.light)) {
      const dark = diagram.dark
        ? `<div class="mermaid-diagram mermaid-dark">${diagram.dark}</div>`
        : ''
      const light = diagram.light
        ? `<div class="mermaid-diagram mermaid-light">${diagram.light}</div>`
        : ''
      const only = !diagram.dark || !diagram.light
      const shown = only
        ? `<div class="mermaid-diagram mermaid-always">${diagram.dark || diagram.light}</div>`
        : `${dark}${light}`
      return `<div class="md-code-block mermaid-block"><div class="md-code-block-banner"><span class="code-lang">mermaid</span><button type="button" class="copy-code" data-copy-code data-copied-label="${escapeHtml(labels.copied)}"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5.5 5.5V3.2C5.5 2.54 6.04 2 6.7 2h6.1c.66 0 1.2.54 1.2 1.2v6.1c0 .66-.54 1.2-1.2 1.2h-2.3M3.2 5.5h6.1c.66 0 1.2.54 1.2 1.2v6.1c0 .66-.54 1.2-1.2 1.2H3.2C2.54 14 2 13.46 2 12.8V6.7c0-.66.54-1.2 1.2-1.2Z" stroke="currentColor" stroke-width="1.3"/></svg><span>${escapeHtml(labels.copy)}</span></button></div>${shown}<pre class="mermaid-source" hidden>${escapeHtml(code)}</pre></div>`
    }
  }
  let highlighted = escapeHtml(code)
  const prismLang = getHighlightLang(lang)
  if (prismLang && isHighlightLoaded(prismLang)) {
    try {
      highlighted = Prism.highlight(code, Prism.languages[prismLang], prismLang)
    } catch {
      highlighted = escapeHtml(code)
    }
  }
  const label = lang || 'text'
  return `<div class="md-code-block"><div class="md-code-block-banner"><span class="code-lang">${escapeHtml(label)}</span><button type="button" class="copy-code" data-copy-code data-copied-label="${escapeHtml(labels.copied)}"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5.5 5.5V3.2C5.5 2.54 6.04 2 6.7 2h6.1c.66 0 1.2.54 1.2 1.2v6.1c0 .66-.54 1.2-1.2 1.2h-2.3M3.2 5.5h6.1c.66 0 1.2.54 1.2 1.2v6.1c0 .66-.54 1.2-1.2 1.2H3.2C2.54 14 2 13.46 2 12.8V6.7c0-.66.54-1.2 1.2-1.2Z" stroke="currentColor" stroke-width="1.3"/></svg><span>${escapeHtml(labels.copy)}</span></button></div><pre><code class="language-${escapeHtml(prismLang || label)}">${highlighted}</code></pre></div>`
}

const renderTable = (node: AstNode, ctx: RenderContext): string => {
  const rows = Array.isArray(node.children) ? (node.children as AstNode[]) : []
  const header = rows[0]
  const bodyRows = rows.slice(1)
  const columnCount = Array.isArray(header?.children) ? (header.children as AstNode[]).length : 0
  const renderCell = (cell: AstNode, tag: 'th' | 'td'): string =>
    `<${tag}>${renderInlineNodes(cell.children, ctx)}</${tag}>`
  const head = header
    ? `<thead><tr>${(header.children as AstNode[]).map((cell) => renderCell(cell, 'th')).join('')}</tr></thead>`
    : ''
  const body = bodyRows.length
    ? `<tbody>${bodyRows
        .map((row) => {
          const cells = Array.isArray(row.children) ? (row.children as AstNode[]) : []
          const padding = Array.from({ length: Math.max(0, columnCount - cells.length) }, () => '<td></td>').join('')
          return `<tr>${cells.map((cell) => renderCell(cell, 'td')).join('')}${padding}</tr>`
        })
        .join('')}</tbody>`
    : ''
  return `<div class="markdown-table-wrapper"><table>${head}${body}</table></div>`
}

const renderList = (node: AstNode, ctx: RenderContext): string => {
  const ordered = node.ordered === true
  const tag = ordered ? 'ol' : 'ul'
  const start = ordered && typeof node.start === 'number' && node.start > 1 ? ` start="${node.start}"` : ''
  const items = Array.isArray(node.children) ? (node.children as AstNode[]) : []
  const rendered = items
    .map((item) => {
      const checked = item.checked
      const isTask = typeof checked === 'boolean'
      const children = Array.isArray(item.children) ? (item.children as AstNode[]) : []
      const inner = children.map((child) => renderBlock(child, ctx)).join('')
      const prefix = isTask
        ? `<span class="ds-markdown-task-checkbox">${checked ? '☑  ' : '□  '}</span>`
        : ''
      return `<li${isTask ? ' class="ds-markdown-task-list-item"' : ''}>${prefix}${inner}</li>`
    })
    .join('')
  return `<${tag}${start}>${rendered}</${tag}>`
}

const renderBlock = (node: AstNode, ctx: RenderContext): string => {
  switch (node.type) {
    case 'paragraph':
      return `<p class="ds-markdown-paragraph">${renderInlineNodes(node.children, ctx)}</p>`
    case 'heading': {
      const depth = typeof node.depth === 'number' ? Math.min(6, Math.max(1, node.depth)) : 1
      return `<h${depth}>${renderInlineNodes(node.children, ctx)}</h${depth}>`
    }
    case 'blockquote':
      return `<blockquote>${renderBlockNodes(node.children, ctx)}</blockquote>`
    case 'list':
      return renderList(node, ctx)
    case 'table':
      return renderTable(node, ctx)
    case 'code':
      return renderCodeBlock(node, ctx)
    case 'math':
      return `<div class="ds-markdown-math">${renderMathHtml(typeof node.value === 'string' ? node.value : '', true, ctx)}</div>`
    case 'thematicBreak':
      return '<hr>'
    case 'html': {
      const value = typeof node.value === 'string' ? node.value : ''
      return /^<br\s*\/?>$/i.test(value)
        ? '<br>'
        : `<span class="ds-markdown-html">${escapeHtml(value)}</span>`
    }
    default:
      return ''
  }
}

const renderBlockNodes = (nodes: unknown, ctx: RenderContext): string => {
  if (!Array.isArray(nodes)) {
    return ''
  }
  return nodes.map((node) => renderBlock(node as AstNode, ctx)).join('')
}

const renderMarkdown = async (
  markdown: string,
  sources: Source[] | undefined,
  ctx: RenderContext
): Promise<string> => {
  if (!markdown.trim()) {
    return ''
  }
  const ast = toMdAst(markdown, { sources, disableLink: false })
  await prepareMarkdown(ast, ctx)
  return `<div class="ds-markdown">${renderBlockNodes(ast.children, ctx)}</div>`
}

const renderToolRow = (
  icon: string,
  label: string,
  sources: Source[],
  extraHtml = ''
): string => {
  if (sources.length > 0) {
    return `<details class="tool-row"><summary><span class="tool-icon">${icon}</span><span>${escapeHtml(label)}</span>${renderSiteStack(sources, 4)}</summary>${extraHtml}<div class="source-panel tool-source-panel">${renderSourcePanel(sources)}</div></details>`
  }
  return `<div class="tool-row"><span class="tool-icon">${icon}</span><span>${escapeHtml(label)}</span>${extraHtml}</div>`
}

const SEARCH_ICON =
  '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="7.2" cy="7.2" r="4.6" stroke="currentColor" stroke-width="1.4"/><path d="m10.8 10.8 3.2 3.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>'
const LINK_ICON =
  '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6.7 9.3a2.8 2.8 0 0 0 4 0l2-2a2.8 2.8 0 0 0-4-4l-.9.9M9.3 6.7a2.8 2.8 0 0 0-4 0l-2 2a2.8 2.8 0 0 0 4 4l.9-.9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>'
const DOC_ICON =
  '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 2.2h5l3 3v8.6H4V2.2Z" stroke="currentColor" stroke-width="1.3"/><path d="M9 2.2v3h3M5.8 8h4.4M5.8 10.4h4.4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>'
const THINK_ICON =
  '<svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 2.4c.55 3.36 1.48 4.95 5.1 5.6-3.62.65-4.55 2.24-5.1 5.6-.55-3.36-1.48-4.95-5.1-5.6 3.62-.65 4.55-2.24 5.1-5.6Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M15.2 12.1c.25 1.5.68 2.2 2.3 2.5-1.62.3-2.05 1-2.3 2.5-.25-1.5-.68-2.2-2.3-2.5 1.62-.3 2.05-1 2.3-2.5Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>'
const CHEVRON_ICON =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6.2 4 4 4-4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const COPY_ICON =
  '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="5.2" y="5.2" width="8.3" height="8.3" rx="1.6" stroke="currentColor" stroke-width="1.3"/><path d="M10.8 5.2V4c0-.9-.7-1.6-1.6-1.6H4c-.9 0-1.6.7-1.6 1.6v5.2c0 .9.7 1.6 1.6 1.6h1.2" stroke="currentColor" stroke-width="1.3"/></svg>'
const WARNING_ICON =
  '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6.4" stroke="currentColor" stroke-width="1.3"/><path d="M8 4.8v3.9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.1" r=".8" fill="currentColor"/></svg>'
const INFO_ICON =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6.4" stroke="currentColor" stroke-width="1.2"/><path d="M8 7.2v3.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="8" cy="5.2" r=".8" fill="currentColor"/></svg>'

const renderSearchStep = (step: Extract<Step, { type: 'search' }>, ctx: RenderContext): string => {
  const label = ctx.labels.searchCount(step.results.length)
  return renderToolRow(SEARCH_ICON, label, step.results)
}

const renderOpenStep = (step: Extract<Step, { type: 'open' }>, ctx: RenderContext): string => {
  const sources = step.results.length
    ? step.results
    : step.pages
        .filter((page) => page.url)
        .map((page, index) => ({
          url: page.url ?? '',
          title: page.title || page.url || '',
          siteName: '',
          publishedAt: null,
          snippet: null,
          siteIcon: null,
          index: index + 1,
        }))
  const extra = step.pages.length
    ? `<span class="tool-hint">${escapeHtml(
        step.pages
          .map((page) => page.title || page.url || '')
          .filter(Boolean)
          .slice(0, 3)
          .join(' · ')
      )}</span>`
    : ''
  return renderToolRow(LINK_ICON, ctx.labels.openCount(step.pages.length), sources, extra)
}

const renderFindStep = (step: Extract<Step, { type: 'find' }>, ctx: RenderContext): string => {
  const patterns = step.patterns.map((item) => item.pattern).filter(Boolean)
  const extra = patterns.length
    ? `<span class="tool-hint">${escapeHtml(patterns.join(' · '))}</span>`
    : ''
  return `<div class="tool-row"><span class="tool-icon">${DOC_ICON}</span><span>${escapeHtml(ctx.labels.findCount(step.patterns.length))}</span>${extra}</div>`
}

const renderProcess = async (view: ReplyView, ctx: RenderContext, now: number): Promise<string> => {
  const steps = view.steps
  if (steps.length === 0) {
    return ''
  }
  const hasThinking = steps.some((step) => step.type === 'thinking')
  const seconds = getTotalThinkingSeconds(steps, now)
  const summaryLabel = hasThinking
    ? seconds !== null
      ? ctx.labels.thoughtDuration(seconds)
      : ctx.labels.thought
    : ctx.labels.thoughtProcess
  const parts: string[] = []
  for (const step of steps) {
    if (step.type === 'thinking') {
      const text = step.blocks
        .map((block: ThinkingPart) => block.thinking)
        .filter(Boolean)
        .join('\n\n')
      if (text.trim()) {
        const html = await renderMarkdown(text, undefined, ctx)
        parts.push(`<div class="thinking-markdown">${html}</div>`)
      }
      continue
    }
    if (step.type === 'search') {
      parts.push(renderSearchStep(step, ctx))
      continue
    }
    if (step.type === 'open') {
      parts.push(renderOpenStep(step, ctx))
      continue
    }
    if (step.type === 'find') {
      parts.push(renderFindStep(step, ctx))
      continue
    }
    if (step.type === 'read_link') {
      const sources: Source[] = step.links
        .filter((link) => link.url)
        .map((link, index) => ({
          url: link.url ?? '',
          title: link.title || link.url || '',
          siteName: '',
          publishedAt: null,
          snippet: null,
          siteIcon: null,
          index: index + 1,
        }))
      parts.push(renderToolRow(LINK_ICON, ctx.labels.readLinkCount(step.links.length), sources))
      continue
    }
    if (step.type === 'text') {
      const html = await renderMarkdown(step.markdown, view.sources, ctx)
      if (html) {
        parts.push(`<div class="preamble">${html}</div>`)
      }
    }
  }
  return `<details class="process" open><summary><span class="process-icon">${THINK_ICON}</span><span>${escapeHtml(summaryLabel)}</span><span class="process-chevron">${CHEVRON_ICON}</span></summary><div class="process-body">${parts.join('')}</div></details>`
}

const externalSourcesOf = (message: AssistantMessage): Source[] => {
  const results = message.externalSearch?.results ?? []
  return results.map((result, index) => {
    let siteName = result.siteName ?? ''
    if (!siteName) {
      try {
        siteName = new URL(result.url).hostname.replace(/^www\./, '')
      } catch {
        siteName = ''
      }
    }
    return {
      url: result.url,
      title: result.title,
      siteName,
      publishedAt: result.publishedAt,
      snippet: result.summary || result.snippet || null,
      siteIcon: result.siteIcon,
      index: index + 1,
    }
  })
}

const mergeSources = (view: ReplyView, message: AssistantMessage): Source[] => {
  const indexByUrl = new Map<string, number>()
  const list: Source[] = []
  for (const source of [...view.searchResults, ...view.sources, ...externalSourcesOf(message)]) {
    if (!source || !source.url) {
      continue
    }
    const existing = indexByUrl.get(source.url)
    if (existing === undefined) {
      indexByUrl.set(source.url, list.length)
      list.push(source)
      continue
    }
    // 引用来源可能只有 URL/标题，后面的外部搜索结果带摘要，合并补齐而不是丢弃。
    const previous = list[existing]
    list[existing] = {
      ...previous,
      title: previous.title && previous.title !== previous.url ? previous.title : source.title || previous.title,
      siteName: previous.siteName || source.siteName,
      publishedAt: previous.publishedAt ?? source.publishedAt,
      snippet: previous.snippet || source.snippet,
      siteIcon: previous.siteIcon || source.siteIcon,
    }
  }
  return list
}

const renderUserMessage = async (
  message: UserMessage,
  loadFile: (id: string) => Promise<Blob | undefined>
): Promise<string> => {
  const files = message.files ?? []
  const attachments: string[] = []
  let embeddedBytes = 0
  const MAX_IMAGE_BYTES = 8 * 1024 * 1024
  const MAX_TOTAL_BYTES = 24 * 1024 * 1024
  for (const file of files) {
    let embedded = false
    if (file.isImage) {
      try {
        const blob = await loadFile(file.id)
        if (
          blob &&
          blob.size <= MAX_IMAGE_BYTES &&
          embeddedBytes + blob.size <= MAX_TOTAL_BYTES
        ) {
          const dataUrl = await blobToDataUrl(blob)
          embeddedBytes += blob.size
          attachments.push(
            `<img class="attach-img" src="${dataUrl}" alt="${escapeHtml(file.name)}" loading="lazy">`
          )
          embedded = true
        }
      } catch {
        embedded = false
      }
    }
    if (!embedded) {
      attachments.push(
        `<span class="file-chip">${DOC_ICON}<span class="file-name">${escapeHtml(file.name)}</span><span class="file-size">${escapeHtml(formatBytes(file.size))}</span></span>`
      )
    }
  }
  const images = attachments.filter((item) => item.startsWith('<img')).join('')
  const chips = attachments.filter((item) => !item.startsWith('<img')).join('')
  const attachmentHtml =
    images || chips
      ? `<div class="user-attachments">${images ? `<div class="attach-images">${images}</div>` : ''}${chips ? `<div class="attach-files">${chips}</div>` : ''}</div>`
      : ''
  const content = message.content ? `<div class="user-text">${escapeHtml(message.content)}</div>` : ''
  if (!attachmentHtml && !content) {
    return ''
  }
  return `<div class="msg user"><div class="user-bubble">${attachmentHtml}${content}</div></div>`
}

const renderAssistantMessage = async (message: AssistantMessage, ctx: RenderContext): Promise<string> => {
  const view = buildReplyView(message, false)
  const notice = describeReply(message)
  const now = Date.now()
  const processHtml = await renderProcess(view, ctx, now)
  const answerParts: string[] = []
  if (notice?.presentation === 'response') {
    const html = await renderMarkdown(notice.text, undefined, ctx)
    if (html) {
      answerParts.push(html)
    }
  } else if (view.answer) {
    const html = await renderMarkdown(view.answer.markdown, view.sources, ctx)
    if (html) {
      answerParts.push(html)
    }
    if (notice) {
      answerParts.push(`<div class="reply-notice">${WARNING_ICON}<span>${escapeHtml(notice.text)}</span></div>`)
    }
  } else if (notice) {
    answerParts.push(`<div class="reply-notice">${WARNING_ICON}<span>${escapeHtml(notice.text)}</span></div>`)
  }
  if (!processHtml && answerParts.length === 0) {
    return ''
  }
  const sources = mergeSources(view, message)
  const answerHtml = answerParts.length ? `<div class="answer">${answerParts.join('')}</div>` : ''
  const hasAnswer = Boolean(view.answer || notice?.presentation === 'response')
  const sourcesHtml =
    sources.length > 0
      ? `<details class="sources"><summary>${renderSiteStack(sources, 4)}<span>${escapeHtml(ctx.labels.sourceCount(sources.length))}</span></summary><div class="source-panel">${renderSourcePanel(sources)}</div></details>`
      : ''
  const copyHtml = hasAnswer
    ? `<button type="button" class="copy-btn copy-answer" data-copy-answer aria-label="${escapeHtml(ctx.labels.copyAnswer)}" title="${escapeHtml(ctx.labels.copyAnswer)}">${COPY_ICON}</button>`
    : ''
  const footer = sourcesHtml || copyHtml ? `<div class="answer-footer">${sourcesHtml}${copyHtml}</div>` : ''
  return `<div class="msg assistant">${processHtml}${answerHtml}${footer}</div>`
}

const pageCss = String.raw`
*{box-sizing:border-box}
:root{
  color-scheme:light dark;
  --bg:#ffffff;
  --text:#1f1f21;
  --text-2:#62646a;
  --muted:#8b8d94;
  --border:#e8e9ed;
  --user-bg:#eff4ff;
  --chip-bg:#eef2f8;
  --pill-bg:#f1f2f5;
  --panel-bg:#ffffff;
  --hover-bg:rgba(0,0,0,.05);
  --code-bg:#f7f8fa;
  --code-banner:#eef0f4;
  --inline-code-bg:#eff1f5;
  --table-head:#f4f5f7;
  --table-stripe:#fafbfc;
  --cite-bg:#eef0f4;
  --cite-text:#666b75;
  --cite-hover:#e3e6ec;
  --link:#3b82f6;
  --process-icon:#4d6bfe;
  --quote-bar:#d9dce3;
  --danger:#c2410c;
  --check:#16a34a;
  --tok-comment:#6e7781;--tok-punct:#24292f;--tok-tag:#0550ae;--tok-num:#0550ae;--tok-str:#0a3069;--tok-fn:#8250df;--tok-kw:#cf222e;--tok-var:#953800;--tok-builtin:#0550ae;
  --scroll-thumb:#c4c7ce;
  --scroll-thumb-hover:#a8acb5;
}
@media (prefers-color-scheme: dark){
  :root{
    --bg:#151517;
    --text:#f2f2f3;
    --text-2:#a6a8ae;
    --muted:#7f8188;
    --border:#2b2b2e;
    --user-bg:#2c2c2e;
    --chip-bg:#28292c;
    --pill-bg:#26272a;
    --panel-bg:#1d1e20;
    --hover-bg:rgba(255,255,255,.06);
    --code-bg:#1c1d1f;
    --code-banner:#252629;
    --inline-code-bg:#2a2b2e;
    --table-head:#202124;
    --table-stripe:#1a1b1d;
    --cite-bg:#2a2b2e;
    --cite-text:#a4a6ad;
    --cite-hover:#3a3b3f;
    --link:#6b9cff;
    --process-icon:#5b8cff;
    --quote-bar:#3a3b3f;
    --danger:#f87171;
    --check:#4ade80;
    --tok-comment:#8da1b9;--tok-punct:#e3eaf2;--tok-tag:#66cccc;--tok-num:#e6d37a;--tok-str:#91d076;--tok-fn:#c699e3;--tok-kw:#e9ae7e;--tok-var:#6cb8e6;--tok-builtin:#f4adf4;
    --scroll-thumb:#3c3d42;
    --scroll-thumb-hover:#55575e;
  }
}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;font-size:16px;line-height:1.6;-webkit-font-smoothing:antialiased}
/* 细滚动条：桌面 6px、手机 4px，轨道透明；避免默认 WebView 的宽灰轨道 */
::-webkit-scrollbar{width:6px;height:6px}
::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}
::-webkit-scrollbar-thumb{background:var(--scroll-thumb);border-radius:999px}
::-webkit-scrollbar-thumb:hover{background:var(--scroll-thumb-hover)}
@supports not selector(::-webkit-scrollbar) {
  html{scrollbar-width:thin;scrollbar-color:var(--scroll-thumb) transparent}
}
[hidden]{display:none!important}
.share-shell{min-height:100vh;background:var(--bg)}
.share-header{max-width:800px;margin:0 auto;padding:22px 24px 6px;font-size:15px;font-weight:500;line-height:22px;color:var(--text)}
.share-main{max-width:800px;margin:0 auto;padding:0 24px 36px}
.share-notice{display:flex;align-items:center;justify-content:center;gap:6px;margin:8px 0 26px;color:var(--muted);font-size:12.5px;line-height:18px;text-align:center}
.share-notice svg{flex-shrink:0}
.messages{display:flex;flex-direction:column}
.msg.user{display:flex;justify-content:flex-end;margin:8px 0 28px}
.user-bubble{max-width:82%;padding:12px 18px;border-radius:20px;background:var(--user-bg);color:var(--text);font-size:16px;line-height:1.7;overflow-wrap:anywhere}
.user-text{white-space:pre-wrap;word-break:break-word}
.user-attachments{display:flex;flex-direction:column;gap:8px;margin-bottom:8px}
.user-attachments:last-child{margin-bottom:0}
.attach-images{display:flex;flex-wrap:wrap;gap:8px}
.attach-files{display:flex;flex-wrap:wrap;gap:6px}
.attach-img{display:block;max-width:220px;max-height:220px;border-radius:12px;object-fit:cover;background:var(--chip-bg)}
.file-chip{display:inline-flex;align-items:center;gap:6px;max-width:100%;padding:5px 10px;border-radius:10px;background:var(--chip-bg);color:var(--text-2);font-size:13px;line-height:18px}
.file-chip svg{flex-shrink:0}
.file-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.file-size{flex-shrink:0;color:var(--muted);font-size:11px}
.msg.assistant{margin:0 0 34px}
.process{margin:0 0 14px}
.process>summary{display:inline-flex;align-items:center;gap:7px;padding:2px 0;list-style:none;cursor:pointer;color:var(--text-2);font-size:14px;line-height:22px;user-select:none}
.process>summary::-webkit-details-marker{display:none}
.process-icon{display:inline-flex;color:var(--process-icon)}
.process-chevron{display:inline-flex;color:var(--muted);transition:transform .16s ease}
.process[open]>summary .process-chevron{transform:rotate(180deg)}
.process-body{margin:10px 0 0;padding:0 0 0 24px;color:var(--text-2)}
.thinking-markdown{font-size:14px;line-height:1.75;color:var(--text-2)}
.thinking-markdown .ds-markdown{font-size:14px;line-height:1.75;color:var(--text-2)}
.thinking-markdown .ds-markdown p.ds-markdown-paragraph{margin:0 0 8px}
.thinking-markdown .ds-markdown ul,.thinking-markdown .ds-markdown ol{margin:0 0 8px}
.thinking-markdown .ds-markdown h1,.thinking-markdown .ds-markdown h2,.thinking-markdown .ds-markdown h3,.thinking-markdown .ds-markdown h4{font-size:14px;margin:10px 0 6px}
.tool-row{margin:8px 0;color:var(--text-2);font-size:14px;line-height:22px}
.tool-row>summary{display:inline-flex;align-items:center;flex-wrap:wrap;gap:7px;list-style:none;cursor:pointer;user-select:none}
.tool-row>summary::-webkit-details-marker{display:none}
.tool-row>summary .process-chevron,.tool-row>summary:after{content:"";display:none}
.tool-icon{display:inline-flex;flex-shrink:0;color:var(--text-2)}
.tool-hint{color:var(--muted);font-size:12px}
.tool-source-panel{margin:8px 0 6px 22px!important;padding:0!important;border:none!important;background:transparent!important;box-shadow:none!important;max-height:240px}
.preamble{margin:12px 0}
.answer{margin-top:16px}
.reply-notice{display:flex;align-items:flex-start;gap:7px;margin:12px 0;color:var(--danger);font-size:14px;line-height:22px;white-space:pre-wrap}
.reply-notice svg{flex-shrink:0;margin-top:3px}
.answer-footer{display:flex;flex-direction:column;align-items:flex-start;gap:10px;margin-top:18px}
.sources{position:relative}
.sources>summary{display:inline-flex;align-items:center;gap:7px;padding:5px 12px 5px 8px;border-radius:999px;background:var(--pill-bg);color:var(--text-2);font-size:13px;line-height:20px;list-style:none;cursor:pointer;user-select:none}
.sources>summary::-webkit-details-marker{display:none}
.sources>summary .site-dot{width:17px;height:17px;border-color:var(--pill-bg)}
.site-stack{display:inline-flex;align-items:center;margin-left:2px}
.site-dot{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;width:18px;height:18px;margin-left:-4px;border:1.5px solid var(--bg);border-radius:50%;color:#fff;font-size:9px;font-weight:600;line-height:1;text-transform:uppercase}
.site-dot:first-child{margin-left:0}
.source-panel{width:min(380px,calc(100vw - 48px));max-height:330px;overflow:auto;padding:8px;border:1px solid var(--border);border-radius:14px;background:var(--panel-bg);box-shadow:0 12px 36px rgba(0,0,0,.22)}
.sources>.source-panel{position:absolute;left:0;top:calc(100% + 8px);z-index:20}
.source-item{display:flex;align-items:flex-start;gap:9px;padding:8px;border-radius:10px;color:inherit;text-decoration:none}
.source-item:hover{background:var(--hover-bg)}
.source-avatar{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;width:22px;height:22px;margin-top:1px;border-radius:50%;color:#fff;font-size:11px;font-weight:600}
.source-body{display:flex;flex-direction:column;min-width:0;gap:1px}
.source-site{color:var(--muted);font-size:12px;line-height:17px}
.source-title{display:-webkit-box;overflow:hidden;color:var(--text);font-size:13px;line-height:19px;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.source-snippet{display:-webkit-box;overflow:hidden;margin-top:2px;color:var(--text-2);font-size:12px;line-height:18px;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.copy-btn{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;padding:0;border:none;border-radius:8px;background:transparent;color:var(--muted);cursor:pointer}
.copy-btn:hover{background:var(--hover-bg);color:var(--text)}
.copy-btn.copied svg{display:none}
.copy-btn.copied::after{content:"✓";color:var(--check);font-size:14px;line-height:1}
.share-footer{margin-top:44px;padding:14px 0 24px;border-top:1px solid var(--border);color:var(--muted);font-size:12px;line-height:18px;text-align:center}
.ds-markdown{color:var(--text);font-size:16px;line-height:1.75;overflow-wrap:break-word;word-break:break-word}
.ds-markdown>*:first-child{margin-top:0}
.ds-markdown>*:last-child{margin-bottom:0}
.ds-markdown p.ds-markdown-paragraph{margin:0 0 14px}
.ds-markdown h1,.ds-markdown h2,.ds-markdown h3,.ds-markdown h4,.ds-markdown h5,.ds-markdown h6{margin:22px 0 10px;font-weight:600;line-height:1.4}
.ds-markdown h1{font-size:1.45em}.ds-markdown h2{font-size:1.3em}.ds-markdown h3{font-size:1.15em}.ds-markdown h4{font-size:1.05em}.ds-markdown h5,.ds-markdown h6{font-size:1em}
.ds-markdown ul,.ds-markdown ol{margin:0 0 14px;padding-left:1.5em}
.ds-markdown li{margin:4px 0}
.ds-markdown li>ul,.ds-markdown li>ol{margin:4px 0 0}
.ds-markdown strong{font-weight:600}
.ds-markdown em{font-style:italic}
.ds-markdown a{color:var(--link);text-decoration:none}
.ds-markdown a:hover{text-decoration:underline}
.ds-markdown blockquote{margin:12px 0;padding:4px 0 4px 14px;border-left:3px solid var(--quote-bar);color:var(--text-2)}
.ds-markdown hr{margin:20px 0;border:0;border-top:1px solid var(--border)}
.ds-markdown code{padding:2px 5px;border-radius:5px;background:var(--inline-code-bg);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;font-size:.88em}
.ds-markdown pre code{padding:0;border-radius:0;background:transparent;font-size:13px;line-height:1.65}
.markdown-table-wrapper{margin:14px 0;overflow-x:auto}
.ds-markdown table{min-width:60%;border-collapse:collapse;font-size:14px;line-height:1.6}
.ds-markdown th,.ds-markdown td{padding:8px 12px;border:1px solid var(--border);text-align:left;vertical-align:top}
.ds-markdown th{background:var(--table-head);font-weight:600}
.ds-markdown tbody tr:nth-child(even) td{background:var(--table-stripe)}
.ds-markdown img{max-width:100%}
.ds-markdown-task-checkbox{color:var(--text-2)}
.md-code-block{margin:14px 0;overflow:hidden;border:1px solid var(--border);border-radius:12px;background:var(--code-bg)}
.md-code-block-banner{display:flex;align-items:center;justify-content:space-between;padding:6px 10px 6px 14px;background:var(--code-banner);color:var(--text-2);font-size:12px;line-height:20px}
.code-lang{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}
.copy-code{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border:none;border-radius:7px;background:transparent;color:var(--text-2);font:inherit;font-size:12px;cursor:pointer}
.copy-code:hover{background:var(--hover-bg);color:var(--text)}
.copy-code.copied{color:var(--check)}
.md-code-block>pre{margin:0;padding:12px 14px;overflow-x:auto;background:transparent}
.md-code-block>pre code{display:block;padding:0;background:none;white-space:pre}
.mermaid-diagram{padding:16px;overflow-x:auto;text-align:center}
.mermaid-diagram svg{max-width:100%;height:auto}
.mermaid-dark{display:none}
.mermaid-always{display:block}
@media (prefers-color-scheme: light){.mermaid-dark{display:none}.mermaid-light{display:block}}
@media (prefers-color-scheme: dark){.mermaid-dark{display:block}.mermaid-light{display:none}}
.ds-markdown-cite{display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:16px;padding:0 4px;margin:0 2px;border-radius:5px;background:var(--cite-bg);color:var(--cite-text);font:500 10px/16px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;vertical-align:2px;text-decoration:none}
.ds-markdown a.ds-markdown-cite{color:var(--cite-text);text-decoration:none}
.ds-markdown-cite:hover,.ds-markdown a.ds-markdown-cite:hover{background:var(--cite-hover);color:var(--text);text-decoration:none}
.ds-markdown-math-fallback{padding:0;background:transparent}
.ds-markdown .katex-display{overflow-x:auto;overflow-y:hidden;margin:14px 0;padding:4px 0}
.token.comment,.token.prolog,.token.doctype,.token.cdata{color:var(--tok-comment)}
.token.punctuation{color:var(--tok-punct)}
.token.tag,.token.delimiter.important,.token.selector .parent,.token.tag .token.punctuation{color:var(--tok-tag)}
.token.attr-name,.token.boolean,.token.number,.token.constant,.token.selector .token.attribute{color:var(--tok-num)}
.token.class-name,.token.key,.token.parameter,.token.property,.token.property-access,.token.variable{color:var(--tok-var)}
.token.attr-value,.token.inserted,.token.color,.token.selector .token.value,.token.string,.token.string .token.url-link{color:var(--tok-str)}
.token.builtin,.token.keyword-array,.token.package,.token.regex{color:var(--tok-builtin)}
.token.function,.token.selector .token.class,.token.selector .token.id{color:var(--tok-fn)}
.token.atrule .token.rule,.token.combinator,.token.keyword,.token.operator,.token.pseudo-class,.token.pseudo-element,.token.selector,.token.unit{color:var(--tok-kw)}
.token.deleted,.token.important{color:var(--danger)}
.token.important,.token.keyword-this,.token.this,.token.bold{font-weight:600}
.token.italic{font-style:italic}
@media (max-width:640px){
  ::-webkit-scrollbar{width:4px;height:4px}
  .share-header{padding:18px 16px 4px;font-size:14px}
  .share-main{padding:0 16px 28px}
  .share-notice{margin:6px 0 20px;font-size:12px}
  .user-bubble{max-width:90%;padding:10px 14px;font-size:15px}
  .ds-markdown{font-size:15px}
  .msg.assistant{margin-bottom:28px}
  .sources>.source-panel{left:auto;right:0}
}
`

const pageScript = String.raw`(function(){
  var doc=document;
  function copyText(text){
    if(navigator.clipboard&&window.isSecureContext){return navigator.clipboard.writeText(text).then(function(){return true},function(){return legacyCopy(text)})}
    return Promise.resolve(legacyCopy(text))
  }
  function legacyCopy(text){
    try{
      var ta=doc.createElement('textarea');ta.value=text;ta.setAttribute('readonly','');
      ta.style.position='fixed';ta.style.top='-1000px';ta.style.opacity='0';
      doc.body.appendChild(ta);ta.select();var ok=doc.execCommand('copy');ta.remove();return ok
    }catch(e){return false}
  }
  doc.addEventListener('click',function(event){
    var target=event.target instanceof Element?event.target:null;
    if(!target)return;
    var openSources=doc.querySelector('.sources[open]');
    if(openSources&&!openSources.contains(target)){openSources.removeAttribute('open')}
    var codeBtn=target.closest('[data-copy-code]');
    if(codeBtn){
      var block=codeBtn.closest('.md-code-block');
      var code=block?(block.querySelector('.mermaid-source')||block.querySelector('pre code')):null;
      if(code){
        copyText(code.textContent||'').then(function(ok){
          if(!ok)return;
          var label=codeBtn.querySelector('span');
          if(label){
            if(!codeBtn.getAttribute('data-label'))codeBtn.setAttribute('data-label',label.textContent||'');
            label.textContent=codeBtn.getAttribute('data-copied-label')||label.textContent;
            codeBtn.classList.add('copied');
            setTimeout(function(){label.textContent=codeBtn.getAttribute('data-label')||label.textContent;codeBtn.classList.remove('copied')},1500)
          }
        })
      }
      return
    }
    var answerBtn=target.closest('[data-copy-answer]');
    if(answerBtn){
      var msg=answerBtn.closest('.msg.assistant');
      var answer=msg?msg.querySelector('.answer'):null;
      if(answer){
        copyText(answer.innerText||answer.textContent||'').then(function(ok){
          if(!ok)return;
          answerBtn.classList.add('copied');
          setTimeout(function(){answerBtn.classList.remove('copied')},1500)
        })
      }
    }
  })
})()`

/** 由页面内 allSources 去重：保留 view 搜索/引用来源和外部搜索来源 */
const htmlDocument = (
  bodyHtml: string,
  labels: ShareLabels,
  katex: string,
  locale: string
): string => `<!doctype html>
<html lang="${locale.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(labels.pageTitle)}</title>
<style>${pageCss}${katex}</style>
</head>
<body>
<div class="share-shell">
<header class="share-header">${escapeHtml(labels.sharedTitle)}</header>
<main class="share-main">
<div class="share-notice">${INFO_ICON}<span>${escapeHtml(labels.notice)}</span></div>
<div class="messages">
${bodyHtml}
</div>
<footer class="share-footer">${escapeHtml(labels.disclaimer)}</footer>
</main>
</div>
<script>${pageScript}</script>
</body>
</html>
`

/** 生成一张可直接离线打开的对话 HTML（只含当前分支、图片已内嵌）。 */
export const buildShareHtml = async (
  session: Session,
  options: ShareHtmlOptions = {}
): Promise<string> => {
  const locale = options.locale ?? 'zh-CN'
  const labels = makeLabels(locale)
  const ctx: RenderContext = {
    locale,
    labels,
    diagrams: new Map(),
    diagramsEnabled: options.diagrams !== false,
    usedKatex: false,
  }
  const loadFile =
    options.loadFile ??
    (async (id: string) => {
      const db = await import('./db.js')
      return db.loadFile(id)
    })
  const messages = getVisibleMessages(session)
  const parts: string[] = []
  for (const message of messages) {
    if (message.role === 'user') {
      const html = await renderUserMessage(message, loadFile)
      if (html) {
        parts.push(html)
      }
    } else {
      const html = await renderAssistantMessage(message as AssistantMessage, ctx)
      if (html) {
        parts.push(html)
      }
    }
  }
  let katex = ''
  if (ctx.usedKatex) {
    try {
      const assets = await import('../share/katexAssets.js')
      katex = assets.KATEX_CSS
    } catch {
      katex = ''
    }
  }
  return htmlDocument(parts.join('\n'), labels, katex, locale)
}

const sanitizeFileNamePart = (value: string): string =>
  value
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48)

/** 下载/保存到设备时使用的文件名，如 DeepSeek-化工考研-2026-12-21.html */
export const shareHtmlFileName = (title: string | undefined): string => {
  const base = sanitizeFileNamePart(title || '') || '对话分享'
  const date = formatDate(new Date()) || ''
  return `DeepSeek-${base}${date ? `-${date}` : ''}.html`
}

export const exportSessionShareFile = async (
  session: Session,
  locale: string
): Promise<{ name: string; blob: Blob }> => {
  const html = await buildShareHtml(session, { locale })
  return {
    name: shareHtmlFileName(session.title),
    blob: new Blob([html], { type: 'text/html;charset=utf-8' }),
  }
}
