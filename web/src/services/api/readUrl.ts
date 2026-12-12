import { android } from '../../app/android.js'
import { API_ORIGIN, request } from './client.js'

const MAX_HTML_BYTES = 2 * 1024 * 1024
const MAX_TEXT_CHARS = 12_000

export type ReadUrlPage = { url: string; title: string; text: string }
type NativePageEvent = {
  id: string
  ok: boolean
  url?: string
  status?: number
  contentType?: string
  body?: string
  error?: string
}

/** 只允许公网 HTTP(S)；避免把 localhost、内网和物理地址交给抓取器。 */
export const normalizeReadableUrl = (value: string): string | null => {
  const text = value.trim()
  if (!/^https?:\/\//i.test(text)) return null
  try {
    const url = new URL(text)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    const host = url.hostname.toLowerCase()
    if (
      host === 'localhost' || host === '0.0.0.0' || host === '::1' ||
      host.endsWith('.localhost') || host.endsWith('.local') ||
      /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) return null
    return url.href
  } catch {
    return null
  }
}

const decodeEntities = (value: string) => {
  const textarea = document.createElement('textarea')
  textarea.innerHTML = value
  return textarea.value
}

const extractReadable = (html: string, url: string): ReadUrlPage => {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const title =
    doc.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim() ||
    doc.querySelector('title')?.textContent?.trim() ||
    doc.querySelector('h1')?.textContent?.trim() ||
    url
  doc.querySelectorAll('script,style,noscript,svg,canvas,iframe,form,nav,footer,header,aside')
    .forEach((element) => element.remove())
  const root = doc.querySelector('article') ?? doc.querySelector('main') ??
    doc.querySelector('[role="main"]') ?? doc.body
  const text = decodeEntities(root?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_CHARS)
  return { url, title, text }
}

const FETCH_ENDPOINT = `${API_ORIGIN}/v1/tools/fetch`

const fetchDeepSeek = async (url: string, apiKey: string, signal: AbortSignal): Promise<ReadUrlPage> => {
  const response = await request(FETCH_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ url }),
    credentials: 'omit',
    redirect: 'error',
    signal,
  })
  if (!response.ok) throw new Error(`DeepSeek Fetch HTTP ${response.status}`)
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new Error('Unexpected DeepSeek Fetch response')
  }
  const item = payload !== null && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
  const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : url
  const text = typeof item.content === 'string' ? item.content.trim() : ''
  if (!text) throw new Error('DeepSeek Fetch returned no readable content')
  return { url, title, text: text.slice(0, MAX_TEXT_CHARS) }
}

const fetchNative = (url: string, signal: AbortSignal): Promise<ReadUrlPage> => {
  const bridge = android
  const fetchPage = bridge?.fetchWebPage
  if (!fetchPage) throw new Error('Native page reader unavailable')
  return new Promise<ReadUrlPage>((resolve, reject) => {
    const id = fetchPage(url)
    if (!id) { reject(new Error('Unable to start page reader')); return }
    const cleanup = () => {
      window.removeEventListener('android-web-page', onPage)
      signal.removeEventListener('abort', onAbort)
    }
    const onAbort = () => { cleanup(); reject(signal.reason) }
    const onPage = (event: Event) => {
      const detail = (event as CustomEvent<NativePageEvent>).detail
      if (detail.id !== id) return
      cleanup()
      if (!detail.ok || typeof detail.body !== 'string') {
        reject(new Error(detail.error || `HTTP ${detail.status ?? 0}`)); return
      }
      const contentType = detail.contentType?.toLowerCase() ?? ''
      if (contentType.includes('html') || contentType.includes('xml')) {
        resolve(extractReadable(detail.body, detail.url || url))
      } else {
        resolve({ url: detail.url || url, title: url, text: detail.body.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_CHARS) })
      }
    }
    window.addEventListener('android-web-page', onPage)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * 读取公网网页并抽取正文。
 *
 * 抓取降级顺序：原生桥（鸿蒙，更快且不消耗 DeepSeek 额度）→ DeepSeek Fetch
 * → 浏览器 fetch。原设计是「有 DeepSeek Key 就优先用 DeepSeek Fetch」，这里
 * 只在 android 桥可用时把它排在第二位；桌面浏览器与桥不可用时行为不变，
 * DeepSeek 官方路径仍可用。原生失败时继续走原有降级链，不直接抛错。
 */
export const readUrlPage = async (
  value: string,
  apiKey: string,
  signal: AbortSignal
): Promise<ReadUrlPage> => {
  const url = normalizeReadableUrl(value)
  if (!url) throw new Error('Only public HTTP/HTTPS URLs can be read')
  signal.throwIfAborted()
  let nativeError: unknown
  if (android?.fetchWebPage) {
    try {
      return await fetchNative(url, signal)
    } catch (error) {
      if (signal.aborted) throw error
      nativeError = error
    }
  }
  let deepSeekError: unknown
  if (apiKey.trim()) {
    try {
      return await fetchDeepSeek(url, apiKey, signal)
    } catch (error) {
      if (signal.aborted) throw error
      deepSeekError = error
    }
  }
  // 两条通道都失败时，优先报告 DeepSeek 的错误：它是多数用户配置的主路径，
  // 报错文案更贴近实际原因（原生抓取失败多为 ArkWeb 侧限制）。
  if (deepSeekError) throw deepSeekError
  if (nativeError) throw nativeError
  const response = await fetch(url, {
    method: 'GET', credentials: 'omit', redirect: 'follow', signal,
    headers: { Accept: 'text/html,application/xhtml+xml,text/plain;q=0.8' },
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const contentType = response.headers.get('Content-Type') ?? ''
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Unable to read page body')
  const decoder = new TextDecoder()
  let body = ''
  let bytes = 0
  try {
    while (bytes < MAX_HTML_BYTES) {
      const { done, value: chunk } = await reader.read()
      if (done) break
      bytes += chunk.byteLength
      body += decoder.decode(chunk, { stream: true })
    }
  } finally {
    reader.cancel().catch(() => {})
  }
  body += decoder.decode()
  if (contentType.includes('html') || contentType.includes('xml')) return extractReadable(body, url)
  return { url, title: url, text: body.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_CHARS) }
}
