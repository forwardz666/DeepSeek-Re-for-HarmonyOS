import { diagStore, diagRenderSnapshot, useDiag, type DiagEntry } from '../../services/diagStore.js'
import { useTranslate } from '../../i18n/index.js'
import { SettingsButton } from './ui/index.js'
import styles from './DiagPanel.module.css'

/**
 * 开发者诊断面板。
 *
 * 用途：第三方 AI API 返回的 SSE 形态差异很大（正文可能在 message /
 * delta.text / output_item.done 等不同字段），只靠读代码无法确定真实形态。
 * 这里把最近几次请求的原始帧直接展示出来，一次复现即可定位。
 *
 * 只读内存环形缓冲，不写盘、不上传、不记录 API Key。
 */

const Field = ({ label, value }: { label: string; value: string }) => (
  <div className={styles.field}>
    <span className={styles.fieldLabel}>{label}</span>
    <span className={styles.fieldValue}>{value}</span>
  </div>
)

const EntryCard = ({ entry }: { entry: DiagEntry }) => {
  const t = useTranslate()
  const time = new Date(entry.at).toLocaleTimeString()
  const status =
    entry.error !== ''
      ? t('diagStatusError')
      : entry.resultText > 0
        ? t('diagStatusOk')
        : t('diagStatusNoText')
  const pace = entry.pace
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
      <Field label={t('diagEndpoint')} value={entry.endpoint} />
      <Field label={t('diagFormat')} value={entry.format} />
      <Field label={t('diagToolProtocol')} value={entry.toolProtocol} />
      <Field label={t('diagModel')} value={entry.model} />
      <Field label={t('diagRequestFlags')} value={entry.requestFlags} />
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

  return (
    <div className={styles.panel}>
      <div className={styles.head}>
        <span className={styles.count}>
          {diag.entries.length > 0 ? t('diagRecords', { count: diag.entries.length }) : t('diagEmpty')}
        </span>
        {diag.entries.length > 0 ? (
          <SettingsButton small variant="ghost" onClick={() => diagStore.clear()}>
            {t('diagClear')}
          </SettingsButton>
        ) : null}
      </div>
      <p className={styles.hint}>{t('diagHint')}</p>
      <div className={styles.renderStat}>
        {t('diagRenderStat', {
          commits: render.commits,
          length: render.lastLength,
          cost: render.costMs,
        })}
      </div>
      {diag.entries.length === 0 ? (
        <p className={styles.empty}>{t('diagEmpty')}</p>
      ) : (
        diag.entries.map((entry, index) => <EntryCard entry={entry} key={index} />)
      )}
    </div>
  )
}
