import type { ReactNode } from 'react'
import styles from './settingsUi.module.css'

/** 设置分组：浅色小标题 + 圆角卡片，所有设置页共用（标题完整显示，不换行不省略） */
export const SettingsGroup = ({
  label,
  spaced,
  children,
}: {
  label?: string
  spaced?: boolean
  children: ReactNode
}) => (
  <section className={styles.group} data-spaced={spaced ? '' : undefined}>
    {label ? <h2 className={styles.groupTitle}>{label}</h2> : null}
    <div className={styles.card}>{children}</div>
  </section>
)
