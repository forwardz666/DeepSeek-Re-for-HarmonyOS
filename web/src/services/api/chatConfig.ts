export const DEFAULT_CHAT_MODEL = 'deepseek-flash'
export const DEEPSEEK_PROVIDER_ID = 'deepseek'
export const EXTERNAL_PROVIDER_ID = 'external'

/** DeepSeek 服务端联网工具与自动标题目前仅支持 Flash，Pro 及映射到 Pro 的别名不支持。 */
export const supportsDeepSeekExtensions = (model: string): boolean => {
  const normalized = model.trim().toLowerCase()
  if (!normalized) {
    return true
  }
  return !/^deepseek-.*-pro(?:$|-)/.test(normalized) && !normalized.startsWith('claude-opus')
}

export const CHAT_API_FORMATS = {
  messages: 'Anthropic Messages',
  chat: 'OpenAI Chat Completions',
  responses: 'OpenAI Responses',
} as const

export type ChatApiFormat = keyof typeof CHAT_API_FORMATS

/** 外部 Provider 使用的客户端工具调用协议；目前只实现标准 OpenAI Responses。 */
export type ExternalToolProtocol =
  | 'none'
  | 'openai-responses'
  | 'openai-chat'
  | 'anthropic-messages'

/**
 * 单次请求实际使用的接口配置。
 * 外部 Provider 的 endpoint/key 由 Provider 提供，model/thinking 由 Model 提供。
 */
export type ChatConfig = {
  version: 1
  name: string
  model: string
  endpoint: string
  format: ChatApiFormat
  apiKey: string
  supportsThinking: boolean
  /** 外部服务商 ID；原生代理用它从最新 Provider 目录中取对应 API Key。 */
  providerId?: string
  /** 外部 Provider 的客户端工具调用协议。 */
  toolProtocol?: ExternalToolProtocol
}

/** 旧版单模型外部配置；只用于从 v1.0.50 及更早数据迁移。 */
export type ExternalApiConfig = ChatConfig

export type ChatModelCapabilities = {
  thinking: boolean
  vision: boolean
}

export type ChatProviderConfig = {
  id: string
  name: string
  kind: 'external'
  endpoint: string
  format: ChatApiFormat
  apiKey: string
  /** 该服务商是否支持由 App 执行的标准工具调用。 */
  toolProtocol: ExternalToolProtocol
}

export type ChatModelConfig = {
  id: string
  providerId: string
  apiModelId: string
  displayName: string
  enabled: boolean
  capabilities: ChatModelCapabilities
  /** models.dev 目录给出的上下文窗口（tokens）；手动添加或旧数据可能没有 */
  contextWindow?: number
  /** 模型最大输出 tokens（含思考与正文）；手动添加或旧数据可能没有 */
  maxOutputTokens?: number
}

/** DeepSeek 模型只持久化启用状态；模型与能力由 App 版本内置。 */
export type DeepSeekModelState = {
  id: string
  enabled: boolean
}

/** 持久化的外部 Provider / Model 目录；DeepSeek 模型只保存启用状态。 */
export type ChatCatalog = {
  version: 2
  providers: ChatProviderConfig[]
  models: ChatModelConfig[]
  deepseekModels: DeepSeekModelState[]
  /** DeepSeek Provider 下用户自行添加的模型；内置模型仍由 App 预设维护。 */
  deepseekCustomModels: ChatModelConfig[]
}

export type ChatTarget = {
  providerId: string
  modelId: string
}

export type ChatProviderKind = 'deepseek' | 'external'

export type ResolvedChatTarget = {
  target: ChatTarget
  providerId: string
  providerName: string
  providerKind: ChatProviderKind
  modelId: string
  modelName: string
  apiModelId: string
  apiConfig: ChatConfig
  capabilities: ChatModelCapabilities
  /** 外部模型在目录里的上下文窗口；DeepSeek 官方或未知模型不填，使用内置默认值 */
  contextWindow?: number
  /** 外部模型在目录里的最大输出 tokens；DeepSeek 官方或未知模型不填，使用内置默认值 */
  maxOutputTokens?: number
  /** 当前目标是否支持联网搜索工具。 */
  supportsSearch: boolean
  ready: boolean
}

export const CHAT_API_PATHS: Record<ChatApiFormat, string> = {
  messages: '/messages',
  chat: '/chat/completions',
  responses: '/responses',
}

