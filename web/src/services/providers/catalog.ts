import { openDB, type IDBPDatabase } from 'idb'

/**
 * models.dev 供应商目录（内置精简快照 + 联网刷新）。
 *
 * 目录用于「添加服务商」时挑选供应商与模型：上下文长度、能力（thinking /
 * tool_call / 图片输入）与价格都从目录带出。内置快照随包发布，离线可用；
 * 点「刷新目录」会拉 models.dev 最新数据并缓存到 IndexedDB。
 *
 * 快照用紧凑数组表示（HAP 内 resfile 不压缩，体积要控住）：
 *   provider: [name, api|0, npm|0, models]
 *   model:    [context, name|0, output|0, flags, [cost...]?]
 *     flags: bit0 reasoning / bit1 tool_call / bit2 vision
 *     cost:  [input, output, reasoning, cache_read, cache_write]（缺省 null）
 */

export const CATALOG_URL = 'https://models.dev/api.json'

export type CatalogCost = {
  input?: number
  output?: number
  reasoning?: number
  cache_read?: number
  cache_write?: number
}

export type CatalogModel = {
  id: string
  name: string
  context: number
  output?: number
  reasoning: boolean
  tools: boolean
  vision: boolean
  cost?: CatalogCost
}

export type CatalogProvider = {
  id: string
  name: string
  /** 默认 base URL（可能是空串：目录没有提供端点） */
  api: string
  /** models.dev 的 npm 包名，用来推断协议（anthropic / openai / google…） */
  npm: string
  models: CatalogModel[]
}

export type ProviderCatalog = {
  updatedAt: string
  source: 'built-in' | 'remote'
  providers: CatalogProvider[]
}

const COST_KEYS = ['input', 'output', 'reasoning', 'cache_read', 'cache_write'] as const

const numberOrUndefined = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

const normalizeCost = (value: unknown): CatalogCost | undefined => {
  if (!Array.isArray(value)) {
    return undefined
  }
  const cost: CatalogCost = {}
  COST_KEYS.forEach((key, index) => {
    const parsed = numberOrUndefined(value[index])
    if (parsed !== undefined) {
      cost[key] = parsed
    }
  })
  return Object.keys(cost).length > 0 ? cost : undefined
}

/** 把内置快照 / 缓存的紧凑结构规整成 CatalogProvider[] */
export const normalizeCatalog = (
  value: unknown,
  source: ProviderCatalog['source']
): ProviderCatalog => {
  const raw = (value ?? {}) as { updatedAt?: unknown; providers?: unknown }
  const updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : ''
  const providerMap =
    raw.providers && typeof raw.providers === 'object'
      ? (raw.providers as Record<string, unknown>)
      : {}
  const providers: CatalogProvider[] = []
  for (const [key, providerValue] of Object.entries(providerMap)) {
    if (!Array.isArray(providerValue)) {
      continue
    }
    const name = typeof providerValue[0] === 'string' && providerValue[0] ? providerValue[0] : key
    const api = typeof providerValue[1] === 'string' ? providerValue[1] : ''
    const npm = typeof providerValue[2] === 'string' ? providerValue[2] : ''
    const modelMap = providerValue[3]
    if (!modelMap || typeof modelMap !== 'object') {
      continue
    }
    const models: CatalogModel[] = []
    for (const [modelId, modelValue] of Object.entries(modelMap as Record<string, unknown>)) {
      if (!Array.isArray(modelValue)) {
        continue
      }
      const context = numberOrUndefined(modelValue[0]) ?? 0
      if (context <= 0) {
        continue
      }
      const nameValue = modelValue[1]
      const outputValue = numberOrUndefined(modelValue[2]) ?? 0
      const flags = numberOrUndefined(modelValue[3]) ?? 0
      const model: CatalogModel = {
        id: modelId,
        name: typeof nameValue === 'string' && nameValue ? nameValue : modelId,
        context,
        reasoning: (flags & 1) !== 0,
        tools: (flags & 2) !== 0,
        vision: (flags & 4) !== 0,
      }
      if (outputValue > 0) {
        model.output = outputValue
      }
      const cost = normalizeCost(modelValue[4])
      if (cost) {
        model.cost = cost
      }
      models.push(model)
    }
    if (models.length === 0) {
      continue
    }
    providers.push({ id: key, name, api, npm, models })
  }
  providers.sort((a, b) => a.name.localeCompare(b.name))
  return { updatedAt, source, providers }
}

