import { http } from '@kit.NetworkKit'
import { util } from '@kit.ArkTS'
import { BusinessError } from '@kit.BasicServicesKit'
import { BridgeHost } from './BridgeHost'
import { StorageService } from './StorageService'

interface StoredProvider {
  id?: string
  endpoint?: string
  apiKey?: string
}

interface StoredChatConfig {
  version?: number
  apiKey?: string
  providers?: StoredProvider[]
}

interface HeaderInfo {
  status: number
  mime: string
}

interface ChatEvent {
  id: string
  type: string
  status?: number
  mime?: string
  bytes?: string
  message?: string
  /**
   * 错误对应的 HTTP 状态码（仅 type=error 时有意义）。
   * 不传时 Web 侧只能按网络错误处理，401/429 会被显示成「网络异常」。
   */
  code?: number
}

interface RequestHeaders {
  'Content-Type': string
  'Accept': string
  'anthropic-version'?: string
  'x-api-key'?: string
  'Authorization'?: string
  'User-Agent'?: string
  'x-opencode-session'?: string
}

interface TestEvent {
  id: string
  ok: boolean
  status: number
  message: string
  body: string
}

interface PageEvent {
  id: string
  ok: boolean
  url: string
  status: number
  contentType: string
  body: string
  error: string
}

class PendingChat {
  readonly id: string
  readonly request: http.HttpRequest
  headersSent: boolean = false
  ended: boolean = false
  cancelled: boolean = false
  status: number = 0
  mime: string = 'text/event-stream'
  startedAt: number = Date.now()
  firstDataLogged: boolean = false

  constructor(id: string, request: http.HttpRequest) {
    this.id = id
    this.request = request
  }
}

/**
 * 自定义聊天接口的原生 SSE 转发。
 *
 * Web 层已有 beginChatRequest / android-custom-chat 协议；这里补上鸿蒙侧
 * 真正的流式 HTTP 实现。走原生可以绕开 file:// 的 CORS、拿到真实 HTTP
 * 状态码，并让 API Key 只存在于原生 preferences 中。
 */
export class ChatProxyService {
  /** 单次 fetchWebPage 交给 Web 的最大字符数：Web 侧正文上限 1.2 万字，留余量 */
  private static readonly MAX_PAGE_CHARS: number = 400 * 1024
  /** OpenCode Go 要求客户端用自己的 User-Agent 标识（不能用通用 HTTP 库名） */
  private static readonly USER_AGENT: string = 'DeepSeekRe-HarmonyOS/1.0.74'
  private static readonly DEFAULT_OPENCODE_SESSION: string = 'dsr-harmony-default'
  private readonly host: BridgeHost
  private readonly storage: StorageService
  private readonly requests: Map<string, PendingChat> = new Map<string, PendingChat>()
  private readonly tests: Map<string, http.HttpRequest> = new Map<string, http.HttpRequest>()
  private readonly readers: Map<string, http.HttpRequest> = new Map<string, http.HttpRequest>()
  private sequence: number = 0

  constructor(host: BridgeHost, storage: StorageService) {
    this.host = host
    this.storage = storage
  }

  private configApiKey(providerId?: string, endpoint?: string): string {
    try {
      const raw = this.storage.readChatConfig()
      if (raw === null) {
        return ''
      }
      const config = JSON.parse(raw) as StoredChatConfig
      // v1.0.52 起保存的是 Provider/Model 目录；API Key 在 provider 级别。
      if (Array.isArray(config.providers)) {
        let selected: StoredProvider | undefined = undefined
        for (const provider of config.providers) {
          if (providerId !== undefined && providerId !== '' && provider.id === providerId) {
            selected = provider
            break
          }
          if (
            selected === undefined &&
            endpoint !== undefined &&
            provider.endpoint === endpoint
          ) {
            selected = provider
          }
        }
        if (selected === undefined) {
          // providerId 明确给出却找不到对应服务商时，绝不能回退到 providers[0]：
          // 那会把 A 服务商的 API Key 发到 B 的 endpoint。返回空串让请求按未鉴权
          // 处理（401），比跨服务商串用密钥安全得多。
          return ''
        }
        return typeof selected.apiKey === 'string' ? selected.apiKey : ''
      }
      // v1.0.51 及更早的单模型配置。
      return typeof config.apiKey === 'string' ? config.apiKey : ''
    } catch (err) {
      console.error(`read external api key failed: ${JSON.stringify(err)}`)
      return ''
    }
  }

  private emitChat(entry: PendingChat, event: ChatEvent): void {
    if (entry.cancelled || !this.requests.has(entry.id)) {
      return
    }
    this.host.dispatchJsonEvent('android-custom-chat', JSON.stringify(event))
  }

