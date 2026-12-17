import { useRef, useState } from 'react'
import { android } from '../../app/android.js'
import { API_ORIGIN } from '../../services/api/client.js'
import {
  availableChatTargets,
  DEEPSEEK_MODELS,
  DEEPSEEK_PROVIDER_ID,
  externalModelsEndpoint,
  formatChatTarget,
  makeExternalModelId,
  parseChatEndpoint,
  type ChatApiFormat,
  type ChatConfig,
  type ExternalToolProtocol,
  type ChatCatalog,
  type ChatModelConfig,
  type ChatTarget,
  type ChatProviderConfig,
} from '../../services/api/chatConfig.js'
import {
  setChatCatalog,
  setDefaultTargetMode,
  setFixedTarget,
  setLastUsedTarget,
  useSettings,
  type DefaultTargetMode,
} from '../../services/settings.js'
import { useApiKeyForm } from './useApiKeyForm.js'
import { showToast } from '../base/toastState.js'
import { streamChatMessage } from '../../services/api/client.js'
import { useTranslate } from '../../i18n/index.js'
import styles from './ExternalApiSettings.module.css'

type TestEvent = {
  id: string
  ok: boolean
  status?: number
  message?: string
  body?: string
}

type TestResult = { status: number; models: string[] }

type EditableModel = {
  key: string
  id: string
  apiModelId: string
  displayName: string
  enabled: boolean
  supportsThinking: boolean
  vision: boolean
}

type EditableProvider = {
  key: string
  id: string
  name: string
  endpoint: string
  format: ChatApiFormat
  apiKey: string
  toolProtocol: ExternalToolProtocol
  models: EditableModel[]
}

type ProviderTestState = {
  busy: boolean
  status?: { error: boolean; text: string }
  candidates: string[]
  toolBusy?: boolean
  toolStatus?: { error: boolean; text: string }
}

let draftSequence = 0
const draftKey = (prefix: string) => `${prefix}-${Date.now()}-${++draftSequence}`

const emptyModel = (): EditableModel => ({
  key: draftKey('new-model'),
  id: '',
  apiModelId: '',
  displayName: '',
  enabled: true,
  supportsThinking: false,
  vision: false,
})

const modelToEditable = (model: ChatModelConfig): EditableModel => ({
  key: `stored-${model.id}`,
  id: model.id,
  apiModelId: model.apiModelId,
  displayName: model.displayName,
  enabled: model.enabled,
  supportsThinking: model.capabilities.thinking,
  vision: model.capabilities.vision,
})

const providerToEditable = (provider: ChatProviderConfig, models: ChatModelConfig[]): EditableProvider => ({
  key: `stored-${provider.id}`,
  id: provider.id,
  name: provider.name,
  endpoint: provider.endpoint,
  format: provider.format,
  apiKey: provider.apiKey,
  toolProtocol: provider.toolProtocol,
  models: models.filter((model) => model.providerId === provider.id).map(modelToEditable),
})

const emptyProvider = (): EditableProvider => ({
  key: draftKey('new-provider'),
  id: '',
  name: '',
  endpoint: '',
  format: 'chat',
  apiKey: '',
  toolProtocol: 'none',
  models: [emptyModel()],
})

const parseModels = (body: string): string[] => {
  try {
    const value = JSON.parse(body) as { data?: Array<{ id?: unknown }> }
    if (!Array.isArray(value.data)) {
      return []
    }
    return value.data
      .map((item) => (typeof item.id === 'string' ? item.id : ''))
      .filter((id) => id !== '')
  } catch {
    return []
  }
}

const testDirect = async (url: string, apiKey: string): Promise<TestResult> => {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}` },
    credentials: 'omit',
    redirect: 'error',
  })
  const body = await response.text()
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}${body ? `: ${body.slice(0, 240)}` : ''}`)
  }
  return { status: response.status, models: parseModels(body) }
}

const testNative = (url: string, apiKey: string): Promise<TestResult> =>
  new Promise((resolve, reject) => {
    const device = android
    if (!device?.testExternalApi) {
      reject(new Error('native tester unavailable'))
      return
    }
    const id = device.testExternalApi(url, apiKey)
    if (!id) {
      reject(new Error('native tester unavailable'))
      return
    }
    const finish = (error?: Error, result?: TestResult) => {
      window.removeEventListener('android-external-api-test', onResult)
      window.clearTimeout(timer)
      if (error) {
        reject(error)
      } else if (result) {
        resolve(result)
      }
    }
    const onResult = (event: Event) => {
      try {
        const detail = JSON.parse((event as CustomEvent<string>).detail) as TestEvent
        if (detail.id !== id) {
          return
        }
        if (!detail.ok) {
          finish(new Error(detail.message || `HTTP ${detail.status ?? 0}`))
          return
        }
        finish(undefined, {
          status: detail.status ?? 200,
          models: parseModels(detail.body ?? ''),
        })
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)))
      }
    }
    const timer = window.setTimeout(() => finish(new Error('timeout')), 25_000)
    window.addEventListener('android-external-api-test', onResult)
  })

const targetValue = (target: ChatTarget) => JSON.stringify(target)

/** 各协议格式允许的联网搜索工具协议；保存时用于校验与降级。 */
const TOOL_PROTOCOL_BY_FORMAT: Record<ChatApiFormat, readonly ExternalToolProtocol[]> = {
  chat: ['none', 'openai-chat'],
  responses: ['none', 'openai-responses'],
  messages: ['none', 'anthropic-messages'],
}

const isToolProtocolAllowed = (
  format: ChatApiFormat,
  protocol: ExternalToolProtocol
): boolean => TOOL_PROTOCOL_BY_FORMAT[format].includes(protocol)

/** 地址结尾需要能对应到某个协议格式；不含路径时视为 base URL，交给推导逻辑兜底。 */
const COMPLETE_ENDPOINT_SUFFIXES = ['/chat/completions', '/responses', '/messages'] as const

/**
 * 思考参数不被支持时的常见 400 文案关键词；命中则提示检查 thinking 开关。
 * 刻意不含 invalid_request_error 这类通用错误码——那会把任何 400 都提示成
 * 思考参数问题，反而误导用户。
 */
const THINKING_UNSUPPORTED_KEYWORDS = [
  'thinking',
  'reasoning',
  'unsupported parameter',
  'unknown parameter',
  'unrecognized argument',
  'unsupported field',
  '不支持',
  '无法识别',
  '未知参数',
  '参数错误',
] as const

const isThinkingRelatedMessage = (message: string): boolean => {
  const lowered = message.toLowerCase()
  return THINKING_UNSUPPORTED_KEYWORDS.some((keyword) => lowered.includes(keyword))
}

/** 地址结尾需要能对应到某个协议格式。 */
const hasCompleteEndpointSuffix = (value: string): boolean =>
  COMPLETE_ENDPOINT_SUFFIXES.some((suffix) => value.toLowerCase().endsWith(suffix))

