import { android } from '../../app/android.js'

/**
 * 拉取服务商模型列表（参考 kimi-code 的 provider-models）：
 * - 按多种候选地址依次尝试（/v1/models、版本段结尾直接 /models、剥离兼容后缀）
 * - 解析 data[] / models[]，字段取 slug ?? id ?? name，去掉 models/ 前缀、去重排序
 * - 401/403 → 鉴权失败；404/405 → 换下一个候选；其它状态直接报错
 * - 错误文本里对 API Key 脱敏
 */

const KNOWN_COMPAT_SUFFIXES = [
  '/api/claudecode',
  '/api/anthropic',
  '/apps/anthropic',
  '/api/coding',
  '/claudecode',
  '/anthropic',
  '/step_plan',
  '/coding',
  '/claude',
] as const

const endsWithVersionSegment = (url: string): boolean => /\/v\d+$/i.test(url)

const stripCompatSuffix = (baseUrl: string): string | null => {
  for (const suffix of KNOWN_COMPAT_SUFFIXES) {
    if (baseUrl.endsWith(suffix)) {
      return baseUrl.slice(0, baseUrl.length - suffix.length)
    }
  }
  return null
}

/** 接口地址（…/chat/completions 等）→ 用来拼 /models 候选的 base */
export const modelsBaseFromEndpoint = (endpoint: string): string =>
  endpoint.trim().replace(/\/(?:chat\/completions|responses|messages)\/?$/i, '')

/** 按候选顺序生成 GET /models 地址 */
export const buildModelsUrlCandidates = (baseUrl: string): string[] => {
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  if (trimmed === '' || !/^https?:\/\//i.test(trimmed)) {
    return []
  }
  const candidates: string[] = []
  if (endsWithVersionSegment(trimmed)) {
    candidates.push(`${trimmed}/models`)
    if (!/\/v1$/i.test(trimmed)) {
      candidates.push(`${trimmed}/v1/models`)
    }
  } else {
    candidates.push(`${trimmed}/v1/models`)
    candidates.push(`${trimmed}/models`)
  }
  const stripped = stripCompatSuffix(trimmed)
  if (stripped !== null) {
    const root = stripped.replace(/\/+$/, '')
    if (root !== '' && root.includes('://')) {
      candidates.push(`${root}/v1/models`)
      candidates.push(`${root}/models`)
    }
  }
  return [...new Set(candidates)]
}

/** 解析 GET /models 的响应体：data[] 或 models[]，条目取 slug ?? id ?? name */
export const parseModelsBody = (body: string): string[] => {
  try {
    const value = JSON.parse(body) as { data?: unknown; models?: unknown }
    const entries = Array.isArray(value.data)
      ? value.data
      : Array.isArray(value.models)
        ? value.models
        : null
    if (!entries) {
      return []
    }
    const seen = new Set<string>()
    const ids: string[] = []
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') {
        continue
      }
      const record = entry as Record<string, unknown>
      const raw = record.slug ?? record.id ?? record.name
      if (typeof raw !== 'string') {
        continue
      }
      const id = raw.replace(/^models\//, '').trim()
      if (!id || seen.has(id)) {
        continue
      }
      seen.add(id)
      ids.push(id)
    }
    return ids.sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}

