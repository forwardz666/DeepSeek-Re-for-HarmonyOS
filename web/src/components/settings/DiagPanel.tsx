import { useState } from 'react'
import clsx from 'clsx'
import {
  diagStore,
  diagRenderSnapshot,
  useDiag,
  type DiagEntry,
} from '../../services/diagStore.js'
import { useSettings } from '../../services/settings.js'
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

const Row = ({ label, value }: { label: string; value: string }) => (
  <div className={styles.row}>
    <span className={styles.rowLabel}>{label}</span>
    <span className={styles.rowValue}>{value}</span>
  </div>
)

const EntryCard = ({ entry }: { entry: DiagEntry }) => {
  const time = new Date(entry.at).toLocaleTimeString()
  return (
    <div className={styles.card}>
      <div className={styles.cardHead}>
        <span className={styles.cardTitle}>{time}</span>
        <span
          className={styles.badge}
          data-ok={entry.error === '' && entry.resultText > 0 ? '' : undefined}
        >
          {entry.error !== '' ? '出错' : entry.resultText > 0 ? '有正文' : '无正文'}
        </span>
      </div>
      <Row label="地址" value={entry.endpoint} />
      <Row label="格式" value={entry.format} />
      <Row label="工具协议" value={entry.toolProtocol} />
      <Row label="模型" value={entry.model} />
      <Row label="请求参数" value={entry.requestFlags} />
      <Row label="解析结果" value={`正文 ${entry.resultText} 字 / 思考 ${entry.resultThinking} 字`} />
      {entry.pace && entry.pace.chunks > 0 ? (
        <Row
          label="桥投递"
          value={`${entry.pace.chunks} 块 / 跨 ${entry.pace.spanMs}ms · 均块 ${Math.round(
            entry.pace.sizes.reduce((sum, size) => sum + size, 0) / entry.pace.sizes.length
          )}B · 间隔 ${entry.pace.gaps.slice(0, 5).join(',') || '-'}ms`}
        />
      ) : null}
      {entry.error !== '' ? <Row label="错误" value={entry.error} /> : null}
      {entry.rounds.map((round, index) => (
        <div className={styles.round} key={index}>
          <div className={styles.roundHead}>
            第 {round.round} 轮（{round.kind}）· 帧 {round.frames} · 工具 {round.tools} · 正文{' '}
            {round.textChars} 字 · 思考 {round.thinkingChars} 字 ·{' '}
            {round.complete ? '正常结束' : '未完成'}
          </div>
          <pre className={styles.frame}>{round.first || '(无首帧)'}</pre>
          <pre className={styles.frame}>{round.last || '(无末帧)'}</pre>
        </div>
      ))}
    </div>
  )
}

export const DiagPanel = () => {
  const locale = useSettings((state) => state.locale)
  const diag = useDiag()
  const zh = locale === 'zh-CN'
  const [open, setOpen] = useState(true)

  return (
    <div className={styles.section}>
      <div className={styles.head}>
        <button
          type="button"
          className={styles.titleButton}
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          <span
            className={styles.chevron}
            data-open={open ? '' : undefined}
            aria-hidden="true"
          >
            ›
          </span>
          <span className={styles.title}>
            {zh ? '开发者诊断（第三方 API 排障）' : 'Developer diagnostics (third-party API)'}
          </span>
          <span className={styles.count}>
            {diag.entries.length > 0 ? `${diag.entries.length} 条` : zh ? '暂无记录' : 'Empty'}
          </span>
        </button>
        {diag.entries.length > 0 ? (
          <button type="button" className={styles.button} onClick={() => diagStore.clear()}>
            {zh ? '清空' : 'Clear'}
          </button>
        ) : null}
      </div>
      <p className={clsx(styles.hint, !open && styles.hidden)}>
        {zh
          ? '发起一次第三方 API 对话后，这里会显示服务端返回的原始数据（地址已去掉查询参数，密钥类字段已脱敏）。反馈前请先确认不含个人隐私内容。'
          : 'Start a third-party API chat and raw server data appears here (query params removed, secret fields redacted). Check for personal data before sharing.'}
      </p>
      <div className={clsx(styles.renderStat, !open && styles.hidden)}>
        {zh ? '渲染' : 'Render'}：刷新 {diagRenderSnapshot().commits} 次 ·{' '}
        {diagRenderSnapshot().lastLength} 字 · {diagRenderSnapshot().costMs}ms
      </div>
      <div className={clsx(styles.body, !open && styles.hidden)}>
        {diag.entries.length === 0 ? (
          <p className={styles.empty}>{zh ? '暂无记录' : 'No records yet'}</p>
        ) : (
          diag.entries.map((entry, index) => <EntryCard entry={entry} key={index} />)
        )}
      </div>
    </div>
  )
}
