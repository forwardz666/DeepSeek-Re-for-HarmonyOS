import { useMemo, useState } from 'react'
import { diagStore, diagRenderSnapshot, useDiag, type DiagEntry } from '../../services/diagStore.js'
import { collectDiagEnvironment, exportDiagnosticLog } from '../../services/diagLog.js'
import { useTranslate } from '../../i18n/index.js'
import { showToast } from '../base/toastState.js'
import { SettingsButton } from './ui/index.js'
import styles from './DiagPanel.module.css'

/**
 * 开发者诊断面板。
 *
 * 用途：展示每次模型请求的诊断现场、应用运行期间的错误/警告以及环境信息，
 * 支持一键导出完整文本日志（保存到下载目录并拉起系统分享面板）。
 */

const Field = ({ label, value }: { label: string; value: string }) => (
  <div className={styles.field}>
    <span className={styles.fieldLabel}>{label}</span>
    <span className={styles.fieldValue}>{value}</span>
  </div>
)

const EntryCard = ({ entry }: { entry: DiagEntry }) => {
  const t = useTranslate()
  const time = new Date(entry.at).toLocaleString()
  const status =
    entry.error !== ''
      ? t('diagStatusError')
      : entry.resultText > 0
        ? t('diagStatusOk')
        : t('diagStatusNoText')
  const pace = entry.pace
  const provider = [entry.providerKind, entry.providerName, entry.providerId]
    .filter((part, position, list) => part && list.indexOf(part) === position)
    .join(' / ')
  const response = [
    entry.responseStatus !== undefined ? `HTTP ${entry.responseStatus}` : '',
    entry.responseType ?? '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className={styles.entry}>
      <div className={styles.entryHead}>
        <span className={styles.entryTime}>{time}</span>
        <span
          className={styles.badge}
          data-ok={entry.error === '' && entry.resultText > 0 ? '' : undefined}
          data-error={entry.error !== '' ? '' : undefined}
        >
          {status}
        </span>
      </div>
      {provider ? <Field label={t('diagProvider')} value={provider} /> : null}
      {entry.sessionId ? <Field label={t('diagSession')} value={entry.sessionId} /> : null}
      <Field label={t('diagEndpoint')} value={entry.endpoint} />
      <Field label={t('diagFormat')} value={entry.format} />
      <Field label={t('diagToolProtocol')} value={entry.toolProtocol} />
      <Field label={t('diagModel')} value={entry.model} />
      <Field label={t('diagRequestFlags')} value={entry.requestFlags} />
      {entry.requestDetail ? (
        <Field label={t('diagRequestDetail')} value={entry.requestDetail} />
      ) : null}
      {response ? <Field label={t('diagResponse')} value={response} /> : null}
      {entry.durationMs !== undefined ? (
        <Field label={t('diagDuration')} value={`${entry.durationMs}ms`} />
      ) : null}
      {entry.stopReason ? <Field label={t('diagStopReason')} value={entry.stopReason} /> : null}
      {entry.usage ? (
        <Field
          label={t('diagUsage')}
          value={`${entry.usage.inputTokens ?? '-'} / ${entry.usage.outputTokens ?? '-'} / ${
            entry.usage.totalTokens ?? '-'
          }${entry.usage.estimated ? ' (est)' : ''}`}
        />
      ) : null}
      <Field
        label={t('diagParsed')}
        value={t('diagParsedValue', { text: entry.resultText, thinking: entry.resultThinking })}
      />
      {pace && pace.chunks > 0 ? (
        <Field
          label={t('diagPace')}
          value={t('diagPaceValue', {
            chunks: pace.chunks,
            span: pace.spanMs,
            avg: Math.round(pace.sizes.reduce((sum, size) => sum + size, 0) / pace.sizes.length),
            gaps: pace.gaps.slice(0, 5).join(',') || '-',
          })}
        />
      ) : null}
      {entry.error !== '' ? <Field label={t('diagError')} value={entry.error} /> : null}
      {entry.errorDetail?.stack ? (
        <Field label={t('diagErrorDetail')} value={entry.errorDetail.stack} />
      ) : null}
      {entry.rounds.map((round, index) => (
        <div className={styles.round} key={index}>
          <div className={styles.roundHead}>
            {t('diagRoundHead', {
              round: round.round,
              kind: round.kind,
              frames: round.frames,
              tools: round.tools,
              text: round.textChars,
              thinking: round.thinkingChars,
              state: round.complete ? t('diagRoundComplete') : t('diagRoundIncomplete'),
            })}
          </div>
          <pre className={styles.frame}>{round.first || t('diagNoFirstFrame')}</pre>
          <pre className={styles.frame}>{round.last || t('diagNoLastFrame')}</pre>
        </div>
      ))}
    </div>
  )
}

