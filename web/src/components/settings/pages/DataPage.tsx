import { useRef } from 'react'
import { useTranslate } from '../../../i18n/index.js'
import { useImportJob } from '../importJobState.js'
import { SettingsGroup, SettingsNote, SettingsRow } from '../ui/index.js'
import { useSettings } from '../../../services/settings.js'
import layout from '../AndroidSettings.module.css'

/** 数据管理：历史导出 / 导入 / 删除，以及开发者诊断入口在首页 */
export const DataPage = ({
  busy,
  onOpenExport,
  onPickImportFile,
  onRequestDelete,
}: {
  busy: boolean
  onOpenExport: () => void
  onPickImportFile: (file: File) => void
  onRequestDelete: () => void
}) => {
  const t = useTranslate()
  const importJob = useImportJob()
  const importInput = useRef<HTMLInputElement>(null)
  const locale = useSettings((state) => state.locale)
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)

  return (
    <>
      <SettingsGroup label={tr('历史记录', 'History')}>
        <SettingsRow
          label={t('exportAllLabel')}
          disabled={busy || importJob.running}
          onClick={onOpenExport}
        />
        <SettingsRow
          label={t('historyImport')}
          arrow={false}
          disabled={busy || importJob.running}
          onClick={() => importInput.current?.click()}
        />
        <input
          ref={importInput}
          hidden
          type="file"
          accept=".zip,application/zip"
          onChange={(event) => {
            const selected = event.target.files?.[0]
            event.target.value = ''
            if (selected) {
              onPickImportFile(selected)
            }
          }}
        />
        {importJob.status ? (
          <div
            className={layout.importStatus}
            data-running={importJob.running ? '' : undefined}
            data-error={importJob.status.type === 'error' ? '' : undefined}
            role={importJob.status.type === 'error' ? 'alert' : 'status'}
          >
            <span>{t(importJob.status.key, importJob.status.params)}</span>
            {importJob.running ? (
              <span className={layout.importTrack} aria-hidden="true">
                <span
                  style={{
                    width:
                      importJob.progress && importJob.progress.total > 0
                        ? `${Math.min(100, Math.floor((importJob.progress.bytes / importJob.progress.total) * 100))}%`
                        : '0%',
                  }}
                />
              </span>
            ) : null}
          </div>
        ) : null}
      </SettingsGroup>

      <SettingsGroup label={tr('危险操作', 'Danger zone')}>
        <SettingsRow
          label={tr('删除所有历史对话', 'Delete all conversations')}
          danger
          arrow={false}
          disabled={busy || importJob.running}
          onClick={onRequestDelete}
        />
      </SettingsGroup>

      <SettingsNote>
        {tr('历史对话保存在此设备；导入的 ZIP 只在本机解析。', 'Chat history stays on this device; imported ZIP archives are parsed locally.')}
      </SettingsNote>
    </>
  )
}