/** 官方 DeepSeek 仍走 Anthropic Messages 兼容入口。 */
export const DEEPSEEK_CHAT_CONFIG: ChatConfig = {
  version: 1,
  name: 'DeepSeek',
  model: DEFAULT_CHAT_MODEL,
  endpoint: '',
  format: 'messages',
  apiKey: '',
  supportsThinking: true,
}

export const DEFAULT_CHAT_CONFIG: ChatConfig = {
  version: 1,
  name: '',
  model: '',
  endpoint: '',
  format: 'chat',
  apiKey: '',
  supportsThinking: false,
}

export const DEEPSEEK_MODELS: ChatModelConfig[] = [
  {
    id: 'deepseek-flash',
    providerId: DEEPSEEK_PROVIDER_ID,
    apiModelId: DEFAULT_CHAT_MODEL,
    displayName: DEFAULT_CHAT_MODEL,
    enabled: true,
    capabilities: { thinking: true, vision: true },
  },
]

export const DEEPSEEK_DEFAULT_TARGET: ChatTarget = {
  providerId: DEEPSEEK_PROVIDER_ID,
  modelId: DEEPSEEK_MODELS[0].id,
}

export const DEFAULT_CHAT_CATALOG: ChatCatalog = {
  version: 2,
  providers: [],
  models: [],
  deepseekModels: DEEPSEEK_MODELS.map((model) => ({ id: model.id, enabled: model.enabled })),
  deepseekCustomModels: [],
}

export const makeExternalModelId = (providerId: string, apiModelId: string): string => {
  const slug = apiModelId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56)
  return `${providerId}:${slug || 'model'}`
}

export const LONG_CAT_PROVIDER_TEMPLATE: ChatProviderConfig = {
  id: EXTERNAL_PROVIDER_ID,
  name: 'LongCat',
  kind: 'external',
  endpoint: 'https://api.longcat.chat/openai/v1/responses',
  format: 'responses',
  apiKey: '',
  toolProtocol: 'openai-responses',
}

export const LONG_CAT_MODEL_TEMPLATE: ChatModelConfig = {
  id: makeExternalModelId(EXTERNAL_PROVIDER_ID, 'LongCat-2.5'),
  providerId: EXTERNAL_PROVIDER_ID,
  apiModelId: 'LongCat-2.5',
  displayName: 'LongCat-2.5',
  enabled: true,
  capabilities: { thinking: true, vision: true },
}

/** 旧版单模型配置，仅用于迁移和兼容旧测试。 */
export const LONG_CAT_TEMPLATE: ExternalApiConfig = {
  version: 1,
  name: LONG_CAT_PROVIDER_TEMPLATE.name,
  model: LONG_CAT_MODEL_TEMPLATE.apiModelId,
  endpoint: LONG_CAT_PROVIDER_TEMPLATE.endpoint,
  format: LONG_CAT_PROVIDER_TEMPLATE.format,
  apiKey: '',
  supportsThinking: LONG_CAT_MODEL_TEMPLATE.capabilities.thinking,
}

/** 只接受不含用户名、密码和 fragment 的 HTTP(S) 地址。 */
export const parseChatEndpoint = (value: string): string | null => {
  if (!/^https?:\/\//i.test(value.trim())) {
    return null
  }
  try {
    const url = new URL(value.trim())
    if (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      !url.username &&
      !url.password &&
      !url.href.includes('#')
    ) {
      return url.href
    }
  } catch {
    // 无效地址由设置表单提示。
  }
  return null
}

export const isExternalApiConfigured = (config: ChatConfig): boolean =>
  config.version === 1 &&
  config.name.trim() !== '' &&
  config.model.trim() !== '' &&
  parseChatEndpoint(config.endpoint) !== null

export const isExternalApiReady = (config: ChatConfig): boolean =>
  isExternalApiConfigured(config) && config.apiKey.trim() !== ''

/**
 * 把「只填了 base URL」的接口地址补全为具体请求地址。
 *
 * 部分服务商（如 OpenCode Go）文档给的 Base URL 是 `.../openai/v1`，
 * 请求时要接 `/chat/completions`（Responses/Messages 同理）。已填完整
 * 接口地址或路径不是 `/v1` 结尾时保持原样，避免误改自定义路径。
 */
