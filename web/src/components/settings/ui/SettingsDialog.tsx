import type { ReactNode } from 'react'
import styles from './settingsUi.module.css'

/** 弹窗遮罩：点击遮罩关闭 */
export const SettingsOverlay = ({
  children,
  onDismiss,
}: {
  children: ReactNode
  onDismiss?: () => void
}) => (
  <div
    className={styles.overlay}
    onClick={(event) => {
      if (onDismiss && event.target === event.currentTarget) {
        onDismiss()
      }
    }}
  >
    {children}
  </div>
)

/** 确认弹窗：标题 + 说明 + 取消/确认两个按钮 */
export const SettingsConfirm = ({
  title,
  message,
  cancelLabel,
  confirmLabel,
  danger = false,
  busy = false,
  onCancel,
  onConfirm,
}: {
  title: string
  message?: string
  cancelLabel: string
  confirmLabel: string
  danger?: boolean
  busy?: boolean
  onCancel: () => void
  onConfirm: () => void
}) => (
  <SettingsOverlay onDismiss={busy ? undefined : onCancel}>
    <section className={styles.dialog} role="dialog" aria-modal="true" aria-label={title}>
      <h2 className={styles.dialogTitle}>{title}</h2>
      {message ? <p className={styles.dialogMessage}>{message}</p> : null}
      <div className={styles.dialogActions}>
        <button type="button" className={styles.dialogButton} disabled={busy} onClick={onCancel}>
          {cancelLabel}
        </button>
        <button
          type="button"
          className={styles.dialogButton}
          data-danger={danger ? '' : undefined}
          disabled={busy}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </section>
  </SettingsOverlay>
)

/** 自定义内容弹窗：标题 + 内容 + 底部按钮 */
export const SettingsDialog = ({
  title,
  children,
  actions,
}: {
  title: string
  children: ReactNode
  actions: ReactNode
}) => (
  <section className={styles.dialog} role="dialog" aria-modal="true" aria-label={title}>
    <h2 className={styles.dialogTitle}>{title}</h2>
    <div className={styles.dialogBody}>{children}</div>
    <div className={styles.dialogActions}>{actions}</div>
  </section>
)

/** 弹窗内的单选项按钮（单选圆点样式与旧版一致） */
export const SettingsDialogOption = ({
  label,
  checked,
  disabled,
  onClick,
}: {
  label: string
  checked: boolean
  disabled?: boolean
  onClick: () => void
}) => (
  <button
    type="button"
    role="radio"
    aria-checked={checked}
    className={styles.dialogOption}
    disabled={disabled}
    onClick={onClick}
  >
    {label}
  </button>
)
