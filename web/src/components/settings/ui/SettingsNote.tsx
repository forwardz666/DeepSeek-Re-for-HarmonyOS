import type { ReactNode } from 'react'
import styles from './settingsUi.module.css'

/** 设置页脚注：居左的灰色说明文字，可嵌链接 */
export const SettingsNote = ({
  children,
  tone,
  role,
}: {
  children: ReactNode
  tone?: 'warning'
  role?: 'status' | 'alert'
}) => (
  <p className={styles.note} data-warning={tone === 'warning' ? '' : undefined} role={role}>
    {children}
  </p>
)