export const resolveChatEndpoint = (endpoint: string, format: ChatApiFormat): string => {
  try {
    const url = new URL(endpoint)
    const path = trimTrailingSlash(url.pathname)
    if (/\/(?:chat\/completions|responses|messages)$/i.test(path)) {
      return endpoint
    }
    if (!/\/v1$/i.test(path)) {
      return endpoint
    }
    const suffix =
      format === 'chat' ? '/chat/completions' : format === 'responses' ? '/responses' : '/messages'
    url.pathname = `${path}${suffix}`
    return url.toString()
  } catch {
    return endpoint
  }
}

/** 推导 GET /models 时剥离的接口路径后缀，大小写不敏感。 */
const CHAT_ENDPOINT_SUFFIX = /\/(?:chat\/completions|responses|messages)$/i

/** 去掉末尾斜杠；根路径返回空串，便于拼接时不产生双斜杠。 */
const trimTrailingSlash = (path: string): string => path.replace(/\/+$/, '')

/**
 * 从 Chat Completions / Responses / Messages 地址推导 GET /models 地址。
 *
 * - 接口地址（…/chat/completions、…/responses、…/messages）→ 换成 …/models
 * - base URL（如 https://openrouter.ai/api/v1、https://api.xxx.com/v1）→ 追加 /models
 * - 已以 /models 结尾 → 原样返回
 * - query 参数保留：部分网关把鉴权或租户信息放在 query 上，清空会导致连接测试 401
 */
export const externalModelsEndpoint = (endpoint: string): string | null => {
  const normalized = parseChatEndpoint(endpoint)
  if (!normalized) {
    return null
  }
  const url = new URL(normalized)
  const path = trimTrailingSlash(url.pathname)
  if (!`${path}/`.toLowerCase().endsWith('/models/')) {
    url.pathname = `${path.replace(CHAT_ENDPOINT_SUFFIX, '')}/models`
  }
  return url.href
}

const normalizeExternalProvider = (value: unknown): ChatProviderConfig | null => {
  const input = value as Partial<ChatProviderConfig> | null
  if (
    !input ||
    typeof input.id !== 'string' ||
    !input.id.trim() ||
    typeof input.name !== 'string' ||
    !input.name.trim() ||
    input.kind !== 'external'
  ) {
    return null
  }
  let endpoint = typeof input.endpoint === 'string' ? parseChatEndpoint(input.endpoint) : null
  let format = input.format
  if (
    !endpoint ||
    (format !== 'messages' && format !== 'chat' && format !== 'responses')
  ) {
    return null
  }
  const name = input.name.trim()
  let toolProtocol: ExternalToolProtocol =
    input.toolProtocol === 'openai-responses' ||
    input.toolProtocol === 'openai-chat' ||
    input.toolProtocol === 'anthropic-messages'
      ? input.toolProtocol
      : 'none'
  // v1.0.66 及更早版本的 LongCat 预设使用 Chat Completions；
  // LongCat 只在 Responses API 中提供标准 tools，因此仅迁移完全匹配旧预设的配置。
  if (
    name.toLowerCase() === 'longcat' &&
    endpoint === 'https://api.longcat.chat/openai/v1/chat/completions' &&
    format === 'chat'
  ) {
    endpoint = 'https://api.longcat.chat/openai/v1/responses'
    format = 'responses'
    toolProtocol = 'openai-responses'
  }
  return {
    id: input.id.trim(),
    name,
    kind: 'external',
    endpoint,
    format,
    apiKey: typeof input.apiKey === 'string' ? input.apiKey : '',
    toolProtocol,
  }
}

const positiveTokenCount = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : undefined

const normalizeExternalModel = (
  value: unknown,
  providerIds: Set<string>
): ChatModelConfig | null => {
  const input = value as Partial<ChatModelConfig> | null
  if (
    !input ||
    typeof input.id !== 'string' ||
    !input.id.trim() ||
    typeof input.providerId !== 'string' ||
    !providerIds.has(input.providerId) ||
    typeof input.apiModelId !== 'string' ||
    !input.apiModelId.trim() ||
    typeof input.displayName !== 'string'
  ) {
    return null
  }
  const contextWindow = positiveTokenCount(input.contextWindow)
  const maxOutputTokens = positiveTokenCount(input.maxOutputTokens)
  return {
    id: input.id.trim(),
    providerId: input.providerId,
    apiModelId: input.apiModelId.trim(),
    displayName: input.displayName.trim() || input.apiModelId.trim(),
    enabled: input.enabled !== false,
    capabilities: {
      thinking: input.capabilities?.thinking === true,
      vision: input.capabilities?.vision === true,
    },
    ...(contextWindow ? { contextWindow } : {}),
    ...(maxOutputTokens ? { maxOutputTokens } : {}),
  }
}

