import type { ChatApiFormat } from '../api/chatConfig.js'

/**
 * 自定义 registry（api.json）解析。
 *
 * 参考 kimi-code 的 `provider_registries`：一个 JSON 里列出多个供应商，
 * 条目形如
 *   { "id": "corp-openai", "name": "Corp OpenAI", "api": "https://…/v1",
 *     "type": "openai", "models": { "m1": { "id": "m1", "limit": { "context": 131072 } } } }
 * 兼容三种包装：`{ providers: {…} }`、`{ providers: […] }`、顶层直接是 `{ id: {…} }`。
 * 允许的 type：anthropic / openai / openai_responses / kimi（本 App 支持的协议）。
 */

export type RegistryModel = {
  id: string
  name: string
  context?: number
  output?: number
  reasoning: boolean
  tools: boolean
  vision: boolean
}

export type RegistryProvider = {
  id: string
  name: string
  api: string
  type: string
  models: RegistryModel[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const asString = (value: unknown): string => (typeof value === 'string' ? value : '')

const collectEntries = (raw: unknown): Array<{ key: string; value: Record<string, unknown> }> => {
  if (!isRecord(raw)) {
    return []
  }
  const container = raw.providers
  if (Array.isArray(container)) {
    return container
      .map((value, index) => ({
        key: isRecord(value) ? asString(value.id) || `provider-${index + 1}` : `provider-${index + 1}`,
        value: isRecord(value) ? value : {},
      }))
      .filter((entry) => Object.keys(entry.value).length > 0)
  }
  if (isRecord(container)) {
    return Object.entries(container)
      .filter((entry): entry is [string, Record<string, unknown>] => isRecord(entry[1]))
      .map(([key, value]) => ({ key, value }))
  }
  return Object.entries(raw)
    .filter(
      (entry): entry is [string, Record<string, unknown>] =>
        isRecord(entry[1]) && 'models' in (entry[1] as Record<string, unknown>)
    )
    .map(([key, value]) => ({ key, value }))
}

const parseModels = (value: unknown): RegistryModel[] => {
  const models: RegistryModel[] = []
  const entries: Array<[string, unknown]> = Array.isArray(value)
    ? value.map((item, index) => [isRecord(item) ? asString(item.id) || `model-${index + 1}` : `model-${index + 1}`, item])
    : isRecord(value)
      ? Object.entries(value)
      : []
  for (const [key, item] of entries) {
    if (!isRecord(item)) {
      continue
    }
    const id = asString(item.id) || key
    if (!id) {
      continue
    }
    const limit = isRecord(item.limit) ? item.limit : {}
    const contextValue = typeof limit.context === 'number' ? limit.context : item.context
    const outputValue = typeof limit.output === 'number' ? limit.output : item.output
    const modalities = isRecord(item.modalities) ? item.modalities : {}
    const inputs = Array.isArray(modalities.input) ? modalities.input : []
    models.push({
      id,
      name: asString(item.name) || id,
      context: typeof contextValue === 'number' && contextValue > 0 ? contextValue : undefined,
      output: typeof outputValue === 'number' && outputValue > 0 ? outputValue : undefined,
      reasoning: item.reasoning === true,
      tools: item.tool_call === true,
      vision: inputs.includes('image'),
    })
  }
  return models
}

export const parseCustomRegistry = (text: string): RegistryProvider[] => {
  let raw: unknown
  try {
    raw = JSON.parse(text) as unknown
  } catch {
    return []
  }
  const providers: RegistryProvider[] = []
  for (const entry of collectEntries(raw)) {
    const value = entry.value
    const id = asString(value.id) || entry.key
    const models = parseModels(value.models)
    providers.push({
      id,
      name: asString(value.name) || id,
      api: asString(value.api),
      type: asString(value.type),
      models,
    })
  }
  return providers.filter((provider) => provider.id !== '')
}

/** registry 里的 type → 本 App 的协议格式；不支持的协议返回 null */
export const registryProviderFormat = (type: string, npm = ''): ChatApiFormat | null => {
  const hint = `${type} ${npm}`.toLowerCase()
  if (hint.includes('google') || hint.includes('gemini') || hint.includes('vertex') || hint.includes('bedrock')) {
    return null
  }
  if (hint.includes('anthropic')) {
    return 'messages'
  }
  if (hint.includes('response')) {
    return 'responses'
  }
  if (hint.includes('openai') || hint.includes('kimi')) {
    return 'chat'
  }
  return null
}
