import { useMemo, useState } from 'react'
import type { ChatApiFormat } from '../../../services/api/chatConfig.js'
import {
  loadCatalog,
  refreshCatalog,
  type CatalogModel,
  type CatalogProvider,
  type ProviderCatalog,
} from '../../../services/providers/catalog.js'
import {
  buildEndpointFromBase,
  catalogBaseUrl,
  inferProviderImport,
} from '../../../services/providers/importRules.js'
import { fetchWithBearer } from '../../../services/providers/modelsFetch.js'
import { PROVIDER_PRESETS } from '../../../services/providers/presets.js'
import {
  parseCustomRegistry,
  registryProviderFormat,
  type RegistryProvider,
} from '../../../services/providers/registry.js'
import { useSettings } from '../../../services/settings.js'
import {
  ScrollingText,
  SettingsButton,
  SettingsDialog,
  SettingsField,
  SettingsInput,
  SettingsOverlay,
  settingsUiStyles as ui,
} from '../ui/index.js'
import styles from '../ExternalApiSettings.module.css'
import { draftKey } from './helpers.js'
import type { EditableProvider } from './types.js'

type Step = 'menu' | 'catalog' | 'registry' | 'configure'

/** 配置向导里正在编辑的待添加服务商 */
type PendingProvider = {
  name: string
  models: CatalogModel[]
  format: ChatApiFormat
  guessed: boolean
  unsupported?: 'proprietary-sdk' | 'unsupported-protocol'
}

const FORMAT_LABEL: Record<ChatApiFormat, string> = {
  chat: 'OpenAI Chat Completions',
  responses: 'OpenAI Responses',
  messages: 'Anthropic Messages',
}

const formatContext = (context: number): string => {
  if (context <= 0) {
    return ''
  }
  if (context >= 1024 * 1024) {
    return `${Math.round((context / (1024 * 1024)) * 10) / 10}M`
  }
  return `${Math.round(context / 1024)}K`
}

const defaultSelection = (models: CatalogModel[]): Record<string, boolean> => {
  if (models.length > 12) {
    return {}
  }
  const selected: Record<string, boolean> = {}
  for (const model of models) {
    selected[model.id] = true
  }
  return selected
}

const fromCatalogModel = (model: CatalogModel) => ({
  key: draftKey('new-model'),
  id: '',
  apiModelId: model.id,
  displayName: model.name || model.id,
  enabled: true,
  supportsThinking: model.reasoning,
  vision: model.vision,
  ...(model.context > 0 ? { contextWindow: model.context } : {}),
  ...(model.output && model.output > 0 ? { maxOutputTokens: model.output } : {}),
})