const normalizeDeepSeekModelStates = (value: unknown): DeepSeekModelState[] => {
  const saved = Array.isArray(value)
    ? new Map(
        value.flatMap((item) => {
          const entry = item as Partial<DeepSeekModelState> | null
          return typeof entry?.id === 'string' && typeof entry.enabled === 'boolean'
            ? [[entry.id, entry.enabled] as const]
            : []
        })
      )
    : null
  return DEEPSEEK_MODELS.map((model) => ({
    id: model.id,
    enabled: saved?.get(model.id) ?? model.enabled,
  }))
}

export const normalizeChatCatalog = (value: unknown): ChatCatalog => {
  const input = value as Partial<ChatCatalog> | null
  if (!input || input.version !== 2) {
    return DEFAULT_CHAT_CATALOG
  }
  const providers: ChatProviderConfig[] = []
  const providerIds = new Set<string>()
  for (const item of Array.isArray(input.providers) ? input.providers : []) {
    const provider = normalizeExternalProvider(item)
    if (provider && !providerIds.has(provider.id)) {
      providerIds.add(provider.id)
      providers.push(provider)
    }
  }
  const models: ChatModelConfig[] = []
  const modelIds = new Set<string>()
  for (const item of Array.isArray(input.models) ? input.models : []) {
    const model = normalizeExternalModel(item, providerIds)
    if (model && !modelIds.has(model.id)) {
      modelIds.add(model.id)
      models.push(model)
    }
  }
  const deepseekCustomModels: ChatModelConfig[] = []
  const deepseekModelIds = new Set(DEEPSEEK_MODELS.map((model) => model.id))
  const deepseekProviderIds = new Set([DEEPSEEK_PROVIDER_ID])
  for (const item of Array.isArray(input.deepseekCustomModels) ? input.deepseekCustomModels : []) {
    const model = normalizeExternalModel(item, deepseekProviderIds)
    if (model && !deepseekModelIds.has(model.id)) {
      deepseekModelIds.add(model.id)
      deepseekCustomModels.push(model)
    }
  }
  return {
    version: 2,
    providers,
    models,
    deepseekModels: normalizeDeepSeekModelStates(input.deepseekModels),
    deepseekCustomModels,
  }
}

const readLegacyChatConfigValue = (value: unknown): ChatConfig | null => {
  const input = value as Partial<ExternalApiConfig> | null
  if (!input || input.version !== 1) {
    return null
  }
  const format = input.format
  if (format !== 'messages' && format !== 'chat' && format !== 'responses') {
    return null
  }
  const endpoint = typeof input.endpoint === 'string' ? parseChatEndpoint(input.endpoint) : null
  if (!endpoint) {
    return null
  }
  return {
    version: 1,
    name: typeof input.name === 'string' ? input.name.trim() : '',
    model: typeof input.model === 'string' ? input.model.trim() : '',
    endpoint,
    format,
    apiKey: typeof input.apiKey === 'string' ? input.apiKey : '',
    supportsThinking: input.supportsThinking === true,
  }
}

const legacyConfigToCatalog = (config: ChatConfig): ChatCatalog => {
  if (!isExternalApiConfigured(config)) {
    return DEFAULT_CHAT_CATALOG
  }
  const isLongCat =
    config.name.toLowerCase() === 'longcat' ||
    config.endpoint.toLowerCase().includes('longcat.chat')
  const provider: ChatProviderConfig = {
    id: EXTERNAL_PROVIDER_ID,
    name: config.name,
    kind: 'external',
    endpoint: isLongCat
      ? 'https://api.longcat.chat/openai/v1/responses'
      : config.endpoint,
    format: isLongCat ? 'responses' : config.format,
    apiKey: config.apiKey.trim(),
    toolProtocol: isLongCat ? 'openai-responses' : 'none',
  }
  const model: ChatModelConfig = {
    id: makeExternalModelId(provider.id, config.model),
    providerId: provider.id,
    apiModelId: config.model,
    displayName: config.model,
    enabled: true,
    capabilities: {
      thinking: config.supportsThinking,
      vision: true,
    },
  }
  return {
    version: 2,
    providers: [provider],
    models: [model],
    deepseekModels: normalizeDeepSeekModelStates(undefined),
    deepseekCustomModels: [],
  }
}

