import type { ButtonHTMLAttributes, ReactNode } from 'react'
import clsx from 'clsx'
import styles from './settingsUi.module.css'

export type SettingsButtonVariant = 'secondary' | 'primary' | 'danger' | 'ghost'

/** 设置页按钮：统一圆角、高度与配色；small 用于行内小按钮 */
export const SettingsButton = ({
  variant = 'secondary',
  small = false,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: SettingsButtonVariant
  small?: boolean
  children: ReactNode
}) => (
  <button
    type={type}
    className={clsx(styles.button, className)}
    data-variant={variant}
    data-size={small ? 'small' : undefined}
    {...rest}
  >
    {children}
  </button>
)
