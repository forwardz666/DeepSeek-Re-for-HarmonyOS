import { useState } from 'react'
import { streamChatMessage } from '../../../services/api/client.js'
import {
  externalModelsEndpoint,
  parseChatEndpoint,
  type ChatApiFormat,
  type ChatConfig,
  type ExternalToolProtocol,
} from '../../../services/api/chatConfig.js'
import { useSettings, setChatCatalog } from '../../../services/settings.js'
import { useTranslate } from '../../../i18n/index.js'
import {
  SettingsButton,
  SettingsCheckbox,
  SettingsField,
  SettingsGroup,
  SettingsInput,
  SettingsNote,
  SettingsRow,
  SettingsSelect,
  settingsUiStyles as ui,
} from '../ui/index.js'
import styles from '../ExternalApiSettings.module.css'
import { DeepSeekDetail } from './DeepSeekDetail.js'
import { emptyModel } from './helpers.js'
import { ProviderSaveBar } from './SaveBar.js'
import {
  TOOL_PROTOCOL_BY_FORMAT,
  endpointMayBeIncomplete,
  isThinkingRelatedMessage,
  isToolProtocolAllowed,
} from './testConnection.js'
import { fetchModelList, modelsBaseFromEndpoint } from '../../../services/providers/modelsFetch.js'
import { useProviderDraft } from './draftStore.js'
import type { EditableModel, EditableProvider, ProviderTestState } from './types.js'

/** 服务商详情页：DeepSeek 走内置详情，外部服务商走可编辑详情 */
export const ProviderDetail = ({
  providerKey,
  onBack,
}: {
  providerKey: string
  onBack: () => void
}) => {
  if (providerKey === 'deepseek') {
    return <DeepSeekDetail />
  }
  return <ExternalProviderDetail providerKey={providerKey} onBack={onBack} />
}