let builtIn: ProviderCatalog | null = null
let builtInLoading: Promise<ProviderCatalog> | null = null

/**
 * 内置快照（随包发布，离线可用）。
 * 用动态 import 让约 0.9MB 的目录数据进异步 chunk，不占主包、不拖启动。
 */
const loadBuiltInCatalog = (): Promise<ProviderCatalog> => {
  if (builtIn) {
    return Promise.resolve(builtIn)
  }
  builtInLoading ??= import('../../data/modelsDevCatalog.js').then((module) => {
    let parsed: unknown = null
    try {
      parsed = JSON.parse(module.MODELS_DEV_CATALOG_JSON) as unknown
    } catch {
      parsed = null
    }
    builtIn = normalizeCatalog(parsed, 'built-in')
    return builtIn
  })
  return builtInLoading
}

// ---------- 本地缓存（IndexedDB） ----------

const CACHE_DB = 'dsreplica-provider-catalog'
const CACHE_STORE = 'kv'
const CACHE_KEY = 'models-dev'

let cacheDb: Promise<IDBPDatabase> | null = null

const openCacheDb = () => {
  cacheDb ??= openDB(CACHE_DB, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(CACHE_STORE)) {
        db.createObjectStore(CACHE_STORE)
      }
    },
  })
  return cacheDb
}

const readCache = async (): Promise<ProviderCatalog | null> => {
  try {
    const db = await openCacheDb()
    const raw = (await db.get(CACHE_STORE, CACHE_KEY)) as unknown
    if (!raw) {
      return null
    }
    const catalog = normalizeCatalog(raw, 'remote')
    return catalog.providers.length > 0 ? catalog : null
  } catch {
    return null
  }
}

const writeCache = async (catalog: ProviderCatalog) => {
  try {
    const db = await openCacheDb()
    await db.put(
      CACHE_STORE,
      { updatedAt: catalog.updatedAt, providers: toCompactProviders(catalog) },
      CACHE_KEY
    )
  } catch {
    // 缓存失败不影响使用（下次仍可用内置快照）
  }
}

/** 把规整后的目录转回紧凑结构，存入缓存 / 供 normalizeCatalog 复用 */
const toCompactProviders = (catalog: ProviderCatalog): Record<string, unknown[]> => {
  const providers: Record<string, unknown[]> = {}
  for (const provider of catalog.providers) {
    const models: Record<string, unknown[]> = {}
    for (const model of provider.models) {
      const flags =
        (model.reasoning ? 1 : 0) | (model.tools ? 2 : 0) | (model.vision ? 4 : 0)
      const entry: unknown[] = [
        model.context,
        model.name !== model.id ? model.name : 0,
        model.output ?? 0,
        flags,
      ]
      if (model.cost) {
        entry.push(COST_KEYS.map((key) => model.cost?.[key] ?? null))
      }
      models[model.id] = entry
    }
    providers[provider.id] = [provider.name, provider.api || 0, provider.npm || 0, models]
  }
  return providers
}

// ---------- 读取 / 刷新 ----------

/**
 * 把 models.dev 原始 api.json 裁剪成内置快照同构的紧凑结构。
 * 规则与 scripts/update-models-dev-catalog.mjs 一致：只留用得到的字段，
 * 丢弃没有上下文长度、非文本输出、embedding 类模型。
 */
