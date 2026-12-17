import { useState } from 'react'
import { android } from '../../../app/android.js'
import { useTranslate } from '../../../i18n/index.js'
import {
  DEEPSEEK_MODELS,
  makeExternalModelId,
  DEEPSEEK_PROVIDER_ID,
  type ChatModelConfig,
} from '../../../services/api/chatConfig.js'
import { useSettings, setChatCatalog } from '../../../services/settings.js'
import { showToast } from '../../base/toastState.js'
import { useApiKeyForm } from '../useApiKeyForm.js'
import {
  SettingsButton,
  SettingsCheckbox,
  SettingsField,
  SettingsGroup,
  SettingsInput,
  SettingsRow,
  settingsUiStyles as ui,
} from '../ui/index.js'
import styles from '../ExternalApiSettings.module.css'
import { ProviderSaveBar } from './SaveBar.js'
import { isThinkingRelatedMessage } from './testConnection.js'
import type { DeepSeekModelPatch, ProviderTestState } from './types.js'
import { testDirect, testNative } from './testConnection.js'
import { API_ORIGIN } from '../../../services/api/client.js'

/** DeepSeek（内置服务商）详情：只读接口信息 + API Key + 模型列表 */
export const DeepSeekDetail = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)
  const stored = useSettings((state) => state.chatCatalog)
  const deepseekKey = useSettings((state) => state.apiKey)
  const keyForm = useApiKeyForm()

  const [test, setTest] = useState<ProviderTestState>({ busy: false, candidates: [] })
  const [expandedModel, setExpandedModel] = useState<string | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [apiModelId, setApiModelId] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [thinking, setThinking] = useState(false)
  const [vision, setVision] = useState(false)

  const models: ChatModelConfig[] = [...DEEPSEEK_MODELS, ...stored.deepseekCustomModels]
  const enabledState = stored.deepseekModels
  const enabledCount = DEEPSEEK_MODELS.filter((model) =>
    enabledState.some((state) => state.id === model.id && state.enabled)
  ).length

  const keyCause =
    keyForm.cause instanceof Error
      ? keyForm.cause.message
      : keyForm.cause === undefined
        ? ''
        : String(keyForm.cause)

  const testConnection = async () => {
    const key = keyForm.value.trim() || deepseekKey || ''
    if (!key) {
      setTest({
        busy: false,
        candidates: [],
        status: {
          error: true,
          text: tr('请先输入或保存 DeepSeek API Key', 'Enter or save a DeepSeek API key first'),
        },
      })
      return
    }
    setTest({
      busy: true,
      candidates: [],
      status: { error: false, text: tr('正在测试连接…', 'Testing connection…') },
    })
    try {
      const url = `${API_ORIGIN}/models`
      const result = android?.testExternalApi ? await testNative(url, key) : await testDirect(url, key)
      setTest({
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
      const hint = isThinkingRelatedMessage(raw) ? t('thinkingUnsupportedHint') : ''
      setTest({
        busy: false,
        candidates: [],
        status: {
          error: true,
          text: tr(`连接失败：${raw}${hint ? ` ${hint}` : ''}`, `Connection failed: ${raw}${hint ? ` ${hint}` : ''}`),
        },
      })
    }
  }

  const togglePresetModel = (modelId: string, enabled: boolean) => {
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

  const addCandidate = (candidate: string) => {
    if (models.some((model) => model.apiModelId === candidate)) {
      return
    }
    const usedIds = new Set(models.map((model) => model.id))
    let id = makeExternalModelId(DEEPSEEK_PROVIDER_ID, candidate)
    let suffix = 2
    const base = id
    while (usedIds.has(id)) {
      id = `${base}-${suffix}`
      suffix += 1
    }
    const model: ChatModelConfig = {
      id,
      providerId: DEEPSEEK_PROVIDER_ID,
      apiModelId: candidate,
      displayName: candidate,
      enabled: true,
      capabilities: { thinking: false, vision: false },
    }
    if (!setChatCatalog({ ...stored, deepseekCustomModels: [...stored.deepseekCustomModels, model] })) {
      showToast(tr('添加 DeepSeek 模型失败', 'Could not add DeepSeek model'))
      return
    }
    setExpandedModel(model.id)
    showToast(tr('DeepSeek 模型已添加', 'DeepSeek model added'))
  }

  const addCustomModel = () => {
    const id = apiModelId.trim()
    if (!id) {
      showToast(tr('请填写 DeepSeek 模型名称', 'Enter a DeepSeek model name'))
      return
    }
    if (models.some((model) => model.apiModelId === id)) {
      showToast(tr('该 DeepSeek 模型已存在', 'This DeepSeek model already exists'))
      return
    }
    const usedIds = new Set(models.map((model) => model.id))
    let modelId = makeExternalModelId(DEEPSEEK_PROVIDER_ID, id)
    let suffix = 2
    const base = modelId
    while (usedIds.has(modelId)) {
      modelId = `${base}-${suffix}`
      suffix += 1
    }
    const model: ChatModelConfig = {
      id: modelId,
      providerId: DEEPSEEK_PROVIDER_ID,
      apiModelId: id,
      displayName: displayName.trim() || id,
      enabled: true,
      capabilities: { thinking, vision },
    }
    if (!setChatCatalog({ ...stored, deepseekCustomModels: [...stored.deepseekCustomModels, model] })) {
      showToast(tr('添加 DeepSeek 模型失败', 'Could not add DeepSeek model'))
      return
    }
    setApiModelId('')
    setDisplayName('')
    setThinking(false)
    setVision(false)
    setShowAdd(false)
    showToast(tr('DeepSeek 模型已添加', 'DeepSeek model added'))
  }

  const removeCustomModel = (modelId: string) => {
    setChatCatalog({
      ...stored,
      deepseekCustomModels: stored.deepseekCustomModels.filter((model) => model.id !== modelId),
    })
  }

  const updateCustomModel = (modelId: string, patch: DeepSeekModelPatch) => {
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

  return (
    <>
      <SettingsGroup label={tr('服务商', 'Provider')}>
        <SettingsRow label={tr('名称', 'Name')} value="DeepSeek" arrow={false} />
        <SettingsRow
          label={tr('接口地址', 'Endpoint')}
          value="https://api.deepseek.com"
          arrow={false}
        />
        <SettingsRow label={tr('协议格式', 'Protocol')} value="Anthropic Messages" arrow={false} />
      </SettingsGroup>

      <SettingsGroup label="API Key">
        <div className={styles.formBody}>
          <SettingsField label="API Key">
            <SettingsInput
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={
                deepseekKey
                  ? tr(`已保存 ••••••${deepseekKey.slice(-4)}`, `Saved ••••••${deepseekKey.slice(-4)}`)
                  : tr('输入 DeepSeek API Key', 'Enter DeepSeek API Key')
              }
              value={keyForm.value}
              onChange={(event) => keyForm.setValue(event.target.value)}
            />
          </SettingsField>
          {keyForm.error ? (
            <p className={ui.status} data-error="" role="alert">
              {keyForm.error}
            </p>
          ) : null}
          {keyForm.cause !== undefined && isThinkingRelatedMessage(keyCause) ? (
            <p className={ui.fieldHint} data-warning="">
              {t('thinkingUnsupportedHint')}
            </p>
          ) : null}
          <div className={styles.actionsRow}>
            <SettingsButton disabled={test.busy} onClick={() => void testConnection()}>
              {test.busy ? tr('测试中…', 'Testing…') : tr('测试连接', 'Test connection')}
            </SettingsButton>
            <SettingsButton
              disabled={!keyForm.value.trim() || keyForm.verifying}
              onClick={() => void keyForm.submit()}
            >
              {keyForm.verifying
                ? tr('验证中…', 'Verifying…')
                : tr('保存并验证 API Key', 'Save and verify API key')}
            </SettingsButton>
          </div>
          {test.status ? (
            <p className={ui.status} data-error={test.status.error ? '' : undefined} role="status">
              {test.status.text}
            </p>
          ) : null}
          {test.candidates.length > 0 ? (
            <div className={styles.candidateSection}>
              <p className={styles.candidateHint}>
                {tr('接口返回的模型，点击即可添加：', 'Models returned by the endpoint; click to add:')}
              </p>
              <div className={ui.chips}>
                {test.candidates.map((candidate) => {
                  const exists = models.some((model) => model.apiModelId === candidate)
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
      </SettingsGroup>

      <SettingsGroup
        label={tr(`模型（${models.length} 个 · ${enabledCount} 启用）`, `Models (${models.length} · ${enabledCount} on)`)}
      >
        {models.map((model) => {
          const preset = DEEPSEEK_MODELS.some((item) => item.id === model.id)
          const enabled = preset
            ? enabledState.some((state) => state.id === model.id && state.enabled)
            : model.enabled
          const open = expandedModel === model.id
          const description =
            [
              model.displayName === model.apiModelId ? '' : model.apiModelId,
              model.capabilities.thinking ? 'thinking' : '',
              model.capabilities.vision ? tr('图片', 'vision') : '',
            ]
              .filter(Boolean)
              .join(' · ') || undefined
          return (
            <div key={model.id}>
              <SettingsRow
                label={model.displayName}
                description={description}
                value={enabled ? tr('启用', 'On') : tr('停用', 'Off')}
                onClick={() => setExpandedModel((current) => (current === model.id ? null : model.id))}
              />
              {open ? (
                <div className={styles.rowBody}>
                  <SettingsField label={tr('API 模型名称', 'API model name')}>
                    <SettingsInput
                      value={model.apiModelId}
                      disabled={preset}
                      spellCheck={false}
                      onChange={(event) =>
                        updateCustomModel(model.id, { apiModelId: event.target.value })
                      }
                    />
                  </SettingsField>
                  <SettingsField label={tr('显示名称', 'Display name')}>
                    <SettingsInput
                      value={model.displayName}
                      disabled={preset}
                      spellCheck={false}
                      onChange={(event) =>
                        updateCustomModel(model.id, { displayName: event.target.value })
                      }
                    />
                  </SettingsField>
                  <SettingsCheckbox
                    label={tr('在切换按钮中启用', 'Include in switch button')}
                    checked={enabled}
                    onChange={(checked) =>
                      preset
                        ? togglePresetModel(model.id, checked)
                        : updateCustomModel(model.id, { enabled: checked })
                    }
                  />
                  <SettingsCheckbox
                    label={tr('支持 thinking（服务商文档声明支持时再勾；报错请取消）', 'Supports thinking (uncheck if requests fail)')}
                    checked={model.capabilities.thinking}
                    disabled={preset}
                    onChange={(checked) => updateCustomModel(model.id, { thinking: checked })}
                  />
                  <SettingsCheckbox
                    label={tr('支持图片输入', 'Supports image input')}
                    checked={model.capabilities.vision}
                    disabled={preset}
                    onChange={(checked) => updateCustomModel(model.id, { vision: checked })}
                  />
                  {preset ? null : (
                    <div className={styles.actionsRow}>
                      <SettingsButton small variant="danger" onClick={() => removeCustomModel(model.id)}>
                        {tr('删除此模型', 'Delete this model')}
                      </SettingsButton>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          )
        })}
        <SettingsRow
          label={showAdd ? tr('取消添加', 'Cancel') : tr('+ 添加 DeepSeek 模型', '+ Add DeepSeek model')}
          arrow={false}
          onClick={() => setShowAdd((current) => !current)}
        />
        {showAdd ? (
          <div className={styles.rowBody}>
            <SettingsField label={tr('API 模型名称', 'API model name')}>
              <SettingsInput
                value={apiModelId}
                spellCheck={false}
                placeholder="deepseek-chat"
                onChange={(event) => setApiModelId(event.target.value)}
              />
            </SettingsField>
            <SettingsField label={tr('显示名称（可自定义）', 'Display name (optional)')}>
              <SettingsInput
                value={displayName}
                spellCheck={false}
                placeholder={tr('留空则使用模型名称', 'Leave empty to use model name')}
                onChange={(event) => setDisplayName(event.target.value)}
              />
            </SettingsField>
            <SettingsCheckbox label={tr('支持 thinking', 'Supports thinking')} checked={thinking} onChange={setThinking} />
            <SettingsCheckbox label={tr('支持图片输入', 'Supports image input')} checked={vision} onChange={setVision} />
            <div className={styles.actionsRow}>
              <SettingsButton onClick={addCustomModel}>{tr('添加模型', 'Add model')}</SettingsButton>
            </div>
          </div>
        ) : null}
      </SettingsGroup>

      <ProviderSaveBar />
    </>
  )
}