/**
 * 读取持久化目录：v2 直接使用；v1 的单模型配置自动迁移成
 * “一个外部 Provider + 一个 Model”，不丢旧 LongCat 配置。
 */
export const readChatCatalog = (stored: string | null): ChatCatalog => {
  try {
    const value: unknown = JSON.parse(stored ?? 'null')
    const version = (value as { version?: unknown } | null)?.version
    if (version === 2) {
      return normalizeChatCatalog(value)
    }
    if (version === 1) {
      const legacy = readLegacyChatConfigValue(value)
      return legacy ? legacyConfigToCatalog(legacy) : DEFAULT_CHAT_CATALOG
    }
  } catch {
    // 损坏配置按未配置处理，不覆盖文件，等待用户重新保存。
  }
  return DEFAULT_CHAT_CATALOG
}

/** 兼容旧代码读取单模型配置。 */
export const readChatConfig = (stored: string | null): ChatConfig => {
  try {
    const value: unknown = JSON.parse(stored ?? 'null')
    return readLegacyChatConfigValue(value) ?? DEFAULT_CHAT_CONFIG
  } catch {
    return DEFAULT_CHAT_CONFIG
  }
}

/** 持久化旧版单模型配置前的最后一道校验。 */
export const normalizeExternalApiConfig = (
  config: Omit<ExternalApiConfig, 'version'>
): ExternalApiConfig | null => {
  const endpoint = parseChatEndpoint(config.endpoint)
  const name = config.name.trim()
  const model = config.model.trim()
  if (!endpoint || !name || !model) {
    return null
  }
  return {
    version: 1,
    name,
    model,
    endpoint,
    format: config.format,
    apiKey: config.apiKey.trim(),
    supportsThinking: config.supportsThinking,
  }
}

const deepSeekModelEnabled = (catalog: ChatCatalog, modelId: string): boolean =>
  catalog.deepseekModels.find((item) => item.id === modelId)?.enabled ?? true

const deepSeekModelsForCatalog = (catalog: ChatCatalog): ChatModelConfig[] => [
  ...DEEPSEEK_MODELS,
  ...(catalog.deepseekCustomModels ?? []),
]

const isDeepSeekPreset = (modelId: string): boolean =>
  DEEPSEEK_MODELS.some((model) => model.id === modelId)

const isDeepSeekModelEnabled = (catalog: ChatCatalog, model: ChatModelConfig): boolean =>
  model.enabled && (isDeepSeekPreset(model.id) ? deepSeekModelEnabled(catalog, model.id) : true)

const resolveDeepSeekTarget = (
  catalog: ChatCatalog,
  modelId?: string
): ResolvedChatTarget => {
  const models = deepSeekModelsForCatalog(catalog)
  const model =
    models.find((item) => item.id === modelId || item.apiModelId === modelId) ??
    models[0] ?? DEEPSEEK_MODELS[0]
  const enabled = isDeepSeekModelEnabled(catalog, model)
  return {
    target: { providerId: DEEPSEEK_PROVIDER_ID, modelId: model.id },
    providerId: DEEPSEEK_PROVIDER_ID,
    providerName: 'DeepSeek',
    providerKind: 'deepseek',
    modelId: model.id,
    modelName: model.displayName,
    apiModelId: model.apiModelId,
    apiConfig: {
      ...DEEPSEEK_CHAT_CONFIG,
      model: model.apiModelId,
      supportsThinking: model.capabilities.thinking,
    },
    capabilities: model.capabilities,
    supportsSearch: true,
    ready: enabled,
  }
}

