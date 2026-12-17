import { useState } from 'react'
import {
  availableChatTargets,
  DEEPSEEK_MODELS,
  formatChatTarget,
} from '../../services/api/chatConfig.js'
import {
  setChatCatalog,
  setDefaultTargetMode,
  setFixedTarget,
  useSettings,
  type DefaultTargetMode,
} from '../../services/settings.js'
import { showToast } from '../base/toastState.js'
import {
  SettingsButton,
  SettingsConfirm,
  SettingsField,
  SettingsGroup,
  SettingsNote,
  SettingsRow,
  SettingsSelect,
  settingsUiStyles as ui,
} from './ui/index.js'
import { AddProviderDialog } from './external/AddProviderDialog.js'
import { ProviderDetail } from './external/ProviderDetail.js'
import { emptyProvider } from './external/helpers.js'
import { parseTarget, targetValue } from './external/testConnection.js'
import { useProviderDraft } from './external/draftStore.js'
import { saveProviderDraft } from './external/saveDraft.js'
import type { EditableProvider } from './external/types.js'
import styles from './ExternalApiSettings.module.css'

/**
 * 「服务商与模型」列表页：服务商列表（点进去各自单独一页）、默认模型、保存。
 * 服务商的具体设置都在 ProviderDetail 里，这一页保持一屏可见。
 */