  private flushHeaders(entry: PendingChat, status: number, mime: string): void {
    if (entry.headersSent || entry.cancelled) {
      return
    }
    entry.headersSent = true
    entry.status = status
    entry.mime = mime
    this.emitChat(entry, {
      id: entry.id,
      type: 'headers',
      status: status,
      mime: mime
    })
  }

  /**
   * 每个网络分块单独投递给 Web。
   *
   * 这里刻意不做合并：曾试过 8KB/40ms 合并，结果一次回复的十几个 delta
   * 被攒成一批送达，界面就是「一口气刷出一整段」，反而失去逐字观感。
   * 逐块投递时 Web 侧由 useThrottleMarkdownRender 按渲染耗时节流，
   * 不会因为分块多而掉帧。
   */
  private emitData(entry: PendingChat, data: ArrayBuffer): void {
    if (entry.cancelled) {
      return
    }
    try {
      const bytes = new util.Base64Helper().encodeToStringSync(new Uint8Array(data))
      this.emitChat(entry, { id: entry.id, type: 'data', bytes: bytes })
    } catch (err) {
      console.error(`encode chat chunk failed: ${JSON.stringify(err)}`)
      this.fail(entry, JSON.stringify(err))
    }
  }

  /**
   * 从 HttpResponse.header 中取真实的 content-type。
   * 之前 fetchWebPage 硬编码 'text/html'，纯文本/JSON 页面会被 Web 侧当成
   * HTML 交给 DOMParser 抽取，正文结果错误。
   */
  private static headerContentType(header: Object): string {
    try {
      const text = JSON.stringify(header)
      const match = /"content-type"\s*:\s*"([^"]+)"/i.exec(text)
      if (match !== null && match.length > 1) {
        return match[1]
      }
    } catch (err) {
      console.warn(`parse page content-type failed: ${JSON.stringify(err)}`)
    }
    return ''
  }

  /** 判断地址是否属于 OpenCode Go（opencode.ai 及其子域） */
  private static isOpenCodeEndpoint(endpoint: string): boolean {
    const match = /^https?:\/\/([^/?#]+)/i.exec(endpoint)
    if (match === null || match.length < 2) {
      return false
    }
    let host = match[1].toLowerCase()
    const at = host.lastIndexOf('@')
    if (at >= 0) {
      host = host.substring(at + 1)
    }
    const colon = host.indexOf(':')
    if (colon >= 0) {
      host = host.substring(0, colon)
    }
    return host === 'opencode.ai' || host.endsWith('.opencode.ai')
  }

  private parseHeaders(headers: Object): HeaderInfo {
    let status = 0
    let mime = 'text/event-stream'
    try {
      const text = JSON.stringify(headers)
      const statusMatch = /HTTP\/\d(?:\.\d)?\s+(\d{3})/i.exec(text)
      if (statusMatch !== null && statusMatch.length > 1) {
        status = Number(statusMatch[1])
      }
      const mimeMatch = /"content-type"\s*:\s*"([^"]+)"/i.exec(text)
      if (mimeMatch !== null && mimeMatch.length > 1) {
        mime = mimeMatch[1]
      }
    } catch (err) {
      console.warn(`parse chat headers failed: ${JSON.stringify(err)}`)
    }
    return { status: status, mime: mime }
  }

  private cleanup(entry: PendingChat): void {
    try {
      entry.request.off('headersReceive')
      entry.request.off('dataReceive')
      entry.request.off('dataEnd')
    } catch (err) {
      console.warn(`remove chat listeners failed: ${JSON.stringify(err)}`)
    }
    this.requests.delete(entry.id)
  }

  private finish(entry: PendingChat): void {
    if (entry.cancelled || entry.ended) {
      return
    }
    entry.ended = true
    if (!entry.headersSent) {
      this.flushHeaders(entry, entry.status > 0 ? entry.status : 200, entry.mime)
    }
    this.emitChat(entry, { id: entry.id, type: 'end' })
    this.cleanup(entry)
  }

  /**
   * 结束请求并上报错误。
   *
   * code 为服务端 HTTP 状态码：服务端已应答但状态码非 2xx 时必须带上，
   * 否则 Web 侧 headersReceived 仍为 false，会把 401/429/400 归类成
   * 网络错误，用户看到「网络异常」而不是真实原因。
   */
  private fail(entry: PendingChat, message: string = '', code: number = 0): void {
    if (entry.cancelled || entry.ended) {
      return
    }
    entry.ended = true
    if (!entry.headersSent && code > 0) {
      this.flushHeaders(entry, code, entry.mime)
    }
    const event: ChatEvent = { id: entry.id, type: 'error', message: message }
    if (code > 0) {
      event.code = code
    }
    this.emitChat(entry, event)
    this.cleanup(entry)
  }

  begin(
    endpoint: string,
    format: string,
    body: string,
    providerId?: string,
    sessionId?: string
  ): string | null {
    if (!/^https?:\/\//i.test(endpoint) || body.trim() === '') {
      return null
    }
    const apiKey = this.configApiKey(providerId, endpoint)
    const request = http.createHttp()
    const id = `chat-${Date.now()}-${++this.sequence}`
    const entry = new PendingChat(id, request)
    this.requests.set(id, entry)

    const openCode = ChatProxyService.isOpenCodeEndpoint(endpoint)
    const openCodeSession = sessionId !== undefined && sessionId !== ''
      ? sessionId
      : ChatProxyService.DEFAULT_OPENCODE_SESSION
    let headers: RequestHeaders
    if (format === 'messages') {
      if (openCode) {
        headers = {
          'Content-Type': 'application/json',
          'Accept': 'text/event-stream',
          'anthropic-version': '2023-06-01',
          'x-api-key': apiKey,
          'User-Agent': ChatProxyService.USER_AGENT,
          'x-opencode-session': openCodeSession
        }
      } else {
        headers = {
          'Content-Type': 'application/json',
          'Accept': 'text/event-stream',
          'anthropic-version': '2023-06-01',
          'x-api-key': apiKey,
          'User-Agent': ChatProxyService.USER_AGENT
        }
      }
    } else if (openCode) {
      headers = {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream',
        'Authorization': `Bearer ${apiKey}`,
        'User-Agent': ChatProxyService.USER_AGENT,
        'x-opencode-session': openCodeSession
      }
    } else {
      headers = {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream',
        'Authorization': `Bearer ${apiKey}`,
        'User-Agent': ChatProxyService.USER_AGENT
      }
    }
    const options: http.HttpRequestOptions = {
      method: http.RequestMethod.POST,
      header: headers,
      extraData: body,
      connectTimeout: 20000,
      readTimeout: 0,
      maxLimit: 32 * 1024 * 1024
    }

    request.on('headersReceive', (value: Object) => {
      if (entry.cancelled || entry.headersSent) {
        return
      }
      const info = this.parseHeaders(value)
      entry.mime = info.mime
      if (info.status > 0) {
        entry.status = info.status
      }
      // 不再等待 requestInStream 的 Promise 才放行 headers。该 Promise 在部分
      // 内核上可能直到完整响应结束才 resolve，会把所有 dataReceive 缓存到结尾。
      // headersReceive 已经到达时先按 200 放行，让 Web 立即开始消费流；
      // 若后续拿到非 2xx 的真实状态码，再通过 error 事件终止并带上 HTTP 状态。
      this.flushHeaders(entry, info.status > 0 ? info.status : 200, info.mime)
      console.info(`[ChatProxy] headers ${entry.id} +${Date.now() - entry.startedAt}ms status=${info.status}`)
    })
    request.on('dataReceive', (data: ArrayBuffer) => {
      if (entry.cancelled || entry.ended) {
        return
      }
      // 第一块数据到达时 headersReceive 尚未触发时，也要立刻放行 headers，
      // 否则 data 会全部堆在 Web 的 ReadableStream 里等到结尾才一起消费。
      if (!entry.headersSent) {
        this.flushHeaders(entry, entry.status > 0 ? entry.status : 200, entry.mime)
      }
      if (!entry.firstDataLogged) {
        entry.firstDataLogged = true
        console.info(`[ChatProxy] first data ${entry.id} +${Date.now() - entry.startedAt}ms len=${data.byteLength}`)
      }
      this.emitData(entry, data)
    })
    request.on('dataEnd', () => {
      console.info(`[ChatProxy] end ${entry.id} +${Date.now() - entry.startedAt}ms`)
      this.finish(entry)
    })
    request.requestInStream(endpoint, options)
      .then((status: number) => {
        console.info(`[ChatProxy] status ${entry.id} +${Date.now() - entry.startedAt}ms code=${status}`)
        entry.status = status
        if (!entry.headersSent) {
          this.flushHeaders(entry, status, entry.mime)
        } else if (status < 200 || status >= 300) {
          this.fail(entry, `HTTP ${status}`, status)
        }
      })
      .catch((err: BusinessError) => {
        if (entry.cancelled) {
          return
        }
        console.error(`chat proxy request failed: ${JSON.stringify(err)}`)
        // 传输层错误（对端重置、读流失败等）：只把可读原因交给 Web，完整诊断信息留在 hilog，
        // 不把整段 BusinessError JSON 显示到回答区；不传 code，Web 会按网络异常处理并自动重试。
        const reason = typeof err.message === 'string' && err.message !== ''
          ? err.message
          : 'Network request failed'
        const transportCode = typeof err.code === 'number' ? err.code : 0
        this.fail(
          entry,
          transportCode > 0 ? `${reason} (${transportCode})` : reason
        )
      })
    return id
  }

  cancel(id: string): void {
    const entry = this.requests.get(id)
    if (entry === undefined) {
      return
    }
    entry.cancelled = true
    try {
      entry.request.off('headersReceive')
      entry.request.off('dataReceive')
      entry.request.off('dataEnd')
      entry.request.destroy()
    } catch (err) {
      console.warn(`cancel chat request failed: ${JSON.stringify(err)}`)
    }
    this.requests.delete(id)
  }

  /** GET /models 连接测试；不经过 Web 的 CORS 限制。 */
  test(url: string, apiKey: string): string {
    if (!/^https?:\/\//i.test(url)) {
      return ''
    }
    const id = `test-${Date.now()}-${++this.sequence}`
    const request = http.createHttp()
    this.tests.set(id, request)
    const options: http.HttpRequestOptions = {
      method: http.RequestMethod.GET,
      header: {
        'Accept': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      expectDataType: http.HttpDataType.STRING,
      connectTimeout: 15000,
      readTimeout: 30000,
      maxLimit: 1024 * 1024
    }
    request.request(url, options)
      .then((response: http.HttpResponse) => {
        const status = Number(response.responseCode)
        const body = typeof response.result === 'string' ? response.result : ''
        const event: TestEvent = {
          id: id,
          ok: status >= 200 && status < 300,
          status: status,
          message: status >= 200 && status < 300 ? '' : body.substring(0, 500),
          body: body.substring(0, 64 * 1024)
        }
        this.host.dispatchEvent('android-external-api-test', JSON.stringify(event))
        this.tests.delete(id)
        request.destroy()
      })
      .catch((err: BusinessError) => {
        const event: TestEvent = {
          id: id,
          ok: false,
          status: 0,
          message: JSON.stringify(err),
          body: ''
        }
        this.host.dispatchEvent('android-external-api-test', JSON.stringify(event))
        this.tests.delete(id)
        request.destroy()
      })
    return id
  }

  /** GET 公网网页；由 Web 侧解析正文，并限制响应体大小。 */
  fetchWebPage(url: string): string {
    if (!/^https?:\/\//i.test(url)) {
      return ''
    }
    const id = `page-${Date.now()}-${++this.sequence}`
    const request = http.createHttp()
    this.readers.set(id, request)
    const options: http.HttpRequestOptions = {
      method: http.RequestMethod.GET,
      header: {
        'Accept': 'text/html,application/xhtml+xml,text/plain;q=0.8'
      },
      expectDataType: http.HttpDataType.STRING,
      connectTimeout: 15000,
      readTimeout: 30000,
      maxLimit: 2 * 1024 * 1024
    }
    request.request(url, options)
      .then((response: http.HttpResponse) => {
        const status = Number(response.responseCode)
        const rawBody = typeof response.result === 'string' ? response.result : ''
        // 网页正文在 Web 侧最多抽取 1.2 万字；这里截断再注入，避免把 2MB 的
        // 字符串 JSON 后拼进 runJavaScript 造成卡顿甚至 OOM。
        const body = rawBody.length > ChatProxyService.MAX_PAGE_CHARS
          ? rawBody.substring(0, ChatProxyService.MAX_PAGE_CHARS)
          : rawBody
        const contentType = ChatProxyService.headerContentType(response.header)
        const event: PageEvent = {
          id: id,
          ok: status >= 200 && status < 300,
          url: url,
          status: status,
          contentType: contentType === '' ? 'text/html' : contentType,
          body: body,
          error: status >= 200 && status < 300 ? '' : body.substring(0, 500)
        }
        this.host.dispatchEvent('android-web-page', JSON.stringify(event))
        this.readers.delete(id)
        request.destroy()
      })
      .catch((err: BusinessError) => {
        const event: PageEvent = {
          id: id,
          ok: false,
          url: url,
          status: 0,
          contentType: '',
          body: '',
          error: JSON.stringify(err)
        }
        this.host.dispatchEvent('android-web-page', JSON.stringify(event))
        this.readers.delete(id)
        request.destroy()
      })
    return id
  }

  release(): void {
    for (const id of Array.from(this.requests.keys())) {
      this.cancel(id)
    }
    for (const request of this.tests.values()) {
      try {
        request.destroy()
      } catch (err) {
        // 请求可能已经结束。
      }
    }
    this.tests.clear()
    for (const request of this.readers.values()) {
      try {
        request.destroy()
      } catch (err) {
        // 请求可能已经结束。
      }
    }
    this.readers.clear()
  }
}
