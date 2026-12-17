import { useState } from 'react'
import { android, saveAndroidHistory } from '../../../app/android.js'
import { useTranslate } from '../../../i18n/index.js'
import { exportHistory } from '../../../services/chat/backup.js'
import { useChatStore } from '../../../services/chat/store.js'
import { useSettings } from '../../../services/settings.js'
import { showToast } from '../../base/toastState.js'
import { SettingsGroup, SettingsNote, SettingsRow } from '../ui/index.js'

/** 导出全部历史对话：保存到设备并显示进度 */
export const ExportPage = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)
  const sessions = useChatStore((state) => state.sessions.length)
  const [busy, setBusy] = useState(false)
  const [exportSavedName, setExportSavedName] = useState<string | null>(null)
  const [exportProgress, setExportProgress] = useState<{ written: number; total: number } | null>(
    null
  )

  const runExportAction = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
    } catch (error) {
      showToast({
        key: 'historyExportFailed',
        params: { message: error instanceof Error ? error.message : String(error) },
        type: 'error',
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <SettingsGroup label={t('exportAllLabel')}>
        <SettingsRow
          label={tr('保存到设备', 'Save to device')}
          arrow={false}
          disabled={busy || !sessions}
          onClick={() =>
            void runExportAction(async () => {
              setExportSavedName(null)
              setExportProgress(null)
              const exported = await exportHistory()
              if (android) {
                try {
                  if (
                    await saveAndroidHistory(exported.name, exported.blob, (written, total) => {
                      setExportProgress((prev) => {
                        const pct = total > 0 ? Math.floor((written / total) * 100) : 0
                        const prevPct =
                          prev && prev.total > 0
                            ? Math.floor((prev.written / prev.total) * 100)
                            : -1
                        return pct !== prevPct || !prev || written - prev.written >= 262144
                          ? { written, total }
                          : prev
                      })
                    })
                  ) {
                    setExportSavedName(exported.name)
                  }
                } finally {
                  setExportProgress(null)
                }
                return
              }
              const url = URL.createObjectURL(exported.blob)
              const link = document.createElement('a')
              link.href = url
              link.download = exported.name
              link.click()
              setTimeout(() => URL.revokeObjectURL(url), 10_000)
              setExportSavedName(exported.name)
            })
          }
        />
      </SettingsGroup>
      <SettingsNote role="status">
        {busy
          ? exportProgress !== null && exportProgress.total > 0
            ? t('historyExportProgress', {
                percent: Math.floor((exportProgress.written / exportProgress.total) * 100),
                written: (exportProgress.written / 1048576).toFixed(1),
                total: (exportProgress.total / 1048576).toFixed(1),
              })
            : t('historyExporting')
          : exportSavedName
            ? t('historyExportSaved', { name: exportSavedName })
            : t(sessions ? 'historyExportDescription' : 'androidNoChats')}
      </SettingsNote>
    </>
  )
}