export const trimModelsDevCatalog = (value: unknown): { updatedAt: string; providers: Record<string, unknown[]> } => {
  const raw = (value ?? {}) as Record<string, unknown>
  const providers: Record<string, unknown[]> = {}
  for (const [providerId, provider] of Object.entries(raw)) {
    if (!provider || typeof provider !== 'object') {
      continue
    }
    const entry = provider as Record<string, unknown>
    const rawModels =
      entry.models && typeof entry.models === 'object'
        ? (entry.models as Record<string, unknown>)
        : {}
    const models: Record<string, unknown[]> = {}
    for (const [modelId, modelValue] of Object.entries(rawModels)) {
      if (!modelValue || typeof modelValue !== 'object') {
        continue
      }
      const model = modelValue as Record<string, unknown>
      const limit = (model.limit ?? {}) as Record<string, unknown>
      const context = numberOrUndefined(limit.context) ?? 0
      if (context <= 0) {
        continue
      }
      const haystack = `${modelId} ${typeof model.family === 'string' ? model.family : ''} ${
        typeof model.name === 'string' ? model.name : ''
      }`.toLowerCase()
      if (haystack.includes('embedding') || haystack.includes('embed')) {
        continue
      }
      const modalities = (model.modalities ?? {}) as { input?: unknown; output?: unknown }
      if (
        Array.isArray(modalities.output) &&
        modalities.output.length > 0 &&
        !modalities.output.includes('text')
      ) {
        continue
      }
      const vision = Array.isArray(modalities.input) && modalities.input.includes('image')
      const flags =
        (model.reasoning === true ? 1 : 0) | (model.tool_call === true ? 2 : 0) | (vision ? 4 : 0)
      const compact: unknown[] = [
        context,
        typeof model.name === 'string' && model.name !== modelId ? model.name : 0,
        numberOrUndefined(limit.output) ?? 0,
        flags,
      ]
      if (model.cost && typeof model.cost === 'object') {
        const source = model.cost as Record<string, unknown>
        const cost = COST_KEYS.map((key) => numberOrUndefined(source[key]) ?? null)
        if (cost.some((costValue) => costValue !== null)) {
          compact.push(cost)
        }
      }
      models[modelId] = compact
    }
    if (Object.keys(models).length === 0) {
      continue
    }
    providers[providerId] = [
      typeof entry.name === 'string' && entry.name ? entry.name : providerId,
      typeof entry.api === 'string' && entry.api ? entry.api : 0,
      typeof entry.npm === 'string' && entry.npm ? entry.npm : 0,
      models,
    ]
  }
  return { updatedAt: new Date().toISOString().slice(0, 10), providers }
}

let current: ProviderCatalog | null = null

/** 当前目录：有联网刷新过的缓存就用缓存，否则用内置快照 */
export const loadCatalog = async (): Promise<ProviderCatalog> => {
  if (current) {
    return current
  }
  const cached = await readCache()
  current = cached ?? (await loadBuiltInCatalog())
  return current
}

/** 拉取 models.dev 最新目录并写入缓存 */
export const refreshCatalog = async (signal?: AbortSignal): Promise<ProviderCatalog> => {
  const response = await fetch(CATALOG_URL, {
    headers: { Accept: 'application/json' },
    credentials: 'omit',
    signal,
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }
  const raw = (await response.json()) as unknown
  const catalog = normalizeCatalog(trimModelsDevCatalog(raw), 'remote')
  if (catalog.providers.length === 0) {
    throw new Error('empty catalog')
  }
  current = catalog
  await writeCache(catalog)
  return catalog
}

export type CatalogModelLimits = { contextWindow?: number; maxOutputTokens?: number }

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
}

const limitsCache = new Map<string, CatalogModelLimits | null>()

/**
 * 旧配置没有保存模型上限时，从 models.dev 目录按接口主机 + 模型 ID 补回上下文/输出上限。
 * 优先同主机的服务商（如 opencode.ai / api.longcat.chat），没有再退回同名模型。
 * 任何失败返回 null，不影响对话。
 */
export const lookupModelLimits = async (
  endpoint: string,
  apiModelId: string
): Promise<CatalogModelLimits | null> => {
  const id = apiModelId.trim().toLowerCase()
  if (!id) {
    return null
  }
  const host = hostOf(endpoint)
  const key = `${host}|${id}`
  if (limitsCache.has(key)) {
    return limitsCache.get(key) ?? null
  }
  try {
    const catalog = await loadCatalog()
    const sameHost = host ? catalog.providers.filter((item) => hostOf(item.api) === host) : []
    const ordered = [...sameHost, ...catalog.providers.filter((item) => !sameHost.includes(item))]
    // 有些网关模型名带前缀（deepseek/deepseek-v4.1-flash），目录里是裸 ID；两种都比对
    const candidates = new Set([id, id.split('/').filter(Boolean).pop() ?? id])
    for (const provider of ordered) {
      const model = provider.models.find((item) => candidates.has(item.id.toLowerCase()))
      if (!model) {
        continue
      }
      const contextWindow = model.context > 0 ? model.context : undefined
      const maxOutputTokens = model.output && model.output > 0 ? model.output : undefined
      if (!contextWindow && !maxOutputTokens) {
        continue
      }
      const limits: CatalogModelLimits = {
        ...(contextWindow ? { contextWindow } : {}),
        ...(maxOutputTokens ? { maxOutputTokens } : {}),
      }
      limitsCache.set(key, limits)
      return limits
    }
  } catch {
    // 目录加载失败按未知上限处理
  }
  // 没找到不写入缓存：用户之后联网刷新目录或重新添加服务商后还能再查
  return null
}