/** 把错误文本里的 API Key 与常见密钥参数替换成 [REDACTED] */
export const redactApiKey = (text: string, apiKey?: string): string => {
  let out = text
  const key = apiKey?.trim()
  if (key && key.length >= 4) {
    out = out.split(key).join('[REDACTED]')
  }
  out = out.replace(/((?:api[_-]?key|access[_-]?token|secret|authorization)["'\s:=]+)([^\s"',&]{4,})/gi, '$1[REDACTED]')
  return out
}

type RawResponse = {
  ok: boolean
  status: number
  body: string
  message: string
}

type TestEvent = {
  id: string
  ok: boolean
  status?: number
  message?: string
  body?: string
}

const nativeGet = (url: string, apiKey: string, timeoutMs: number): Promise<RawResponse> =>
  new Promise((resolve) => {
    const device = android
    if (!device?.testExternalApi) {
      resolve({ ok: false, status: 0, body: '', message: 'native unavailable' })
      return
    }
    const id = device.testExternalApi(url, apiKey)
    if (!id) {
      resolve({ ok: false, status: 0, body: '', message: 'native unavailable' })
      return
    }
    let settled = false
    const finish = (response: RawResponse) => {
      if (settled) {
        return
      }
      settled = true
      window.removeEventListener('android-external-api-test', onResult)
      window.clearTimeout(timer)
      resolve(response)
    }
    const onResult = (event: Event) => {
      try {
        const detail = JSON.parse((event as CustomEvent<string>).detail) as TestEvent
        if (detail.id !== id) {
          return
        }
        finish({
          ok: detail.ok,
          status: detail.status ?? 0,
          body: detail.body ?? '',
          message: detail.message ?? '',
        })
      } catch (error) {
        finish({
          ok: false,
          status: 0,
          body: '',
          message: error instanceof Error ? error.message : String(error),
        })
      }
    }
    const timer = window.setTimeout(
      () => finish({ ok: false, status: 0, body: '', message: 'timeout' }),
      timeoutMs
    )
    window.addEventListener('android-external-api-test', onResult)
  })

const directGet = async (url: string, apiKey: string, timeoutMs: number): Promise<RawResponse> => {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${apiKey}` },
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal,
    })
    const body = await response.text()
    return {
      ok: response.ok,
      status: response.status,
      body,
      message: response.ok ? '' : body.slice(0, 300),
    }
  } catch (error) {
    const aborted = controller.signal.aborted
    return {
      ok: false,
      status: 0,
      body: '',
      message: aborted ? 'timeout' : error instanceof Error ? error.message : String(error),
    }
  } finally {
    window.clearTimeout(timer)
  }
}

const requestModels = (url: string, apiKey: string, timeoutMs: number): Promise<RawResponse> =>
  android?.testExternalApi
    ? nativeGet(url, apiKey, timeoutMs)
    : directGet(url, apiKey, timeoutMs)

/** GET 任意地址（带 Bearer 令牌）：自定义 registry 的 api.json 用 */
export const fetchWithBearer = (url: string, token: string, timeoutMs = 20_000): Promise<RawResponse> =>
  requestModels(url, token, timeoutMs)

export type ModelsFetchFailure = 'auth' | 'http' | 'network' | 'parse'

export type ModelsFetchResult =
  | { ok: true; url: string; status: number; models: string[] }
  | { ok: false; error: ModelsFetchFailure; status: number; message: string }

/**
 * 依次尝试候选地址拉模型列表。
 * - 401/403 立即返回 auth 错误（不再试别的地址，避免无谓请求）
 * - 404/405 继续试下一个候选；其它失败直接返回
 * - 全部候选都是 404 → 返回最后一次失败
 */
export const fetchModelList = async (
  baseUrl: string,
  apiKey: string,
  timeoutMs = 20_000
): Promise<ModelsFetchResult> => {
  const candidates = buildModelsUrlCandidates(baseUrl)
  if (candidates.length === 0) {
    return { ok: false, error: 'parse', status: 0, message: 'invalid base url' }
  }
  let last: ModelsFetchResult = {
    ok: false,
    error: 'network',
    status: 0,
    message: 'no candidate',
  }
  for (const url of candidates) {
    const response = await requestModels(url, apiKey, timeoutMs)
    if (response.ok) {
      return { ok: true, url, status: response.status, models: parseModelsBody(response.body) }
    }
    const status = response.status
    if (status === 401 || status === 403) {
      return {
        ok: false,
        error: 'auth',
        status,
        message: redactApiKey(response.message, apiKey),
      }
    }
    if (status === 404 || status === 405) {
      last = {
        ok: false,
        error: 'http',
        status,
        message: redactApiKey(response.message, apiKey),
      }
      continue
    }
    if (status === 0) {
      return {
        ok: false,
        error: 'network',
        status,
        message: redactApiKey(response.message, apiKey),
      }
    }
    return {
      ok: false,
      error: 'http',
      status,
      message: redactApiKey(response.message, apiKey),
    }
  }
  return last
}