/** 地址含路径但结尾不对应任何协议格式时，提示可能不完整；纯 base URL 由推导逻辑兜底。 */
const endpointMayBeIncomplete = (value: string): boolean => {
  const trimmed = value.trim()
  if (!trimmed || hasCompleteEndpointSuffix(trimmed)) {
    return false
  }
  try {
    const url = new URL(trimmed)
    const path = url.pathname.replace(/\/+$/, '')
    return path !== '' && path !== '/'
  } catch {
    return true
  }
}

const parseTarget = (value: string): ChatTarget | null => {
  try {
    const parsed = JSON.parse(value) as Partial<ChatTarget>
    return typeof parsed.providerId === 'string' && typeof parsed.modelId === 'string'
      ? { providerId: parsed.providerId, modelId: parsed.modelId }
      : null
  } catch {
    return null
  }
}

export const ExternalApiSettings = () => {
  const locale = useSettings((state) => state.locale)
  const t = useTranslate()
  const stored = useSettings((state) => state.chatCatalog)
  const defaultTargetMode = useSettings((state) => state.defaultTargetMode)
  const fixedTarget = useSettings((state) => state.fixedTarget)
  const deepseekKey = useSettings((state) => state.apiKey)
  const deepseekKeyForm = useApiKeyForm()
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)

  const [providers, setProviders] = useState<EditableProvider[]>(() =>
    stored.providers.map((provider) => providerToEditable(provider, stored.models))
  )
  const [tests, setTests] = useState<Record<string, ProviderTestState>>({})
  const [saving, setSaving] = useState(false)
  const deepseekTest = tests.deepseek ?? { busy: false, candidates: [] }
  const setDeepseekTest = (state: ProviderTestState) => {
    setTests((previous) => ({ ...previous, deepseek: state }))
  }
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null)
  const [expandedProvider, setExpandedProvider] = useState<string | null>(null)
  const [expandedModels, setExpandedModels] = useState<Record<string, string | null>>({})
  const [showDeepSeekAdd, setShowDeepSeekAdd] = useState(false)
  const [deepSeekApiModelId, setDeepSeekApiModelId] = useState('')
  const [deepSeekDisplayName, setDeepSeekDisplayName] = useState('')
  const [deepSeekThinking, setDeepSeekThinking] = useState(false)
  const [deepSeekVision, setDeepSeekVision] = useState(false)
  const providerCounter = useRef(0)

  const toggleProvider = (key: string) => {
    setExpandedProvider((current) => (current === key ? null : key))
  }

  const toggleModel = (providerKey: string, modelKey: string) => {
    setExpandedModels((current) => ({
      ...current,
      [providerKey]: current[providerKey] === modelKey ? null : modelKey,
    }))
  }

  const updateProvider = (key: string, update: (provider: EditableProvider) => EditableProvider) => {
    setProviders((previous) => previous.map((provider) => (provider.key === key ? update(provider) : provider)))
  }

  const updateProviderField = (key: string, patch: Partial<EditableProvider>) => {
    updateProvider(key, (provider) => ({ ...provider, ...patch }))
  }

  const updateModel = (providerKey: string, modelKey: string, patch: Partial<EditableModel>) => {
    updateProvider(providerKey, (provider) => ({
      ...provider,
      models: provider.models.map((model) =>
        model.key === modelKey ? { ...model, ...patch } : model
      ),
    }))
  }

  const addProvider = () => {
    providerCounter.current += 1
    const provider = emptyProvider()
    setProviders((previous) => [...previous, provider])
    setExpandedProvider(provider.key)
  }

  const removeProvider = (key: string) => {
    const target = providers.find((provider) => provider.key === key)
    setProviders((previous) => previous.filter((provider) => provider.key !== key))
    setTests((previous) => {
      const next = { ...previous }
      delete next[key]
      return next
    })
    setExpandedProvider((current) => (current === key ? null : current))
    // 立即把删除写回目录：此前只改组件 state，用户删完直接离开设置页时
    // 被删的服务商会「复活」（下次打开又按旧目录重建）。
    if (target && target.id) {
      const catalog = useSettings.getState().chatCatalog
      setChatCatalog({
        ...catalog,
        providers: catalog.providers.filter((provider) => provider.id !== target.id),
        models: catalog.models.filter((model) => model.providerId !== target.id),
      })
    }
  }

  const addModel = (providerKey: string, apiModelId = '', displayName = '') => {
    const model = { ...emptyModel(), apiModelId, displayName }
    updateProvider(providerKey, (provider) => ({
      ...provider,
      models: [...provider.models, model],
    }))
    setExpandedModels((current) => ({ ...current, [providerKey]: model.key }))
  }

  const removeModel = (providerKey: string, modelKey: string) => {
    const provider = providers.find((item) => item.key === providerKey)
    const target = provider?.models.find((model) => model.key === modelKey)
    updateProvider(providerKey, (current) =>
      current.models.length <= 1
        ? current
        : { ...current, models: current.models.filter((model) => model.key !== modelKey) }
    )
    setExpandedModels((current) =>
      current[providerKey] === modelKey ? { ...current, [providerKey]: null } : current
    )
    if (provider && provider.id && target && target.id) {
      const catalog = useSettings.getState().chatCatalog
      setChatCatalog({
        ...catalog,
        models: catalog.models.filter(
          (model) => !(model.providerId === provider.id && model.id === target.id)
        ),
      })
    }
  }

  const addCandidate = (providerKey: string, apiModelId: string) => {
    const model = { ...emptyModel(), apiModelId, displayName: apiModelId }
    updateProvider(providerKey, (provider) =>
      provider.models.some((item) => item.apiModelId === apiModelId)
        ? provider
        : { ...provider, models: [...provider.models, model] }
    )
    setExpandedModels((current) => ({ ...current, [providerKey]: model.key }))
  }

  const testProvider = async (provider: EditableProvider) => {
    const endpoint = parseChatEndpoint(provider.endpoint)
    if (!provider.name.trim() || !endpoint || !provider.apiKey.trim()) {
      setTests((previous) => ({
        ...previous,
        [provider.key]: {
          busy: false,
          candidates: [],
          status: {
            error: true,
            text: tr(
              '请先填写服务商名称、接口地址和 API Key。',
              'Fill in the provider name, endpoint and API key first.'
            ),
          },
        },
      }))
      return
    }
    const modelsUrl = externalModelsEndpoint(endpoint)
    if (!modelsUrl) {
      return
    }
    setTests((previous) => ({
      ...previous,
      [provider.key]: { busy: true, candidates: [], status: { error: false, text: tr('正在测试连接…', 'Testing connection…') } },
    }))
    try {
      const result = android?.testExternalApi
        ? await testNative(modelsUrl, provider.apiKey.trim())
        : await testDirect(modelsUrl, provider.apiKey.trim())
      setTests((previous) => ({
        ...previous,
        [provider.key]: {
          busy: false,
          candidates: result.models,
          status: {
            error: false,
            text:
              result.models.length > 0
                ? tr(
                    `连接成功（HTTP ${result.status}），找到 ${result.models.length} 个模型。`,
                    `Connected (HTTP ${result.status}); found ${result.models.length} model(s).`
                  )
                : tr(`连接成功（HTTP ${result.status}）。`, `Connected (HTTP ${result.status}).`),
          },
        },
      }))
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error)
      const thinkingHint = isThinkingRelatedMessage(raw) ? t('thinkingUnsupportedHint') : ''
      const text = thinkingHint ? `${raw} ${thinkingHint}` : raw
      setTests((previous) => ({
        ...previous,
        [provider.key]: {
          busy: false,
          candidates: [],
          status: {
            error: true,
            text: tr(`连接失败：${text}`, `Connection failed: ${text}`),
          },
        },
      }))
    }
  }

  const testProviderTools = async (provider: EditableProvider) => {
    const model = provider.models.find((item) => item.enabled) ?? provider.models[0]
    const supported =
      isToolProtocolAllowed(provider.format, provider.toolProtocol) &&
      provider.toolProtocol !== 'none'
    if (!supported || !model || !provider.apiKey.trim()) {
      setTests((previous) => ({
        ...previous,
        [provider.key]: {
          ...(previous[provider.key] ?? { busy: false, candidates: [] }),
          toolBusy: false,
          toolStatus: {
            error: true,
            text: tr('当前接口格式、工具协议或 API Key 不完整。', 'The API format, tool protocol or API key is incomplete.'),
          },
        },
      }))
      return
    }
    setTests((previous) => ({
      ...previous,
      [provider.key]: {
        ...(previous[provider.key] ?? { busy: false, candidates: [] }),
        toolBusy: true,
        toolStatus: { error: false, text: tr('正在测试工具调用…', 'Testing tool calls…') },
      },
    }))
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 25000)
    const config: ChatConfig = {
      version: 1,
      name: provider.name,
      model: model.apiModelId,
      endpoint: provider.endpoint,
      format: provider.format,
      apiKey: provider.apiKey.trim(),
      supportsThinking: model.supportsThinking,
      providerId: provider.id,
      toolProtocol: provider.toolProtocol,
    }
    let detected = false
    try {
      const events = streamChatMessage(
        config,
        provider.apiKey.trim(),
        {
          model: model.apiModelId,
          max_tokens: 64,
          system: 'You must call the web_search tool at least once before answering.',
          messages: [{ role: 'user', content: 'Search the web for example.com and report the result.' }],
          thinking: { type: 'disabled' },
          search: true,
        } as never,
        controller.signal,
        async () => []
      )
      for await (const event of events) {
        if (event.type === 'external_search_status' && event.status === 'searching') {
          detected = true
          break
        }
      }
      setTests((previous) => ({
        ...previous,
        [provider.key]: {
          ...(previous[provider.key] ?? { busy: false, candidates: [] }),
          toolBusy: false,
          toolStatus: {
            error: !detected,
            text: detected
              ? tr('工具调用成功：模型已发起 web_search。', 'Tool support confirmed: model called web_search.')
              : tr('模型没有发起标准 web_search 工具调用。', 'The model did not issue a standard web_search tool call.'),
          },
        },
      }))
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error)
      const thinkingHint = isThinkingRelatedMessage(raw) ? ` ${t('thinkingUnsupportedHint')}` : ''
      setTests((previous) => ({
        ...previous,
        [provider.key]: {
          ...(previous[provider.key] ?? { busy: false, candidates: [] }),
          toolBusy: false,
          toolStatus: {
            error: true,
            text: controller.signal.aborted
              ? tr('工具测试超时。', 'Tool test timed out.')
              : tr(
                  `工具测试失败：${raw}${thinkingHint}`,
                  `Tool test failed: ${raw}${thinkingHint}`
                ),
          },
        },
      }))
    } finally {
      window.clearTimeout(timer)
      controller.abort()
    }
  }

  const toggleDeepSeekModel = (modelId: string, enabled: boolean) => {
    const next = stored.deepseekModels.map((model) =>
      model.id === modelId ? { ...model, enabled } : model
    )
    if (!next.some((model) => model.enabled)) {
      showToast(tr('至少需要启用一个 DeepSeek 模型', 'Enable at least one DeepSeek model'))
      return
    }
    if (!setChatCatalog({ ...stored, deepseekModels: next })) {
      showToast(tr('保存 DeepSeek 模型设置失败', 'Could not save DeepSeek model settings'))
    }
  }

  const testDeepSeekConnection = async () => {
    const key = deepseekKeyForm.value.trim() || deepseekKey || ''
    if (!key) {
      setDeepseekTest({
        busy: false,
        candidates: [],
        status: {
          error: true,
          text: tr('请先输入或保存 DeepSeek API Key', 'Enter or save a DeepSeek API key first'),
        },
      })
      return
    }
    setDeepseekTest({
      busy: true,
      candidates: [],
      status: { error: false, text: tr('正在测试连接…', 'Testing connection…') },
    })
    try {
      const url = `${API_ORIGIN}/models`
      const result = android?.testExternalApi
        ? await testNative(url, key)
        : await testDirect(url, key)
      setDeepseekTest({
        busy: false,
        candidates: result.models,
        status: {
          error: false,
          text:
            result.models.length > 0
              ? tr(
                  `连接成功（HTTP ${result.status}），找到 ${result.models.length} 个 DeepSeek 模型。`,
                  `Connected (HTTP ${result.status}); found ${result.models.length} DeepSeek models.`
                )
              : tr(`连接成功（HTTP ${result.status}）。`, `Connected (HTTP ${result.status}).`),
        },
      })
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error)
      const thinkingHint = isThinkingRelatedMessage(raw) ? t('thinkingUnsupportedHint') : ''
      const text = thinkingHint ? `${raw} ${thinkingHint}` : raw
      setDeepseekTest({
        busy: false,
        candidates: [],
        status: {
          error: true,
          text: tr(`连接失败：${text}`, `Connection failed: ${text}`),
        },
      })
    }
  }

  const addDeepSeekCandidate = (apiModelId: string) => {
    const allModels = [...DEEPSEEK_MODELS, ...stored.deepseekCustomModels]
    if (allModels.some((model) => model.apiModelId === apiModelId)) {
      return
    }
    const usedIds = new Set(allModels.map((model) => model.id))
    let id = makeExternalModelId(DEEPSEEK_PROVIDER_ID, apiModelId)
    let suffix = 2
    const base = id
    while (usedIds.has(id)) {
      id = `${base}-${suffix}`
      suffix += 1
    }
    const model: ChatModelConfig = {
      id,
      providerId: DEEPSEEK_PROVIDER_ID,
      apiModelId,
      displayName: apiModelId,
      enabled: true,
      capabilities: { thinking: false, vision: false },
    }
    if (!setChatCatalog({ ...stored, deepseekCustomModels: [...stored.deepseekCustomModels, model] })) {
      showToast(tr('添加 DeepSeek 模型失败', 'Could not add DeepSeek model'))
      return
    }
    setExpandedModels((current) => ({ ...current, deepseek: model.id }))
    showToast(tr('DeepSeek 模型已添加', 'DeepSeek model added'))
  }

  const addDeepSeekCustomModel = () => {
    const apiModelId = deepSeekApiModelId.trim()
    if (!apiModelId) {
      showToast(tr('请填写 DeepSeek 模型名称', 'Enter a DeepSeek model name'))
      return
    }
    const allModels = [...DEEPSEEK_MODELS, ...stored.deepseekCustomModels]
    if (allModels.some((model) => model.apiModelId === apiModelId)) {
      showToast(tr('该 DeepSeek 模型已存在', 'This DeepSeek model already exists'))
      return
    }
    const usedIds = new Set(allModels.map((model) => model.id))
    let id = makeExternalModelId(DEEPSEEK_PROVIDER_ID, apiModelId)
    let suffix = 2
    const base = id
    while (usedIds.has(id)) {
      id = `${base}-${suffix}`
      suffix += 1
    }
    const model: ChatModelConfig = {
      id,
      providerId: DEEPSEEK_PROVIDER_ID,
      apiModelId,
      displayName: deepSeekDisplayName.trim() || apiModelId,
      enabled: true,
      capabilities: { thinking: deepSeekThinking, vision: deepSeekVision },
    }
    if (!setChatCatalog({ ...stored, deepseekCustomModels: [...stored.deepseekCustomModels, model] })) {
      showToast(tr('添加 DeepSeek 模型失败', 'Could not add DeepSeek model'))
      return
    }
    setDeepSeekApiModelId('')
    setDeepSeekDisplayName('')
    setDeepSeekThinking(false)
    setDeepSeekVision(false)
    setShowDeepSeekAdd(false)
    showToast(tr('DeepSeek 模型已添加', 'DeepSeek model added'))
  }

  const removeDeepSeekCustomModel = (modelId: string) => {
    setChatCatalog({
      ...stored,
      deepseekCustomModels: stored.deepseekCustomModels.filter((model) => model.id !== modelId),
    })
  }

  const updateDeepSeekCustomModel = (
    modelId: string,
    patch: Partial<ChatModelConfig['capabilities']> &
      Partial<Pick<ChatModelConfig, 'apiModelId' | 'displayName' | 'enabled'>>
  ) => {
    setChatCatalog({
      ...stored,
      deepseekCustomModels: stored.deepseekCustomModels.map((model) =>
        model.id === modelId
          ? {
              ...model,
              ...(patch.apiModelId !== undefined ? { apiModelId: patch.apiModelId } : {}),
              ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
              ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
              capabilities: {
                thinking:
                  patch.thinking !== undefined ? patch.thinking : model.capabilities.thinking,
                vision: patch.vision !== undefined ? patch.vision : model.capabilities.vision,
              },
            }
          : model
      ),
    })
  }

  const saveAll = () => {
    if (saving) {
      return
    }
    setSaving(true)
    const usedProviderIds = new Set<string>()
    const nextProviders: ChatProviderConfig[] = []
    const nextModels: ChatModelConfig[] = []
    const savedEditors: EditableProvider[] = []
    const degradedProtocols: EditableProvider[] = []

    for (const [providerIndex, provider] of providers.entries()) {
      const name = provider.name.trim()
      const endpoint = parseChatEndpoint(provider.endpoint)
      if (!name || !endpoint) {
        setStatus({
          error: true,
          text: tr(
            `第 ${providerIndex + 1} 个服务商缺少名称或合法接口地址。`,
            `Provider ${providerIndex + 1} is missing a name or valid endpoint.`
          ),
        })
        setSaving(false)
        return
      }
      if (!provider.apiKey.trim()) {
        setStatus({
          error: true,
          text: tr(
            `请填写第 ${providerIndex + 1} 个服务商的 API Key。`,
            `Enter the API key for provider ${providerIndex + 1}.`
          ),
        })
        setSaving(false)
        return
      }
      if (provider.models.length === 0) {
        setStatus({
          error: true,
          text: tr(
            `第 ${providerIndex + 1} 个服务商至少需要一个模型。`,
            `Provider ${providerIndex + 1} needs at least one model.`
          ),
        })
        setSaving(false)
        return
      }
      // 协议格式 × 工具协议必须匹配；不匹配时自动降级为 none 并提示，避免搜索开关静默失效。
      const toolProtocol: ExternalToolProtocol = isToolProtocolAllowed(
        provider.format,
        provider.toolProtocol
      )
        ? provider.toolProtocol
        : 'none'
      if (toolProtocol !== provider.toolProtocol) {
        degradedProtocols.push({ ...provider, toolProtocol })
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
          setStatus({
            error: true,
            text: tr(
              `第 ${providerIndex + 1} 个服务商有模型缺少 API 模型名称。`,
              `Provider ${providerIndex + 1} has a model without an API model name.`
            ),
          })
          setSaving(false)
          return
        }
        if (apiIds.has(apiModelId)) {
          setStatus({
            error: true,
            text: tr(
              `服务商 ${name} 下的模型不能重复：${apiModelId}`,
              `Duplicate model under ${name}: ${apiModelId}`
            ),
          })
          setSaving(false)
          return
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
        })
        savedProviderModels.push({ ...model, id: modelId, apiModelId, displayName: model.displayName.trim() || apiModelId })
      }
      nextProviders.push({
        id: providerId,
        name,
        kind: 'external',
        endpoint,
        format: provider.format,
        apiKey: provider.apiKey.trim(),
        toolProtocol,
      })
      savedEditors.push({
        ...provider,
        id: providerId,
        name,
        endpoint,
        apiKey: provider.apiKey.trim(),
        toolProtocol,
        models: savedProviderModels,
      })
    }

    // 配了工具协议但没有 DeepSeek Key 时，联网搜索由 App 调 DeepSeek Search API，会失败。
    // 只提示仍保留工具协议的服务商；被降级的已关闭搜索开关。
    const searchProviderWithoutDsKey = !useSettings.getState().apiKey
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
      setStatus({ error: true, text: tr('保存失败，请稍后重试。', 'Could not save. Try again.') })
      setSaving(false)
      return
    }
    setProviders(savedEditors)
    if (!useSettings.getState().apiKey) {
      const first = nextModels.find((model) => model.enabled)
      if (first) {
        setLastUsedTarget({ providerId: first.providerId, modelId: first.id })
      }
    }
    const degradedNames = degradedProtocols
      .map((provider) => provider.name.trim())
      .filter(Boolean)
    const savedText =
      degradedNames.length > 0
        ? tr(
            `已保存全部服务商与模型；${degradedNames.join('、')} 的联网搜索工具协议与接口格式不匹配，已自动切换为“不支持联网搜索”。`,
            `All providers and models saved. The web search tool protocol of ${degradedNames.join(', ')} does not match its API format, so it was reset to "Web search not supported".`
          )
        : tr('已保存全部服务商与模型。', 'All providers and models saved.')
    setStatus({ error: false, text: savedText })
    const searchProviderName = searchProviderWithoutDsKey?.name.trim() ?? ''
    showToast(
      searchProviderName
        ? tr(
            `${searchProviderName} 已配置联网搜索，但没有 DeepSeek API Key，搜索会失败，请先在账户页配置。`,
            `${searchProviderName} has web search enabled but no DeepSeek API key, so search will fail. Add a key on the account page first.`
          )
        : tr('服务商与模型已保存', 'Providers and models saved')
    )
    setSaving(false)
  }

  const clearExternal = () => {
    if (!setChatCatalog({ ...stored, providers: [], models: [] })) {
      showToast(tr('删除失败，请稍后重试', 'Could not remove. Try again.'))
      return
    }
    setProviders([])
    setTests({})
    setStatus({ error: false, text: tr('外部服务商配置已删除。', 'External providers removed.') })
    showToast(tr('外部服务商已删除', 'External providers removed'))
  }

  const deepseekKeyCause =
    deepseekKeyForm.cause instanceof Error
      ? deepseekKeyForm.cause.message
      : deepseekKeyForm.cause === undefined
        ? ''
        : String(deepseekKeyForm.cause)
  const targets = availableChatTargets(stored)
  const fixedTargetAvailable = targets.some(
    (target) =>
      target.providerId === fixedTarget.providerId && target.modelId === fixedTarget.modelId
  )
  const enabledDeepSeekCount = stored.deepseekModels.filter((model) => model.enabled).length

  return (
    <div className={styles.panel}>
      <div className={styles.intro}>
        <p className={styles.hint}>
          {tr(
            'DeepSeek 是内置服务商，始终保留；外部服务商可以添加多个，每个服务商可以有多个模型。',
            'DeepSeek is built in and always available. You can add multiple external providers, each with multiple models.'
          )}
        </p>
        <p className={styles.hint} data-warning="">
          {tr(
            '切换按钮和默认模型选择都会使用“服务商名称 + 模型显示名称”，因此不同服务商的同名模型不会混淆。',
            'The switch button and default model selector use provider name + model display name, so identical model names from different providers remain distinct.'
          )}
        </p>
        <p className={styles.hint}>
          {tr(
            'DeepSeek API Key 只用于 DeepSeek 内置模型和联网/文档等 DeepSeek 服务；外部服务商使用各自配置的 Key。',
            'The DeepSeek API key is used only for built-in DeepSeek models and DeepSeek services; external providers use their own keys.'
          )}
        </p>
      </div>

      <div className={styles.sectionLabel}>{tr('服务商与模型', 'Providers and models')}</div>
      <div className={styles.providerList}>
        <div className={styles.providerCard}>
          <button
            type="button"
            className={styles.providerSummary}
            aria-expanded={expandedProvider === 'deepseek'}
            onClick={() => toggleProvider('deepseek')}
          >
            <span className={styles.providerSummaryMain}>
              <span className={styles.providerName}>DeepSeek</span>
              <span className={styles.providerMeta}>
                {tr(`${enabledDeepSeekCount} 个模型启用 · 内置`, `${enabledDeepSeekCount} enabled · built in`)}
              </span>
            </span>
            <span
              className={styles.chevron}
              data-open={expandedProvider === 'deepseek' ? '' : undefined}
              aria-hidden="true"
            >
              ›
            </span>
          </button>
          {expandedProvider === 'deepseek' ? (
                        <div className={styles.providerBody}>
              <label className={styles.field}>
                <span>{tr('服务商名称（内置，不可删除）', 'Provider name (built-in, cannot be removed)')}</span>
                <input value="DeepSeek" disabled />
              </label>
              <label className={styles.field}>
                <span>{tr('接口地址（内置）', 'Endpoint (built-in)')}</span>
                <input value="https://api.deepseek.com" disabled />
              </label>
              <label className={styles.field}>
                <span>{tr('协议格式（内置）', 'Protocol (built-in)')}</span>
                <select value="messages" disabled>
                  <option value="messages">Anthropic Messages</option>
                </select>
              </label>
              <label className={styles.field}>
                <span>{tr('API Key（服务商级，所有 DeepSeek 模型共用）', 'API key (provider-level, shared by DeepSeek models)')}</span>
                <input
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={
                    deepseekKey
                      ? tr(
                          `已保存 ••••••${deepseekKey.slice(-4)}`,
                          `Saved ••••••${deepseekKey.slice(-4)}`
                        )
                      : tr('输入 DeepSeek API Key', 'Enter DeepSeek API Key')
                  }
                  value={deepseekKeyForm.value}
                  onChange={(event) => deepseekKeyForm.setValue(event.target.value)}
                />
              </label>
              {deepseekKeyForm.error ? (
                <p className={styles.status} data-error="" role="alert">
                  {deepseekKeyForm.error}
                </p>
              ) : null}
              {deepseekKeyForm.cause !== undefined &&
              isThinkingRelatedMessage(deepseekKeyCause) ? (
                <p className={styles.hint} data-warning="">
                  {t('thinkingUnsupportedHint')}
                </p>
              ) : null}
              <div className={styles.providerActions}>
                <button
                  type="button"
                  className={styles.button}
                  disabled={deepseekTest.busy}
                  onClick={() => void testDeepSeekConnection()}
                >
                  {deepseekTest.busy ? tr('测试中…', 'Testing…') : tr('测试连接', 'Test connection')}
                </button>
                <button
                  type="button"
                  className={styles.button}
                  disabled={!deepseekKeyForm.value.trim() || deepseekKeyForm.verifying}
                  onClick={() => void deepseekKeyForm.submit()}
                >
                  {deepseekKeyForm.verifying
                    ? tr('验证中…', 'Verifying…')
                    : tr('保存并验证 API Key', 'Save and verify API key')}
                </button>
              </div>
              {deepseekTest.status ? (
                <p
                  className={styles.status}
                  data-error={deepseekTest.status.error ? '' : undefined}
                  role="status"
                >
                  {deepseekTest.status.text}
                </p>
              ) : null}
              {deepseekTest.candidates.length > 0 ? (
                <div className={styles.candidateSection}>
                  <p className={styles.hint}>
                    {tr(
                      'DeepSeek 接口返回的模型，点击即可添加：',
                      'DeepSeek models returned by the endpoint; click to add:'
                    )}
                  </p>
                  <div className={styles.candidateList}>
                    {deepseekTest.candidates.map((candidate) => {
                      const exists = [...DEEPSEEK_MODELS, ...stored.deepseekCustomModels].some(
                        (model) => model.apiModelId === candidate
                      )
                      return (
                        <button
                          key={candidate}
                          type="button"
                          className={styles.candidate}
                          disabled={exists}
                          onClick={() => addDeepSeekCandidate(candidate)}
                        >
                          {exists ? `${candidate} · ${tr('已添加', 'Added')}` : `+ ${candidate}`}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}

              <div className={styles.sectionHead}>
                <span className={styles.subLabel}>{tr('模型', 'Models')}</span>
                <button
                  type="button"
                  className={styles.smallButton}
                  onClick={() => setShowDeepSeekAdd((current) => !current)}
                >
                  {showDeepSeekAdd ? tr('取消', 'Cancel') : tr('+ 添加模型', '+ Add model')}
                </button>
              </div>
              <div className={styles.modelList}>
                {[...DEEPSEEK_MODELS, ...stored.deepseekCustomModels].map((model) => {
                  const preset = DEEPSEEK_MODELS.some((item) => item.id === model.id)
                  const enabled = preset
                    ? stored.deepseekModels.some(
                        (state) => state.id === model.id && state.enabled
                      )
                    : model.enabled
                  const modelOpen = expandedModels['deepseek'] === model.id
                  return (
                    <div className={styles.modelGroup} key={model.id}>
                      <button
                        type="button"
                        className={styles.modelSummary}
                        aria-expanded={modelOpen}
                        onClick={() => toggleModel('deepseek', model.id)}
                      >
                        <span className={styles.modelSummaryMain}>
                          <span className={styles.modelName}>{model.displayName}</span>
                          <span className={styles.modelMeta}>
                            {[
                              model.apiModelId,
                              model.capabilities.thinking ? 'thinking' : '',
                              model.capabilities.vision ? tr('图片输入', 'vision') : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </span>
                        <span className={styles.modelStatus} data-enabled={enabled ? '' : undefined}>
                          {enabled ? tr('启用', 'Enabled') : tr('停用', 'Disabled')}
                        </span>
                        <span
                          className={styles.chevron}
                          data-open={modelOpen ? '' : undefined}
                          aria-hidden="true"
                        >
                          ›
                        </span>
                      </button>
                      {modelOpen ? (
                        <div className={styles.modelBody}>
                          <label className={styles.field}>
                            <span>{tr('API 模型名称', 'API model name')}</span>
                            <input
                              value={model.apiModelId}
                              disabled={preset}
                              spellCheck={false}
                              onChange={(event) =>
                                updateDeepSeekCustomModel(model.id, {
                                  apiModelId: event.target.value,
                                })
                              }
                            />
                          </label>
                          <label className={styles.field}>
                            <span>{tr('对外显示名称（可自定义）', 'Display name (optional)')}</span>
                            <input
                              value={model.displayName}
                              disabled={preset}
                              spellCheck={false}
                              onChange={(event) =>
                                updateDeepSeekCustomModel(model.id, {
                                  displayName: event.target.value,
                                })
                              }
                            />
                          </label>
                          <label className={styles.checkbox}>
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={(event) =>
                                preset
                                  ? toggleDeepSeekModel(model.id, event.target.checked)
                                  : updateDeepSeekCustomModel(model.id, {
                                      enabled: event.target.checked,
                                    })
                              }
                            />
                            <span>{tr('在切换按钮中启用', 'Include in switch button')}</span>
                          </label>
                          <label className={styles.checkbox}>
                            <input
                              type="checkbox"
                              checked={model.capabilities.thinking}
                              disabled={preset}
                              onChange={(event) =>
                                updateDeepSeekCustomModel(model.id, {
                                  thinking: event.target.checked,
                                })
                              }
                            />
                            <span>{tr('支持 thinking', 'Supports thinking')}</span>
                          </label>
                          <p className={styles.hint}>
                            {tr(
                              '仅当服务商文档声明支持思考/推理参数时勾选；勾选后若请求报错请取消勾选。',
                              'Only enable this if the provider docs declare thinking/reasoning support; if requests fail after enabling it, turn it off.'
                            )}
                          </p>
                          <label className={styles.checkbox}>
                            <input
                              type="checkbox"
                              checked={model.capabilities.vision}
                              disabled={preset}
                              onChange={(event) =>
                                updateDeepSeekCustomModel(model.id, {
                                  vision: event.target.checked,
                                })
                              }
                            />
                            <span>{tr('支持图片输入', 'Supports image input')}</span>
                          </label>
                          {preset ? (
                            <p className={styles.hint}>
                              {tr(
                                '内置模型能力由 App 预设维护，只允许启用/禁用。',
                                'Built-in model capabilities are managed by App presets; only availability can be changed.'
                              )}
                            </p>
                          ) : (
                            <div className={styles.modelBodyActions}>
                              <button
                                type="button"
                                className={styles.smallDanger}
                                onClick={() => removeDeepSeekCustomModel(model.id)}
                              >
                                {tr('删除此模型', 'Delete this model')}
                              </button>
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
                {showDeepSeekAdd ? (
                  <div className={styles.modelGroup}>
                    <div className={styles.modelSummary}>
                      <span className={styles.modelSummaryMain}>
                        <span className={styles.modelName}>{tr('新 DeepSeek 模型', 'New DeepSeek model')}</span>
                        <span className={styles.modelMeta}>
                          {tr('填写模型信息后添加', 'Fill in model details to add')}
                        </span>
                      </span>
                    </div>
                    <div className={styles.modelBody}>
                      <label className={styles.field}>
                        <span>{tr('DeepSeek API 模型名称', 'DeepSeek API model name')}</span>
                        <input
                          value={deepSeekApiModelId}
                          spellCheck={false}
                          placeholder="deepseek-chat"
                          onChange={(event) => setDeepSeekApiModelId(event.target.value)}
                        />
                      </label>
                      <label className={styles.field}>
                        <span>{tr('对外显示名称（可自定义）', 'Display name (optional)')}</span>
                        <input
                          value={deepSeekDisplayName}
                          spellCheck={false}
                          placeholder={tr('留空则使用模型名称', 'Leave empty to use model name')}
                          onChange={(event) => setDeepSeekDisplayName(event.target.value)}
                        />
                      </label>
                      <label className={styles.checkbox}>
                        <input
                          type="checkbox"
                          checked={deepSeekThinking}
                          onChange={(event) => setDeepSeekThinking(event.target.checked)}
                        />
                        <span>{tr('支持 thinking', 'Supports thinking')}</span>
                      </label>
                      <p className={styles.hint}>
                        {tr(
                          '仅当服务商文档声明支持思考/推理参数时勾选；勾选后若请求报错请取消勾选。',
                          'Only enable this if the provider docs declare thinking/reasoning support; if requests fail after enabling it, turn it off.'
                        )}
                      </p>
                      <label className={styles.checkbox}>
                        <input
                          type="checkbox"
                          checked={deepSeekVision}
                          onChange={(event) => setDeepSeekVision(event.target.checked)}
                        />
                        <span>{tr('支持图片输入', 'Supports image input')}</span>
                      </label>
                      <div className={styles.modelBodyActions}>
                        <button type="button" className={styles.button} onClick={addDeepSeekCustomModel}>
                          {tr('添加模型', 'Add model')}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        {providers.map((provider) => {
          const test = tests[provider.key] ?? { busy: false, candidates: [] }
          const expanded = expandedProvider === provider.key
          const enabledCount = provider.models.filter((model) => model.enabled).length
          return (
            <div className={styles.providerCard} key={provider.key}>
              <button
                type="button"
                className={styles.providerSummary}
                aria-expanded={expanded}
                onClick={() => toggleProvider(provider.key)}
              >
                <span className={styles.providerSummaryMain}>
                  <span className={styles.providerName}>
                    {provider.name.trim() || tr('未命名服务商', 'Unnamed provider')}
                  </span>
                  <span className={styles.providerMeta}>
                    {tr(
                      `${provider.models.length} 个模型 · ${enabledCount} 个启用`,
                      `${provider.models.length} models · ${enabledCount} enabled`
                    )}
                  </span>
                </span>
                <span
                  className={styles.chevron}
                  data-open={expanded ? '' : undefined}
                  aria-hidden="true"
                >
                  ›
                </span>
              </button>

              {expanded ? (
                <div className={styles.providerBody}>
                  <label className={styles.field}>
                    <span>{tr('服务商名称（切换按钮中显示）', 'Provider name (shown in switch button)')}</span>
                    <input
                      value={provider.name}
                      placeholder={tr('例如 LongCat', 'e.g. LongCat')}
                      onChange={(event) =>
                        updateProviderField(provider.key, { name: event.target.value })
                      }
                    />
                  </label>
                  <label className={styles.field}>
                    <span>{tr('接口地址（服务商级）', 'Endpoint (provider-level)')}</span>
                    <input
                      value={provider.endpoint}
                      inputMode="url"
                      spellCheck={false}
                      onChange={(event) =>
                        updateProviderField(provider.key, { endpoint: event.target.value })
                      }
                    />
                    <span className={styles.hint}>
                      {tr(
                        '请填写完整接口地址，例如 Chat：https://xxx/v1/chat/completions，Responses：https://xxx/v1/responses，Messages：https://xxx/v1/messages。',
                        'Enter the full endpoint URL, e.g. Chat: https://xxx/v1/chat/completions, Responses: https://xxx/v1/responses, Messages: https://xxx/v1/messages.'
                      )}
                    </span>
                    {endpointMayBeIncomplete(provider.endpoint) ? (
                      <span className={styles.hint} data-warning="">
                        {tr(
                          '地址可能不完整，测试连接可验证。',
                          'This address may be incomplete; use Test connection to verify.'
                        )}
                      </span>
                    ) : null}
                  </label>
                  <label className={styles.field}>
                    <span>{tr('协议格式（服务商级）', 'Protocol (provider-level)')}</span>
                    <select
                      value={provider.format}
                      onChange={(event) =>
                        updateProviderField(provider.key, {
                          format: event.target.value as ChatApiFormat,
                          // 切换格式时重置工具协议，避免留下不匹配组合。
                          toolProtocol: 'none',
                        })
                      }
                    >
                      <option value="chat">OpenAI Chat Completions</option>
                      <option value="responses">OpenAI Responses</option>
                      <option value="messages">Anthropic Messages</option>
                    </select>
                  </label>
                  <label className={styles.field}>
                    <span>{tr('联网搜索工具协议', 'Web search tool protocol')}</span>
                    <select
                      value={provider.toolProtocol}
                      onChange={(event) =>
                        updateProviderField(provider.key, {
                          toolProtocol: event.target.value as ExternalToolProtocol,
                        })
                      }
                    >
                      {TOOL_PROTOCOL_BY_FORMAT[provider.format].map((option) => (
                        <option key={option} value={option}>
                          {option === 'none'
                            ? tr('不支持联网搜索', 'Web search not supported')
                            : option === 'openai-responses'
                              ? 'OpenAI Responses'
                              : option === 'openai-chat'
                                ? 'OpenAI Chat Completions'
                                : 'Anthropic Messages'}
                        </option>
                      ))}
                    </select>
                    <span className={styles.hint}>
                      {tr(
                        '联网搜索由 App 调用 DeepSeek Search API；未配置 DeepSeek API Key 时搜索会失败。',
                        'Web search is executed by the app through the DeepSeek Search API; it fails without a DeepSeek API key.'
                      )}
                    </span>
                    <span className={styles.hint}>
                      {tr(
                        '协议格式与工具协议必须匹配；不匹配时保存会自动切换为“不支持联网搜索”。',
                        'The tool protocol must match the API format; saving resets a mismatch to "Web search not supported".'
                      )}
                    </span>
                  </label>
                  <label className={styles.field}>
                    <span>{tr('API Key（服务商级，所有模型共用）', 'API key (provider-level, shared by all models)')}</span>
                    <input
                      type="password"
                      autoComplete="off"
                      value={provider.apiKey}
                      onChange={(event) =>
                        updateProviderField(provider.key, { apiKey: event.target.value })
                      }
                    />
                  </label>

                  <div className={styles.sectionHead}>
                    <span className={styles.subLabel}>{tr('模型', 'Models')}</span>
                    <button
                      type="button"
                      className={styles.smallButton}
                      onClick={() => addModel(provider.key)}
                    >
                      {tr('+ 添加模型', '+ Add model')}
                    </button>
                  </div>
                  <div className={styles.modelList}>
                    {provider.models.map((model) => {
                      const modelOpen = expandedModels[provider.key] === model.key
                      return (
                        <div className={styles.modelGroup} key={model.key}>
                          <button
                            type="button"
                            className={styles.modelSummary}
                            aria-expanded={modelOpen}
                            onClick={() => toggleModel(provider.key, model.key)}
                          >
                            <span className={styles.modelSummaryMain}>
                              <span className={styles.modelName}>
                                {model.displayName.trim() ||
                                  model.apiModelId ||
                                  tr('未命名模型', 'Unnamed model')}
                              </span>
                              <span className={styles.modelMeta}>
                                {model.apiModelId || tr('未填写 API 模型名称', 'API model name missing')}
                              </span>
                            </span>
                            <span
                              className={styles.modelStatus}
                              data-enabled={model.enabled ? '' : undefined}
                            >
                              {model.enabled ? tr('启用', 'Enabled') : tr('停用', 'Disabled')}
                            </span>
                            <span
                              className={styles.chevron}
                              data-open={modelOpen ? '' : undefined}
                              aria-hidden="true"
                            >
                              ›
                            </span>
                          </button>
                          {modelOpen ? (
                            <div className={styles.modelBody}>
                              <label className={styles.field}>
                                <span>{tr('API 模型名称（实际发送给接口）', 'API model name (sent to endpoint)')}</span>
                                <input
                                  value={model.apiModelId}
                                  spellCheck={false}
                                  placeholder="LongCat-2.5"
                                  onChange={(event) =>
                                    updateModel(provider.key, model.key, {
                                      apiModelId: event.target.value,
                                    })
                                  }
                                />
                              </label>
                              <label className={styles.field}>
                                <span>{tr('对外显示名称（可自定义）', 'Display name (optional)')}</span>
                                <input
                                  value={model.displayName}
                                  spellCheck={false}
                                  placeholder={tr('留空则使用 API 模型名称', 'Leave empty to use API model name')}
                                  onChange={(event) =>
                                    updateModel(provider.key, model.key, {
                                      displayName: event.target.value,
                                    })
                                  }
                                />
                              </label>
                              <label className={styles.checkbox}>
                                <input
                                  type="checkbox"
                                  checked={model.enabled}
                                  onChange={(event) =>
                                    updateModel(provider.key, model.key, {
                                      enabled: event.target.checked,
                                    })
                                  }
                                />
                                <span>{tr('在切换按钮中启用', 'Include in switch button')}</span>
                              </label>
                              <label className={styles.checkbox}>
                                <input
                                  type="checkbox"
                                  checked={model.supportsThinking}
                                  onChange={(event) =>
                                    updateModel(provider.key, model.key, {
                                      supportsThinking: event.target.checked,
                                    })
                                  }
                                />
                                <span>{tr('该模型支持 thinking 参数', 'This model supports thinking')}</span>
                              </label>
                              <p className={styles.hint}>
                                {tr(
                                  '仅当服务商文档声明支持思考/推理参数时勾选；勾选后若请求报错请取消勾选。',
                                  'Only enable this if the provider docs declare thinking/reasoning support; if requests fail after enabling it, turn it off.'
                                )}
                              </p>
                              <label className={styles.checkbox}>
                                <input
                                  type="checkbox"
                                  checked={model.vision}
                                  onChange={(event) =>
                                    updateModel(provider.key, model.key, {
                                      vision: event.target.checked,
                                    })
                                  }
                                />
                                <span>{tr('该模型支持图片输入', 'This model supports image input')}</span>
                              </label>
                              <div className={styles.modelBodyActions}>
                                <button
                                  type="button"
                                  className={styles.smallDanger}
                                  disabled={provider.models.length <= 1}
                                  onClick={() => removeModel(provider.key, model.key)}
                                >
                                  {tr('删除此模型', 'Delete this model')}
                                </button>
                              </div>
                            </div>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>

                  {test.candidates.length > 0 ? (
                    <div className={styles.candidateSection}>
                      <p className={styles.hint}>
                        {tr('接口返回的模型，点击即可添加：', 'Models returned by the endpoint; click to add:')}
                      </p>
                      <div className={styles.candidateList}>
                        {test.candidates.map((candidate) => {
                          const exists = provider.models.some(
                            (model) => model.apiModelId === candidate
                          )
                          return (
                            <button
                              key={candidate}
                              type="button"
                              className={styles.candidate}
                              disabled={exists}
                              onClick={() => addCandidate(provider.key, candidate)}
                            >
                              {exists ? `${candidate} · ${tr('已添加', 'Added')}` : `+ ${candidate}`}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ) : null}

                  <div className={styles.providerActions}>
                    <button
                      type="button"
                      className={styles.button}
                      disabled={test.busy || saving}
                      onClick={() => void testProvider(provider)}
                    >
                      {test.busy ? tr('测试中…', 'Testing…') : tr('测试连接', 'Test connection')}
                    </button>
                    <button
                      type="button"
                      className={styles.smallButton}
                      disabled={
                        test.toolBusy ||
                        test.busy ||
                        saving ||
                        provider.toolProtocol === 'none' ||
                        !isToolProtocolAllowed(provider.format, provider.toolProtocol)
                      }
                      onClick={() => void testProviderTools(provider)}
                    >
                      {test.toolBusy
                        ? tr('测试工具中…', 'Testing tools…')
                        : tr('测试工具调用', 'Test tool calls')}
                    </button>
                    <button
                      type="button"
                      className={styles.smallDanger}
                      onClick={() => removeProvider(provider.key)}
                    >
                      {tr('删除服务商', 'Delete provider')}
                    </button>
                  </div>
                  {test.status ? (
                    <p
                      className={styles.status}
                      data-error={test.status.error ? '' : undefined}
                      role="status"
                    >
                      {test.status.text}
                    </p>
                  ) : null}
                  {test.toolStatus ? (
                    <p
                      className={styles.status}
                      data-error={test.toolStatus.error ? '' : undefined}
                      role="status"
                    >
                      {test.toolStatus.text}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
      <button type="button" className={styles.addProviderRow} onClick={addProvider}>
        {tr('+ 添加外部服务商', '+ Add external provider')}
      </button>

      <div className={styles.defaultSection}>
        <div className={styles.sectionLabel}>{tr('新会话默认模型', 'Default model for new chats')}</div>
        <div className={styles.defaultBody}>
          <label className={styles.field}>
            <span>{tr('默认策略', 'Default policy')}</span>
            <select
              value={defaultTargetMode}
              onChange={(event) => setDefaultTargetMode(event.target.value as DefaultTargetMode)}
            >
              <option value="last-used">
                {tr('继承最后使用的模型', 'Use the most recently selected model')}
              </option>
              <option value="fixed">{tr('固定使用指定模型', 'Use a fixed model')}</option>
            </select>
          </label>
          {defaultTargetMode === 'fixed' ? (
            <label className={styles.field}>
              <span>{tr('固定默认模型', 'Fixed default model')}</span>
              <select
                value={targetValue(fixedTarget)}
                onChange={(event) => {
                  const target = parseTarget(event.target.value)
                  if (target) {
                    setFixedTarget(target)
                  }
                }}
              >
                {targets.map((target) => (
                  <option key={targetValue(target.target)} value={targetValue(target.target)}>
                    {formatChatTarget(target)}
                  </option>
                ))}
                {fixedTargetAvailable ? null : (
                  <option value={targetValue(fixedTarget)}>
                    {tr('DeepSeek deepseek-flash', 'DeepSeek deepseek-flash')}
                  </option>
                )}
              </select>
            </label>
          ) : null}
          <p className={styles.hint}>
            {tr(
              'DeepSeek 始终保留。固定目标不可用时，新会话会回落到当前可用模型。',
              'DeepSeek is always retained. If the fixed target becomes unavailable, new chats fall back to an available model.'
            )}
          </p>
        </div>
      </div>

      <div className={styles.saveSection}>
        <div className={styles.saveActions}>
          <button
            type="button"
            className={`${styles.button} ${styles.primary}`}
            disabled={saving}
            onClick={saveAll}
          >
            {saving
              ? tr('保存中…', 'Saving…')
              : tr('保存全部服务商与模型', 'Save all providers and models')}
          </button>
          {stored.providers.length > 0 ? (
            <button type="button" className={styles.smallDanger} onClick={clearExternal}>
              {tr('删除全部外部服务商', 'Remove all external providers')}
            </button>
          ) : null}
        </div>
        {status ? (
          <p className={styles.status} data-error={status.error ? '' : undefined} role="status">
            {status.text}
          </p>
        ) : null}
      </div>
    </div>
  )
}
