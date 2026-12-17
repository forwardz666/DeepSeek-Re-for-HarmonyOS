import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import styles from './settingsUi.module.css'

/** 表单字段：标题 + 控件 + 可选说明/警告 */
export const SettingsField = ({
  label,
  hint,
  warning,
  children,
}: {
  label: string
  hint?: ReactNode
  warning?: ReactNode
  children: ReactNode
}) => (
  <label className={styles.field}>
    <span className={styles.fieldLabel}>{label}</span>
    {children}
    {hint ? <span className={styles.fieldHint}>{hint}</span> : null}
    {warning ? (
      <span className={styles.fieldHint} data-warning="">
        {warning}
      </span>
    ) : null}
  </label>
)

export const SettingsInput = (props: InputHTMLAttributes<HTMLInputElement>) => (
  <input className={styles.input} {...props} />
)

export const SettingsSelect = (props: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select className={styles.select} {...props} />
)

export const SettingsTextarea = (props: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea className={styles.textarea} {...props} />
)