/** 把存储的 providerId/modelId 解析成可直接用于请求的完整目标。 */
export const resolveChatTarget = (
  catalog: ChatCatalog,
  target: ChatTarget
): ResolvedChatTarget | null => {
  if (target.providerId === DEEPSEEK_PROVIDER_ID) {
    return resolveDeepSeekTarget(catalog, target.modelId)
  }
  const provider = catalog.providers.find((item) => item.id === target.providerId)
  if (!provider) {
    return null
  }
  const model = catalog.models.find(
    (item) =>
      item.providerId === provider.id &&
      item.enabled &&
      (item.id === target.modelId || item.apiModelId === target.modelId)
  )
  if (!model) {
    return null
  }
  const apiConfig: ChatConfig = {
    version: 1,
    name: provider.name,
    model: model.apiModelId,
    endpoint: provider.endpoint,
    format: provider.format,
    apiKey: provider.apiKey,
    supportsThinking: model.capabilities.thinking,
    providerId: provider.id,
    toolProtocol: provider.toolProtocol,
  }
  return {
    target: { providerId: provider.id, modelId: model.id },
    providerId: provider.id,
    providerName: provider.name,
    providerKind: 'external',
    modelId: model.id,
    modelName: model.displayName,
    apiModelId: model.apiModelId,
    apiConfig,
    capabilities: model.capabilities,
    ...(model.contextWindow ? { contextWindow: model.contextWindow } : {}),
    ...(model.maxOutputTokens ? { maxOutputTokens: model.maxOutputTokens } : {}),
    supportsSearch:
      (provider.toolProtocol === 'openai-responses' && provider.format === 'responses') ||
      (provider.toolProtocol === 'openai-chat' && provider.format === 'chat') ||
      (provider.toolProtocol === 'anthropic-messages' && provider.format === 'messages'),
    ready: isExternalApiReady(apiConfig),
  }
}

/**
 * 兼容旧消息：优先用 catalog modelId，旧数据只有 API model 字符串时按 apiModelId 查找。
 */
export const resolveMessageTarget = (
  catalog: ChatCatalog,
  providerId: string | undefined,
  modelId: string | undefined,
  apiModelId: string | null | undefined
): ResolvedChatTarget | null => {
  const resolvedProviderId = providerId ?? DEEPSEEK_PROVIDER_ID
  if (resolvedProviderId === DEEPSEEK_PROVIDER_ID) {
    return resolveDeepSeekTarget(catalog, modelId ?? apiModelId ?? undefined)
  }
  return resolveChatTarget(catalog, {
    providerId: resolvedProviderId,
    modelId: modelId ?? apiModelId ?? '',
  })
}

/** 所有当前可用目标：DeepSeek 内置模型 + 已配置且 API Key 完整的外部模型。 */
export const availableChatTargets = (catalog: ChatCatalog): ResolvedChatTarget[] => {
  const targets: ResolvedChatTarget[] = deepSeekModelsForCatalog(catalog)
    .filter((model) => isDeepSeekModelEnabled(catalog, model))
    .map((model) => resolveDeepSeekTarget(catalog, model.id))
  for (const model of catalog.models) {
    if (!model.enabled) {
      continue
    }
    const resolved = resolveChatTarget(catalog, {
      providerId: model.providerId,
      modelId: model.id,
    })
    if (resolved?.ready) {
      targets.push(resolved)
    }
  }
  return targets
}

export const formatChatTarget = (target: ResolvedChatTarget): string =>
  `${target.providerName} ${target.modelName}`

export const nextChatTarget = (
  catalog: ChatCatalog,
  current: ResolvedChatTarget | null
): ResolvedChatTarget | null => {
  const targets = availableChatTargets(catalog)
  if (targets.length === 0) {
    return null
  }
  if (!current) {
    return targets[0]
  }
  const index = targets.findIndex(
    (item) =>
      item.providerId === current.providerId && item.modelId === current.modelId
  )
  return targets[(index + 1 + targets.length) % targets.length]
}

export const hasReadyExternalTarget = (catalog: ChatCatalog): boolean =>
  availableChatTargets(catalog).some((target) => target.providerKind === 'external')

export const resolveNewChatTarget = (
  catalog: ChatCatalog,
  mode: 'fixed' | 'last-used',
  fixedTarget: ChatTarget,
  lastUsedTarget: ChatTarget,
  draftTarget?: ChatTarget | null
): ResolvedChatTarget => {
  const candidates: Array<ChatTarget | null | undefined> = [
    draftTarget,
    mode === 'fixed' ? fixedTarget : lastUsedTarget,
    lastUsedTarget,
    fixedTarget,
    DEEPSEEK_DEFAULT_TARGET,
  ]
  for (const candidate of candidates) {
    if (!candidate) {
      continue
    }
    const resolved = resolveChatTarget(catalog, candidate)
    if (resolved?.ready) {
      return resolved
    }
  }
  return availableChatTargets(catalog)[0] ?? resolveDeepSeekTarget(catalog)
}

export const isDeepSeekProvider = (providerId: string | undefined): boolean =>
  (providerId ?? DEEPSEEK_PROVIDER_ID) === DEEPSEEK_PROVIDER_ID