/** 外部服务商详情：基本设置 + 模型 + 折叠的「高级设置」+ 删除 */
const ExternalProviderDetail = ({
  providerKey,
  onBack,
}: {
  providerKey: string
  onBack: () => void
}) => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)
  const providers = useProviderDraft((state) => state.providers)
  const setProviders = useProviderDraft((state) => state.setProviders)
  const provider = providers.find((item) => item.key === providerKey)

  const [test, setTest] = useState<ProviderTestState>({ busy: false, candidates: [] })
  const [expandedModel, setExpandedModel] = useState<string | null>(null)
  const [advanced, setAdvanced] = useState(false)

  if (!provider) {
    return <SettingsNote>{tr('这个服务商已经被删除了。', 'This provider has been removed.')}</SettingsNote>
  }

  const patchProvider = (patch: Partial<EditableProvider>) => {
    setProviders((previous) =>
      previous.map((item) => (item.key === providerKey ? { ...item, ...patch } : item))
    )
  }

  const patchModel = (modelKey: string, patch: Partial<EditableModel>) => {
    setProviders((previous) =>
      previous.map((item) =>
        item.key === providerKey
          ? {
              ...item,
              models: item.models.map((model) =>
                model.key === modelKey ? { ...model, ...patch } : model
              ),
            }
          : item
      )
    )
  }

  const addModel = () => {
    const model = emptyModel()
    setProviders((previous) =>
      previous.map((item) =>
        item.key === providerKey ? { ...item, models: [...item.models, model] } : item
      )
    )
    setExpandedModel(model.key)
  }

  const removeModel = (modelKey: string) => {
    const target = provider.models.find((model) => model.key === modelKey)
    if (provider.id && target?.id) {
      const catalog = useSettings.getState().chatCatalog
      setChatCatalog({
        ...catalog,
        models: catalog.models.filter(
          (model) => !(model.providerId === provider.id && model.id === target.id)
        ),
      })
    }
    setProviders((previous) =>
      previous.map((item) =>
        item.key === providerKey && item.models.length > 1
          ? { ...item, models: item.models.filter((model) => model.key !== modelKey) }
          : item
      )
    )
    setExpandedModel((current) => (current === modelKey ? null : current))
  }

  const addCandidate = (apiModelId: string) => {
    if (provider.models.some((model) => model.apiModelId === apiModelId)) {
      return
    }
    const model: EditableModel = { ...emptyModel(), apiModelId, displayName: apiModelId }
    setProviders((previous) =>
      previous.map((item) =>
        item.key === providerKey ? { ...item, models: [...item.models, model] } : item
      )
    )
    setExpandedModel(model.key)
  }

  const removeProvider = () => {
    if (provider.id) {
      const catalog = useSettings.getState().chatCatalog
      setChatCatalog({
        ...catalog,
        providers: catalog.providers.filter((item) => item.id !== provider.id),
        models: catalog.models.filter((model) => model.providerId !== provider.id),
      })
    }
    setProviders((previous) => previous.filter((item) => item.key !== providerKey))
    onBack()
  }

  const testProvider = async () => {
    const endpoint = parseChatEndpoint(provider.endpoint)
    if (!provider.name.trim() || !endpoint || !provider.apiKey.trim()) {
      setTest({
        busy: false,
        candidates: [],
        status: {
          error: true,
          text: tr(
            '请先填写服务商名称、接口地址和 API Key。',
            'Fill in the provider name, endpoint and API key first.'
          ),
        },
      })
      return
    }
    setTest({
      busy: true,
      candidates: [],
      status: { error: false, text: tr('正在测试连接…', 'Testing connection…') },
    })
    const result = await fetchModelList(modelsBaseFromEndpoint(endpoint), provider.apiKey.trim())
    if (result.ok) {
      setTest({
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
      })
      return
    }
    const raw =
      result.error === 'auth'
        ? tr(
            `鉴权失败（HTTP ${result.status}），请检查 API Key。`,
            `Authentication failed (HTTP ${result.status}); check the API key.`
          )
        : result.message || `HTTP ${result.status}`
    const thinkingHint = isThinkingRelatedMessage(raw) ? t('thinkingUnsupportedHint') : ''
    const text = thinkingHint ? `${raw} ${thinkingHint}` : raw
    setTest({
      busy: false,
      candidates: [],
      status: { error: true, text: tr(`连接失败：${text}`, `Connection failed: ${text}`) },
    })
  }

  const testProviderTools = async () => {
    const model = provider.models.find((item) => item.enabled) ?? provider.models[0]
    const supported =
      isToolProtocolAllowed(provider.format, provider.toolProtocol) &&
      provider.toolProtocol !== 'none'
    if (!supported || !model || !provider.apiKey.trim()) {
      setTest((previous) => ({
        ...previous,
        toolBusy: false,
        toolStatus: {
          error: true,
          text: tr(
            '当前接口格式、工具协议或 API Key 不完整。',
            'The API format, tool protocol or API key is incomplete.'
          ),
        },
      }))
      return
    }
    setTest((previous) => ({
      ...previous,
      toolBusy: true,
      toolStatus: { error: false, text: tr('正在测试工具调用…', 'Testing tool calls…') },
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
          messages: [
            { role: 'user', content: 'Search the web for example.com and report the result.' },
          ],
          thinking: { type: 'disabled' },
          search: true,
        } as never,
        controller.signal,
        async () => [],
        `test-${provider.id}`
      )
      for await (const event of events) {
        if (event.type === 'external_search_status' && event.status === 'searching') {
          detected = true
          break
        }
      }
      setTest((previous) => ({
        ...previous,
        toolBusy: false,
        toolStatus: {
          error: !detected,
          text: detected
            ? tr('工具调用成功：模型已发起 web_search。', 'Tool support confirmed: model called web_search.')
            : tr(
                '模型没有发起标准 web_search 工具调用。',
                'The model did not issue a standard web_search tool call.'
              ),
        },
      }))
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error)
      const thinkingHint = isThinkingRelatedMessage(raw) ? ` ${t('thinkingUnsupportedHint')}` : ''
      setTest((previous) => ({
        ...previous,
        toolBusy: false,
        toolStatus: {
          error: true,
          text: controller.signal.aborted
            ? tr('工具测试超时。', 'Tool test timed out.')
            : tr(`工具测试失败：${raw}${thinkingHint}`, `Tool test failed: ${raw}${thinkingHint}`),
        },
      }))
    } finally {
      window.clearTimeout(timer)
      controller.abort()
    }
  }

  const modelsUrl = externalModelsEndpoint(provider.endpoint)

  return (
    <>
      <SettingsGroup label={tr('服务商', 'Provider')}>
        <div className={styles.formBody}>
          <SettingsField label={tr('名称', 'Name')}>
            <SettingsInput
              value={provider.name}
              placeholder={tr('例如 LongCat', 'e.g. LongCat')}
              onChange={(event) => patchProvider({ name: event.target.value })}
            />
          </SettingsField>
          <SettingsField
            label={tr('接口地址', 'Endpoint')}
            warning={
              endpointMayBeIncomplete(provider.endpoint)
                ? tr('地址可能不完整，可用「测试连接」验证。', 'This address may be incomplete; verify with Test connection.')
                : undefined
            }
          >
            <SettingsInput
              value={provider.endpoint}
              inputMode="url"
              spellCheck={false}
              placeholder="https://api.example.com/v1/chat/completions"
              onChange={(event) => patchProvider({ endpoint: event.target.value })}
            />
          </SettingsField>
          <SettingsField label={tr('协议格式', 'Protocol')}>
            <SettingsSelect
              value={provider.format}
              onChange={(event) =>
                // 切换格式时重置工具协议，避免留下不匹配组合。
                patchProvider({
                  format: event.target.value as ChatApiFormat,
                  toolProtocol: 'none',
                })
              }
            >
              <option value="chat">OpenAI Chat Completions</option>
              <option value="responses">OpenAI Responses</option>
              <option value="messages">Anthropic Messages</option>
            </SettingsSelect>
          </SettingsField>
          <SettingsField label={tr('API Key', 'API key')}>
            <SettingsInput
              type="password"
              autoComplete="off"
              value={provider.apiKey}
              onChange={(event) => patchProvider({ apiKey: event.target.value })}
            />
          </SettingsField>
        </div>
      </SettingsGroup>

      <SettingsGroup
        label={tr(
          `模型（${provider.models.length} 个 · ${provider.models.filter((model) => model.enabled).length} 启用）`,
          `Models (${provider.models.length} · ${provider.models.filter((model) => model.enabled).length} on)`
        )}
      >
        {provider.models.map((model) => {
          const open = expandedModel === model.key
          const label =
            model.displayName.trim() || model.apiModelId || tr('未命名模型', 'Unnamed model')
          // 显示名和 API 模型名一样时不重复显示副标题，让列表更紧凑
          const description =
            label === model.apiModelId
              ? undefined
              : model.apiModelId || tr('未填写 API 模型名称', 'API model name missing')
          return (
            <div key={model.key}>
              <SettingsRow
                label={label}
                description={description}
                value={model.enabled ? tr('启用', 'On') : tr('停用', 'Off')}
                onClick={() => setExpandedModel((current) => (current === model.key ? null : model.key))}
              />
              {open ? (
                <div className={styles.rowBody}>
                  <SettingsField label={tr('API 模型名称', 'API model name')}>
                    <SettingsInput
                      value={model.apiModelId}
                      spellCheck={false}
                      placeholder="LongCat-2.5"
                      onChange={(event) => patchModel(model.key, { apiModelId: event.target.value })}
                    />
                  </SettingsField>
                  <SettingsField label={tr('显示名称', 'Display name')}>
                    <SettingsInput
                      value={model.displayName}
                      spellCheck={false}
                      placeholder={tr('留空则用模型名', 'Defaults to model name')}
                      onChange={(event) => patchModel(model.key, { displayName: event.target.value })}
                    />
                  </SettingsField>
                  <SettingsCheckbox
                    label={tr('在切换按钮中启用', 'Include in switch button')}
                    checked={model.enabled}
                    onChange={(checked) => patchModel(model.key, { enabled: checked })}
                  />
                  <SettingsCheckbox
                    label={tr('支持 thinking（文档声明支持再勾；报错请取消）', 'Supports thinking (uncheck if requests fail)')}
                    checked={model.supportsThinking}
                    onChange={(checked) => patchModel(model.key, { supportsThinking: checked })}
                  />
                  <SettingsCheckbox
                    label={tr('支持图片输入', 'Supports image input')}
                    checked={model.vision}
                    onChange={(checked) => patchModel(model.key, { vision: checked })}
                  />
                  <div className={styles.actionsRow}>
                    <SettingsButton
                      small
                      variant="danger"
                      disabled={provider.models.length <= 1}
                      onClick={() => removeModel(model.key)}
                    >
                      {tr('删除此模型', 'Delete this model')}
                    </SettingsButton>
                  </div>
                </div>
              ) : null}
            </div>
          )
        })}
        <SettingsRow label={tr('+ 添加模型', '+ Add model')} arrow={false} onClick={addModel} />
      </SettingsGroup>

      <ProviderSaveBar />

      <SettingsGroup>
        <SettingsRow
          label={tr('高级设置（联网搜索、连接测试）', 'Advanced (web search, connection test)')}
          arrow={false}
          control={
            <span className={ui.chevron} data-open={advanced ? '' : undefined} aria-hidden="true">
              ›
            </span>
          }
          onClick={() => setAdvanced((current) => !current)}
        />
        {advanced ? (
          <div className={styles.rowBody}>
            <SettingsField
              label={tr('联网搜索工具协议', 'Web search tool protocol')}
              hint={tr(
                '联网搜索由 App 调用 DeepSeek Search API；未配置 DeepSeek API Key 时会失败。协议格式与工具协议不匹配时，保存会自动切回「不支持联网搜索」。',
                'Web search runs through the DeepSeek Search API and fails without a DeepSeek API key. Saving resets a mismatch to "Web search not supported".'
              )}
            >
              <SettingsSelect
                value={provider.toolProtocol}
                onChange={(event) =>
                  patchProvider({ toolProtocol: event.target.value as ExternalToolProtocol })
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
              </SettingsSelect>
            </SettingsField>
            <div className={styles.actionsRow}>
              <SettingsButton disabled={test.busy} onClick={() => void testProvider()}>
                {test.busy ? tr('测试中…', 'Testing…') : tr('测试连接', 'Test connection')}
              </SettingsButton>
              <SettingsButton
                small
                disabled={
                  test.toolBusy ||
                  test.busy ||
                  provider.toolProtocol === 'none' ||
                  !isToolProtocolAllowed(provider.format, provider.toolProtocol)
                }
                onClick={() => void testProviderTools()}
              >
                {test.toolBusy
                  ? tr('测试工具中…', 'Testing tools…')
                  : tr('测试工具调用', 'Test tool calls')}
              </SettingsButton>
            </div>
            {modelsUrl ? null : (
              <p className={ui.fieldHint} data-warning="">
                {tr('接口地址无法推导 /models，测试连接会先失败。', 'Cannot derive /models from this endpoint.')}
              </p>
            )}
            {test.status ? (
              <p className={ui.status} data-error={test.status.error ? '' : undefined} role="status">
                {test.status.text}
              </p>
            ) : null}
            {test.toolStatus ? (
              <p
                className={ui.status}
                data-error={test.toolStatus.error ? '' : undefined}
                role="status"
              >
                {test.toolStatus.text}
              </p>
            ) : null}
            {test.candidates.length > 0 ? (
              <div className={styles.candidateSection}>
                <p className={styles.candidateHint}>
                  {tr('接口返回的模型，点击即可添加：', 'Models returned by the endpoint; click to add:')}
                </p>
                <div className={ui.chips}>
                  {test.candidates.map((candidate) => {
                    const exists = provider.models.some((model) => model.apiModelId === candidate)
                    return (
                      <button
                        key={candidate}
                        type="button"
                        className={ui.chip}
                        disabled={exists}
                        onClick={() => addCandidate(candidate)}
                      >
                        {exists ? `${candidate} · ${tr('已添加', 'Added')}` : `+ ${candidate}`}
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </SettingsGroup>

      <SettingsGroup label={tr('危险操作', 'Danger zone')}>
        <SettingsRow
          label={tr('删除服务商', 'Delete provider')}
          danger
          arrow={false}
          onClick={removeProvider}
        />
      </SettingsGroup>
    </>
  )
}