export const DiagPanel = () => {
  const t = useTranslate()
  const diag = useDiag()
  const render = diagRenderSnapshot()
  const env = useMemo(() => collectDiagEnvironment(), [])
  const [exporting, setExporting] = useState(false)

  const exportLog = async () => {
    if (exporting) {
      return
    }
    setExporting(true)
    showToast({ key: 'diagExporting' })
    try {
      const result = await exportDiagnosticLog()
      if (result.saved) {
        showToast({ key: 'diagExported', params: { name: result.name } })
      }
    } catch (error) {
      showToast({
        key: 'diagExportFailed',
        params: { message: error instanceof Error ? error.message : String(error) },
        type: 'error',
      })
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className={styles.panel}>
      <div className={styles.head}>
        <span className={styles.count}>
          {diag.entries.length > 0 ? t('diagRecords', { count: diag.entries.length }) : t('diagEmpty')}
        </span>
        <div className={styles.actions}>
          <SettingsButton small variant="ghost" disabled={exporting} onClick={() => void exportLog()}>
            {exporting ? t('diagExportingShort') : t('diagExport')}
          </SettingsButton>
          {diag.entries.length > 0 || diag.events.length > 0 ? (
            <SettingsButton small variant="ghost" onClick={() => diagStore.clear()}>
              {t('diagClear')}
            </SettingsButton>
          ) : null}
        </div>
      </div>
      <p className={styles.hint}>{t('diagHint')}</p>
      <div className={styles.env}>
        {t('diagEnvironment', {
          version: env.appVersion,
          runtime: env.runtime,
          viewport: env.viewport,
          theme: env.theme,
        })}
      </div>
      <div className={styles.renderStat}>
        {t('diagRenderStat', {
          commits: render.commits,
          length: render.lastLength,
          cost: render.costMs,
        })}
      </div>
      <div className={styles.sectionTitle}>
        {t('diagEventTitle')} · {t('diagRecords', { count: diag.events.length })}
      </div>
      {diag.events.length === 0 ? (
        <p className={styles.empty}>{t('diagNoEvents')}</p>
      ) : (
        <div className={styles.events}>
          {diag.events.map((event, index) => (
            <div className={styles.eventRow} key={`${event.at}-${index}`}>
              <div className={styles.eventHead}>
                <span className={styles.eventTime}>{new Date(event.at).toLocaleTimeString()}</span>
                <span className={styles.eventLevel} data-level={event.level}>
                  {event.level}
                </span>
                <span className={styles.eventSource}>{event.source}</span>
              </div>
              <div className={styles.eventMessage}>{event.message}</div>
              {event.detail ? <pre className={styles.eventDetail}>{event.detail}</pre> : null}
            </div>
          ))}
        </div>
      )}
      <div className={styles.sectionTitle}>{t('diagRequestTitle')}</div>
      {diag.entries.length === 0 ? (
        <p className={styles.empty}>{t('diagEmpty')}</p>
      ) : (
        diag.entries.map((entry, index) => <EntryCard entry={entry} key={entry.id || index} />)
      )}
    </div>
  )
}