export const ExternalApiSettings = ({
  onOpenProvider,
}: {
  /** 移动端由设置外壳切到独立的服务商页；桌面弹窗不传，改为在本页内展开 */
  onOpenProvider?: (key: string) => void
}) => {
  const locale = useSettings((state) => state.locale)
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)
  const stored = useSettings((state) => state.chatCatalog)
  const defaultTargetMode = useSettings((state) => state.defaultTargetMode)
  const fixedTarget = useSettings((state) => state.fixedTarget)
  const providers = useProviderDraft((state) => state.providers)
  const setProviders = useProviderDraft((state) => state.setProviders)

  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null)
  const [showAddDialog, setShowAddDialog] = useState(false)
  const [detailKey, setDetailKey] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<EditableProvider | null>(null)

  const openProvider = onOpenProvider ?? ((key: string) => setDetailKey(key))

  // DeepSeek 与外部服务商统一按「N 个模型 · M 启用」显示
  const deepseekEnabledCount =
    DEEPSEEK_MODELS.filter((model) =>
      stored.deepseekModels.some((state) => state.id === model.id && state.enabled)
    ).length + stored.deepseekCustomModels.filter((model) => model.enabled).length
  const deepseekTotalCount = DEEPSEEK_MODELS.length + stored.deepseekCustomModels.length
  const summary = (total: number, enabled: number) =>
    tr(`${total} 个模型 · ${enabled} 启用`, `${total} models · ${enabled} on`)

  const addImportedProvider = (provider: EditableProvider) => {
    setProviders((previous) => [...previous, provider])
    setShowAddDialog(false)
    openProvider(provider.key)
  }

  const addManualProvider = () => {
    const provider = emptyProvider()
    setProviders((previous) => [...previous, provider])
    openProvider(provider.key)
  }

  const deleteProvider = (provider: EditableProvider) => {
    if (provider.id) {
      const catalog = useSettings.getState().chatCatalog
      setChatCatalog({
        ...catalog,
        providers: catalog.providers.filter((item) => item.id !== provider.id),
        models: catalog.models.filter((model) => model.providerId !== provider.id),
      })
    }
    setProviders((previous) => previous.filter((item) => item.key !== provider.key))
    setPendingDelete(null)
    showToast(tr('已删除服务商', 'Provider removed'))
  }

  const saveAll = () => {
    if (saving) {
      return
    }
    setSaving(true)
    try {
      const result = saveProviderDraft()
      setStatus({ error: !result.ok, text: result.text })
      showToast(result.text)
    } finally {
      setSaving(false)
    }
  }

  const clearExternal = () => {
    if (!setChatCatalog({ ...stored, providers: [], models: [] })) {
      showToast(tr('删除失败，请稍后重试', 'Could not remove. Try again.'))
      return
    }
    setProviders(() => [])
    setStatus({ error: false, text: tr('外部服务商配置已删除。', 'External providers removed.') })
    showToast(tr('外部服务商已删除', 'External providers removed'))
  }

  const targets = availableChatTargets(stored)
  const fixedTargetAvailable = targets.some(
    (target) =>
      target.providerId === fixedTarget.providerId && target.modelId === fixedTarget.modelId
  )

  // 桌面弹窗没有独立页栈：选中服务商后在本页内展开它的设置
  if (!onOpenProvider && detailKey) {
    return (
      <div className={styles.panel}>
        <SettingsRow
          label={tr('‹ 返回服务商列表', '‹ Back to providers')}
          arrow={false}
          onClick={() => setDetailKey(null)}
        />
        <ProviderDetail providerKey={detailKey} onBack={() => setDetailKey(null)} />
      </div>
    )
  }

  return (
    <div className={styles.panel}>
      <SettingsGroup label={tr('服务商', 'Providers')}>
        <SettingsRow
          label="DeepSeek"
          value={summary(deepseekTotalCount, deepseekEnabledCount)}
          onClick={() => openProvider('deepseek')}
        />
        {providers.map((provider) => (
          <SettingsRow
            key={provider.key}
            label={provider.name.trim() || tr('未命名服务商', 'Unnamed provider')}
            value={summary(
              provider.models.length,
              provider.models.filter((model) => model.enabled).length
            )}
            onClick={() => openProvider(provider.key)}
            onLongPress={() => setPendingDelete(provider)}
          />
        ))}
        <SettingsRow
          label={tr('+ 添加外部服务商', '+ Add external provider')}
          arrow={false}
          onClick={() => setShowAddDialog(true)}
        />
      </SettingsGroup>

      <SettingsNote>
        {tr(
          '点服务商进入单独一页设置并可直接保存；长按服务商可删除。',
          'Tap a provider to edit and save it on its own page; long-press a provider to delete it.'
        )}
      </SettingsNote>

      <SettingsGroup label={tr('新会话默认模型', 'Default model for new chats')}>
        <div className={styles.defaultBody}>
          <SettingsField label={tr('默认策略', 'Default policy')}>
            <SettingsSelect
              value={defaultTargetMode}
              onChange={(event) => setDefaultTargetMode(event.target.value as DefaultTargetMode)}
            >
              <option value="last-used">
                {tr('继承最后使用的模型', 'Use the most recently selected model')}
              </option>
              <option value="fixed">{tr('固定使用指定模型', 'Use a fixed model')}</option>
            </SettingsSelect>
          </SettingsField>
          {defaultTargetMode === 'fixed' ? (
            <SettingsField label={tr('固定默认模型', 'Fixed default model')}>
              <SettingsSelect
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
              </SettingsSelect>
            </SettingsField>
          ) : null}
          <p className={ui.fieldHint}>
            {tr(
              'DeepSeek 始终保留；固定目标不可用时回落到当前可用模型。',
              'DeepSeek is always kept; an unavailable fixed target falls back to an available model.'
            )}
          </p>
        </div>
      </SettingsGroup>

      <div className={styles.saveSection}>
        <div className={styles.saveActions}>
          <SettingsButton variant="primary" disabled={saving} onClick={saveAll}>
            {saving
              ? tr('保存中…', 'Saving…')
              : tr('保存全部服务商与模型', 'Save all providers and models')}
          </SettingsButton>
          {stored.providers.length > 0 ? (
            <SettingsButton variant="danger" onClick={clearExternal}>
              {tr('删除全部外部服务商', 'Remove all external providers')}
            </SettingsButton>
          ) : null}
        </div>
        {status ? (
          <p className={ui.status} data-error={status.error ? '' : undefined} role="status">
            {status.text}
          </p>
        ) : null}
      </div>

      {showAddDialog ? (
        <AddProviderDialog
          onClose={() => setShowAddDialog(false)}
          onAdd={addImportedProvider}
          onManual={addManualProvider}
        />
      ) : null}

      {pendingDelete ? (
        <SettingsConfirm
          title={tr(
            `删除服务商「${pendingDelete.name.trim() || '未命名'}」？`,
            `Delete provider "${pendingDelete.name.trim() || 'Unnamed'}"?`
          )}
          message={tr(
            '它下面的模型会一起删除，此操作不可恢复。',
            'Its models will be removed too. This cannot be undone.'
          )}
          cancelLabel={tr('取消', 'Cancel')}
          confirmLabel={tr('删除', 'Delete')}
          danger
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => deleteProvider(pendingDelete)}
        />
      ) : null}
    </div>
  )
}
