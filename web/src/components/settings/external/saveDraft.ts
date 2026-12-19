import {
  makeExternalModelId,
  parseChatEndpoint,
  type ChatCatalog,
  type ChatModelConfig,
  type ChatProviderConfig,
} from '../../../services/api/chatConfig.js'
import { setChatCatalog, setLastUsedTarget, useSettings } from '../../../services/settings.js'
import { useProviderDraft } from './draftStore.js'
import { isToolProtocolAllowed } from './testConnection.js'
import type { EditableModel, EditableProvider } from './types.js'

export type SaveDraftResult = { ok: boolean; text: string }

/**
 * 把「服务商与模型」的编辑草稿写回 chatCatalog。
 * 服务商列表页和服务商详情页共用这一个入口（详情页也能直接保存）。
 */
export const saveProviderDraft = (): SaveDraftResult => {
  const state = useSettings.getState()
  const locale = state.locale
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)
  const stored = state.chatCatalog
  const providers = useProviderDraft.getState().providers
  const setProviders = useProviderDraft.getState().setProviders

  const usedProviderIds = new Set<string>()
  const nextProviders: ChatProviderConfig[] = []
  const nextModels: ChatModelConfig[] = []
  const savedEditors: EditableProvider[] = []
  const degradedProtocols: EditableProvider[] = []

  for (const [providerIndex, provider] of providers.entries()) {
    const name = provider.name.trim()
    const endpoint = parseChatEndpoint(provider.endpoint)
    if (!name || !endpoint) {
      return {
        ok: false,
        text: tr(
          `${name || `第 ${providerIndex + 1} 个服务商`}缺少名称或合法接口地址。`,
          `Provider ${providerIndex + 1} is missing a name or valid endpoint.`
        ),
      }
    }
    if (!provider.apiKey.trim()) {
      return {
        ok: false,
        text: tr(`请填写「${name}」的 API Key。`, `Enter the API key for ${name}.`),
      }
    }
    if (provider.models.length === 0) {
      return {
        ok: false,
        text: tr(`「${name}」至少需要一个模型。`, `Provider ${name} needs at least one model.`),
      }
    }
    // 协议格式 × 工具协议必须匹配；不匹配时自动降级为 none 并提示，避免搜索开关静默失效。
    const finalProtocol = isToolProtocolAllowed(provider.format, provider.toolProtocol)
      ? provider.toolProtocol
      : ('none' as const)
    if (finalProtocol !== provider.toolProtocol) {
      degradedProtocols.push({ ...provider, toolProtocol: finalProtocol })
    }
    let providerId = provider.id
    if (!providerId || usedProviderIds.has(providerId)) {
      providerId = `external-${Date.now()}-${providerIndex + 1}`
      let suffix = 2
      const base = providerId
      while (usedProviderIds.has(providerId)) {
        providerId = `${base}-${suffix}`
        suffix += 1
      }
    }
    usedProviderIds.add(providerId)
    const usedModelIds = new Set<string>()
    const apiIds = new Set<string>()
    const savedProviderModels: EditableModel[] = []
    for (const model of provider.models) {
      const apiModelId = model.apiModelId.trim()
      if (!apiModelId) {
        return {
          ok: false,
          text: tr(
            `「${name}」有模型缺少 API 模型名称。`,
            `Provider ${name} has a model without an API model name.`
          ),
        }
      }
      if (apiIds.has(apiModelId)) {
        return {
          ok: false,
          text: tr(
            `服务商 ${name} 下的模型不能重复：${apiModelId}`,
            `Duplicate model under ${name}: ${apiModelId}`
          ),
        }
      }
      apiIds.add(apiModelId)
      let modelId = model.id || makeExternalModelId(providerId, apiModelId)
      const base = modelId
      let suffix = 2
      while (usedModelIds.has(modelId)) {
        modelId = `${base}-${suffix}`
        suffix += 1
      }
      usedModelIds.add(modelId)
      nextModels.push({
        id: modelId,
        providerId,
        apiModelId,
        displayName: model.displayName.trim() || apiModelId,
        enabled: model.enabled,
        capabilities: { thinking: model.supportsThinking, vision: model.vision },
        ...(model.contextWindow ? { contextWindow: model.contextWindow } : {}),
        ...(model.maxOutputTokens ? { maxOutputTokens: model.maxOutputTokens } : {}),
      })
      savedProviderModels.push({
        ...model,
        id: modelId,
        apiModelId,
        displayName: model.displayName.trim() || apiModelId,
      })
    }
    nextProviders.push({
      id: providerId,
      name,
      kind: 'external',
      endpoint,
      format: provider.format,
      apiKey: provider.apiKey.trim(),
      toolProtocol: finalProtocol,
    })
    savedEditors.push({
      ...provider,
      id: providerId,
      name,
      endpoint,
      apiKey: provider.apiKey.trim(),
      toolProtocol: finalProtocol,
      models: savedProviderModels,
    })
  }

  // 配了工具协议但没有 DeepSeek Key 时，联网搜索由 App 调 DeepSeek Search API，会失败。
  const searchProviderWithoutDsKey = !state.apiKey
    ? nextProviders.find((provider) => provider.toolProtocol !== 'none')
    : undefined

  const catalog: ChatCatalog = {
    version: 2,
    providers: nextProviders,
    models: nextModels,
    deepseekModels: stored.deepseekModels,
    deepseekCustomModels: stored.deepseekCustomModels,
  }
  if (!setChatCatalog(catalog)) {
    return { ok: false, text: tr('保存失败，请稍后重试。', 'Could not save. Try again.') }
  }
  setProviders(() => savedEditors)
  if (!state.apiKey) {
    const first = nextModels.find((model) => model.enabled)
    if (first) {
      setLastUsedTarget({ providerId: first.providerId, modelId: first.id })
    }
  }
  const degradedNames = degradedProtocols.map((provider) => provider.name.trim()).filter(Boolean)
  let text =
    degradedNames.length > 0
      ? tr(
          `已保存全部服务商与模型；${degradedNames.join('、')} 的联网搜索工具协议与接口格式不匹配，已自动切换为“不支持联网搜索”。`,
          `All providers and models saved. The web search tool protocol of ${degradedNames.join(', ')} does not match its API format, so it was reset to "Web search not supported".`
        )
      : tr('已保存全部服务商与模型。', 'All providers and models saved.')
  const searchProviderName = searchProviderWithoutDsKey?.name.trim() ?? ''
  if (searchProviderName) {
    text = tr(
      `${searchProviderName} 已配置联网搜索，但没有 DeepSeek API Key，搜索会失败，请先在「服务商与模型 → DeepSeek」配置。`,
      `${searchProviderName} has web search enabled but no DeepSeek API key, so search will fail. Add a key under Providers & models → DeepSeek.`
    )
  }
  return { ok: true, text }
}