/** 添加服务商：选服务商（内置目录 / api.json / 手动）→ 配置 → 勾选模型 */
export const AddProviderDialog = ({
  onClose,
  onAdd,
  onManual,
}: {
  onClose: () => void
  onAdd: (provider: EditableProvider) => void
  onManual: () => void
}) => {
  const locale = useSettings((state) => state.locale)
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)

  const [step, setStep] = useState<Step>('menu')
  const [catalog, setCatalog] = useState<ProviderCatalog | null>(null)
  const [catalogBusy, setCatalogBusy] = useState(false)
  const [catalogError, setCatalogError] = useState('')
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState<PendingProvider | null>(null)
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [selected, setSelected] = useState<Record<string, boolean>>({})
  const [modelQuery, setModelQuery] = useState('')
  const [registryUrl, setRegistryUrl] = useState('')
  const [registryToken, setRegistryToken] = useState('')
  const [registryBusy, setRegistryBusy] = useState(false)
  const [registryError, setRegistryError] = useState('')
  const [registryProviders, setRegistryProviders] = useState<RegistryProvider[]>([])

  const ensureCatalog = async (refresh = false): Promise<ProviderCatalog | null> => {
    if (catalogBusy) {
      return catalog
    }
    if (catalog && !refresh) {
      return catalog
    }
    setCatalogBusy(true)
    setCatalogError('')
    try {
      const loaded = refresh ? await refreshCatalog() : await loadCatalog()
      setCatalog(loaded)
      return loaded
    } catch (error) {
      setCatalogError(
        tr(
          `列表加载失败：${error instanceof Error ? error.message : String(error)}`,
          `Could not load catalog: ${error instanceof Error ? error.message : String(error)}`
        )
      )
      return null
    } finally {
      setCatalogBusy(false)
    }
  }

  const configureCatalogProvider = (provider: CatalogProvider) => {
    const inference = inferProviderImport(provider)
    if (!inference.ok) {
      setPending({
        name: provider.name,
        models: provider.models,
        format: 'chat',
        guessed: false,
        unsupported: inference.reason,
      })
    } else {
      setPending({
        name: provider.name,
        models: provider.models,
        format: inference.format,
        guessed: inference.guessed,
      })
    }
    setBaseUrl(catalogBaseUrl(provider))
    setApiKey('')
    setSelected(defaultSelection(provider.models))
    setModelQuery('')
    setCatalogError('')
    setStep('configure')
  }

  const configureRegistryProvider = (provider: RegistryProvider) => {
    const format = registryProviderFormat(provider.type)
    const models: CatalogModel[] = provider.models.map((model) => ({
      id: model.id,
      name: model.name,
      context: model.context ?? 0,
      ...(model.output ? { output: model.output } : {}),
      reasoning: model.reasoning,
      tools: model.tools,
      vision: model.vision,
    }))
    if (!format) {
      setPending({
        name: provider.name,
        models,
        format: 'chat',
        guessed: false,
        unsupported: 'unsupported-protocol',
      })
    } else {
      setPending({ name: provider.name, models, format, guessed: false })
    }
    setBaseUrl(provider.api)
    setApiKey('')
    setSelected(defaultSelection(models))
    setModelQuery('')
    setRegistryError('')
    setStep('configure')
  }

  const loadRegistry = async () => {
    const url = registryUrl.trim()
    if (!/^https?:\/\//i.test(url)) {
      setRegistryError(tr('请填写有效的 api.json 地址', 'Enter a valid api.json URL'))
      return
    }
    setRegistryBusy(true)
    setRegistryError('')
    try {
      const response = await fetchWithBearer(url, registryToken.trim())
      if (!response.ok) {
        setRegistryError(
          tr(`加载失败：HTTP ${response.status}`, `Could not load: HTTP ${response.status}`)
        )
        return
      }
      const providers = parseCustomRegistry(response.body)
      if (providers.length === 0) {
        setRegistryProviders([])
        setRegistryError(
          tr('不是有效的 api.json（没有找到 providers）', 'Not a valid api.json (no providers found)')
        )
        return
      }
      setRegistryProviders(providers)
    } catch (error) {
      setRegistryError(
        tr(
          `加载失败：${error instanceof Error ? error.message : String(error)}`,
          `Could not load: ${error instanceof Error ? error.message : String(error)}`
        )
      )
    } finally {
      setRegistryBusy(false)
    }
  }

  const filteredProviders = useMemo(() => {
    const list = catalog?.providers ?? []
    const keyword = query.trim().toLowerCase()
    if (!keyword) {
      return list
    }
    return list.filter((provider) =>
      `${provider.id} ${provider.name} ${provider.npm}`.toLowerCase().includes(keyword)
    )
  }, [catalog, query])

  /** 目录列表：无搜索词时把常用预设排在前面，其余按名称排 */
  const catalogSections = useMemo(() => {
    const searching = query.trim() !== ''
    const list = filteredProviders
    if (searching) {
      return [{ title: '', providers: list }]
    }
    const byId = new Map(list.map((provider) => [provider.id, provider]))
    const pinned: CatalogProvider[] = []
    for (const preset of PROVIDER_PRESETS) {
      const provider = byId.get(preset.catalogId)
      if (provider) {
        pinned.push(provider)
        byId.delete(preset.catalogId)
      }
    }
    const rest = [...byId.values()]
    const sections: { title: string; providers: CatalogProvider[] }[] = []
    if (pinned.length > 0) {
      sections.push({ title: tr('常用', 'Popular'), providers: pinned })
    }
    if (rest.length > 0) {
      sections.push({ title: tr('全部服务商', 'All providers'), providers: rest })
    }
    return sections
  }, [filteredProviders, query, tr])

  const filteredModels = useMemo(() => {
    const list = pending?.models ?? []
    const keyword = modelQuery.trim().toLowerCase()
    if (!keyword) {
      return list
    }
    return list.filter((model) => `${model.id} ${model.name}`.toLowerCase().includes(keyword))
  }, [pending, modelQuery])

  const selectedCount = useMemo(() => Object.values(selected).filter(Boolean).length, [selected])

  const submit = () => {
    if (!pending || pending.unsupported) {
      return
    }
    const endpoint = buildEndpointFromBase(baseUrl, pending.format)
    const models = pending.models.filter((model) => selected[model.id])
    if (!endpoint || models.length === 0) {
      return
    }
    onAdd({
      key: draftKey('new-provider'),
      id: '',
      name: pending.name,
      endpoint,
      format: pending.format,
      apiKey: apiKey.trim(),
      toolProtocol: 'none',
      models: models.map(fromCatalogModel),
    })
  }

  if (step === 'configure') {
    const unsupportedText =
      pending?.unsupported === 'proprietary-sdk'
        ? tr(
            '该服务商使用专有 SDK（Amazon Bedrock / Cohere），暂不支持直接接入。',
            'This provider uses a proprietary SDK (Amazon Bedrock / Cohere) and is not supported.'
          )
        : tr(
            '该服务商使用 Google Gemini / Vertex 协议，本 App 暂不支持。',
            'This provider uses the Google Gemini / Vertex protocol, which this app does not support.'
          )
    return (
      <SettingsOverlay onDismiss={onClose}>
        <SettingsDialog
          title={pending?.name ?? tr('添加服务商', 'Add provider')}
          actions={
            <>
              <button type="button" className={ui.dialogButton} onClick={() => setStep('catalog')}>
                {tr('返回', 'Back')}
              </button>
              <button
                type="button"
                className={ui.dialogButton}
                disabled={Boolean(pending?.unsupported) || selectedCount === 0 || !baseUrl.trim()}
                onClick={submit}
              >
                {tr(`添加 ${selectedCount} 个模型`, `Add ${selectedCount} model(s)`)}
              </button>
            </>
          }
        >
          {pending?.unsupported ? (
            <p className={styles.dialogHint} data-warning="">
              {unsupportedText}
            </p>
          ) : (
            <>
              <div className={styles.dialogFields}>
                <SettingsField
                  label={tr('接口地址', 'Endpoint (base URL)')}
                  hint={tr(
                    `保存时按协议补全：${FORMAT_LABEL[pending?.format ?? 'chat']}`,
                    `Completed on save: ${FORMAT_LABEL[pending?.format ?? 'chat']}`
                  )}
                  warning={
                    baseUrl.trim()
                      ? undefined
                      : tr('列表里没有接口地址，请手动填写。', 'No endpoint in the list; enter it manually.')
                  }
                >
                  <SettingsInput
                    value={baseUrl}
                    inputMode="url"
                    spellCheck={false}
                    placeholder="https://api.example.com/v1"
                    onChange={(event) => setBaseUrl(event.target.value)}
                  />
                </SettingsField>
                <SettingsField label={tr('API Key', 'API key')}>
                  <SettingsInput
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={apiKey}
                    onChange={(event) => setApiKey(event.target.value)}
                  />
                </SettingsField>
              </div>
              {pending?.guessed ? (
                <p className={styles.dialogHint} data-warning="">
                  {tr(
                    `协议按名称推断为 ${FORMAT_LABEL[pending.format]}，如不对可在保存前改。`,
                    `Protocol was guessed as ${FORMAT_LABEL[pending.format]}; adjust it before saving if needed.`
                  )}
                </p>
              ) : null}
              <div className={styles.pickToolbar}>
                <SettingsButton
                  small
                  onClick={() => {
                    const next: Record<string, boolean> = {}
                    for (const model of filteredModels) {
                      next[model.id] = true
                    }
                    setSelected(next)
                  }}
                >
                  {tr('全选', 'Select all')}
                </SettingsButton>
                <SettingsButton small onClick={() => setSelected({})}>
                  {tr('清空', 'Clear')}
                </SettingsButton>
                <SettingsButton
                  small
                  variant="ghost"
                  onClick={() => {
                    const next: Record<string, boolean> = {}
                    for (const model of filteredModels.slice(0, 5)) {
                      next[model.id] = true
                    }
                    setSelected(next)
                  }}
                >
                  {tr('选前 5 个', 'First 5')}
                </SettingsButton>
              </div>
              <SettingsInput
                value={modelQuery}
                placeholder={tr(
                  `搜索模型（共 ${pending?.models.length ?? 0} 个）`,
                  `Search models (${pending?.models.length ?? 0})`
                )}
                spellCheck={false}
                onChange={(event) => setModelQuery(event.target.value)}
              />
              <div className={styles.modelPickList}>
                {filteredModels.map((model) => (
                  <label className={styles.modelPickRow} key={model.id}>
                    <input
                      type="checkbox"
                      checked={selected[model.id] === true}
                      onChange={(event) =>
                        setSelected((previous) => ({
                          ...previous,
                          [model.id]: event.target.checked,
                        }))
                      }
                    />
                    <span className={styles.modelPickMain}>
                      <span className={styles.modelPickName}>{model.id}</span>
                      <span className={styles.modelPickMeta}>
                        {[
                          model.context > 0 ? formatContext(model.context) : '',
                          model.reasoning ? 'thinking' : '',
                          model.vision ? tr('图片', 'vision') : '',
                          model.tools ? 'tools' : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </>
          )}
        </SettingsDialog>
      </SettingsOverlay>
    )
  }

  if (step === 'catalog') {
    return (
      <SettingsOverlay onDismiss={onClose}>
        <SettingsDialog
          title={tr('选择服务商', 'Choose a provider')}
          actions={
            <>
              <button type="button" className={ui.dialogButton} onClick={() => setStep('menu')}>
                {tr('返回', 'Back')}
              </button>
              <button
                type="button"
                className={ui.dialogButton}
                disabled={catalogBusy}
                onClick={() => void ensureCatalog(true)}
              >
                {catalogBusy ? tr('刷新中…', 'Refreshing…') : tr('刷新列表', 'Refresh')}
              </button>
            </>
          }
        >
          <SettingsInput
            value={query}
            placeholder={tr('搜索服务商…', 'Search providers…')}
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
          />
          <p className={styles.dialogHint}>
            {catalog
              ? tr(
                  `共 ${catalog.providers.length} 家服务商 · 列表日期 ${catalog.updatedAt}${catalog.source === 'remote' ? ' · 已联网更新' : ''}`,
                  `${catalog.providers.length} providers · list date ${catalog.updatedAt}${catalog.source === 'remote' ? ' · updated online' : ''}`
                )
              : tr('正在加载服务商列表…', 'Loading providers…')}
          </p>
          {catalogError ? (
            <p className={ui.status} data-error="" role="alert">
              {catalogError}
            </p>
          ) : null}
          {catalogSections.map((section) => (
            <div key={section.title || 'all'}>
              {section.title ? (
                <p className={styles.catalogSection}>{section.title}</p>
              ) : null}
              <div className={styles.addList}>
                {section.providers.map((provider) => (
                  <button
                    key={`${section.title}-${provider.id}`}
                    type="button"
                    className={styles.addItem}
                    onClick={() => configureCatalogProvider(provider)}
                  >
                    <span className={styles.addItemMain}>
                      <span className={styles.addItemName}>
                        <ScrollingText>{provider.name}</ScrollingText>
                      </span>
                      <span className={styles.addItemMeta}>
                        {[
                          provider.id,
                          `${provider.models.length} ${tr('个模型', 'models')}`,
                          provider.api ? '' : tr('需填地址', 'needs endpoint'),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </SettingsDialog>
      </SettingsOverlay>
    )
  }

  if (step === 'registry') {
    return (
      <SettingsOverlay onDismiss={onClose}>
        <SettingsDialog
          title={tr('粘贴 api.json 地址', 'Paste an api.json URL')}
          actions={
            <>
              <button type="button" className={ui.dialogButton} onClick={() => setStep('menu')}>
                {tr('返回', 'Back')}
              </button>
              <button
                type="button"
                className={ui.dialogButton}
                disabled={registryBusy}
                onClick={() => void loadRegistry()}
              >
                {registryBusy ? tr('加载中…', 'Loading…') : tr('加载', 'Load')}
              </button>
            </>
          }
        >
          <div className={styles.dialogFields}>
            <SettingsField label={tr('api.json 地址', 'api.json URL')}>
              <SettingsInput
                value={registryUrl}
                inputMode="url"
                spellCheck={false}
                placeholder="https://registry.example.com/api.json"
                onChange={(event) => setRegistryUrl(event.target.value)}
              />
            </SettingsField>
            <SettingsField label={tr('访问令牌（可选）', 'Bearer token (optional)')}>
              <SettingsInput
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={registryToken}
                onChange={(event) => setRegistryToken(event.target.value)}
              />
            </SettingsField>
          </div>
          {registryError ? (
            <p className={ui.status} data-error="" role="alert">
              {registryError}
            </p>
          ) : null}
          {registryProviders.length > 0 ? (
            <div className={styles.addList}>
              {registryProviders.map((provider) => (
                <button
                  key={provider.id}
                  type="button"
                  className={styles.addItem}
                  onClick={() => configureRegistryProvider(provider)}
                >
                  <span className={styles.addItemMain}>
                    <span className={styles.addItemName}>
                      <ScrollingText>{provider.name}</ScrollingText>
                    </span>
                    <span className={styles.addItemMeta}>
                      {[
                        provider.id,
                        provider.type || 'unknown',
                        `${provider.models.length} ${tr('个模型', 'models')}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className={styles.dialogHint}>
              {tr(
                '填一个 api.json 地址，加载后从列表里选要添加的服务商。',
                'Enter an api.json URL, then pick a provider from the list.'
              )}
            </p>
          )}
        </SettingsDialog>
      </SettingsOverlay>
    )
  }

  return (
    <SettingsOverlay onDismiss={onClose}>
      <SettingsDialog
        title={tr('添加外部服务商', 'Add external provider')}
        actions={
          <button type="button" className={ui.dialogButton} onClick={onClose}>
            {tr('取消', 'Cancel')}
          </button>
        }
      >
        <div className={styles.addList}>
          <button
            type="button"
            className={styles.addItem}
            onClick={() => {
              void ensureCatalog()
              setStep('catalog')
            }}
          >
            <span className={styles.addItemMain}>
              <span className={styles.addItemName}>
                <ScrollingText>{tr('选择服务商', 'Choose a provider')}</ScrollingText>
              </span>
              <span className={styles.addItemMeta}>
                {tr(
                  '内置 330 家服务商（含常用），自动带出接口地址和模型',
                  '330 built-in providers (incl. popular); fills endpoint and models'
                )}
              </span>
            </span>
          </button>
          <button type="button" className={styles.addItem} onClick={() => setStep('registry')}>
            <span className={styles.addItemMain}>
              <span className={styles.addItemName}>
                <ScrollingText>{tr('粘贴 api.json 地址', 'Paste an api.json URL')}</ScrollingText>
              </span>
              <span className={styles.addItemMeta}>
                {tr('用别人给的服务商清单导入', 'Import from a shared provider list')}
              </span>
            </span>
          </button>
          <button
            type="button"
            className={styles.addItem}
            onClick={() => {
              onManual()
              onClose()
            }}
          >
            <span className={styles.addItemMain}>
              <span className={styles.addItemName}>
                <ScrollingText>{tr('手动填写', 'Fill in manually')}</ScrollingText>
              </span>
              <span className={styles.addItemMeta}>
                {tr('自己填接口地址、协议和模型', 'Enter endpoint, protocol and models yourself')}
              </span>
            </span>
          </button>
        </div>
      </SettingsDialog>
    </SettingsOverlay>
  )
}
