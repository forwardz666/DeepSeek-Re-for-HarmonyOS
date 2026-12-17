import { useState } from 'react'
import { useSettings } from '../../../services/settings.js'
import { showToast } from '../../base/toastState.js'
import { SettingsButton, settingsUiStyles as ui } from '../ui/index.js'
import styles from '../ExternalApiSettings.module.css'
import { saveProviderDraft } from './saveDraft.js'

/**
 * 服务商详情页里的保存按钮。
 * 和列表页的「保存全部服务商与模型」是同一个动作（saveProviderDraft），
 * 不必退回列表页才能保存。
 */
export const ProviderSaveBar = () => {
  const locale = useSettings((state) => state.locale)
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null)

  return (
    <div className={styles.saveSection}>
      <div className={styles.saveActions}>
        <SettingsButton
          variant="primary"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            try {
              const result = saveProviderDraft()
              setStatus({ error: !result.ok, text: result.text })
              showToast(result.text)
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? tr('保存中…', 'Saving…') : tr('保存服务商与模型', 'Save providers and models')}
        </SettingsButton>
      </div>
      {status ? (
        <p className={ui.status} data-error={status.error ? '' : undefined} role="status">
          {status.text}
        </p>
      ) : null}
    </div>
  )
}
