import { useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { openAndroidPage } from '../../../app/openAndroidPage.js'
import { IconChevronRightOutline14 } from '../../base/icons.js'
import { ScrollingText } from './ScrollingText.js'
import styles from './settingsUi.module.css'

export type SettingsRowProps = {
  label: string
  description?: string
  icon?: ReactNode
  value?: string
  onClick?: () => void
  /** 长按（约 480ms）：用于「长按服务商 → 删除」这类二级操作 */
  onLongPress?: () => void
  href?: string
  control?: ReactNode
  danger?: boolean
  disabled?: boolean
  arrow?: boolean
}

/** 设置行：图标 + 文字 + 值/控件 + 箭头；文字放不下时滚动显示，不省略、不换行 */
export const SettingsRow = ({
  label,
  description,
  icon,
  value,
  onClick,
  onLongPress,
  href,
  control,
  danger = false,
  disabled = false,
  arrow = Boolean(onClick || href),
}: SettingsRowProps) => {
  const longPress = useRef<{ timer: number; fired: boolean; x: number; y: number }>({
    timer: 0,
    fired: false,
    x: 0,
    y: 0,
  })

  const pressHandlers = onLongPress
    ? {
        onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
          longPress.current.fired = false
          longPress.current.x = event.clientX
          longPress.current.y = event.clientY
          window.clearTimeout(longPress.current.timer)
          longPress.current.timer = window.setTimeout(() => {
            longPress.current.fired = true
            onLongPress()
          }, 480)
        },
        // 手指移动超过 10px 视为滑动/滚动起手，取消长按，避免误弹删除确认框
        onPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => {
          const dx = event.clientX - longPress.current.x
          const dy = event.clientY - longPress.current.y
          if (dx * dx + dy * dy > 100) {
            window.clearTimeout(longPress.current.timer)
          }
        },
        onPointerUp: () => window.clearTimeout(longPress.current.timer),
        onPointerLeave: () => window.clearTimeout(longPress.current.timer),
        onPointerCancel: () => window.clearTimeout(longPress.current.timer),
        onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault(),
      }
    : {}

  const contents = (
    <>
      {icon ? <span className={styles.icon}>{icon}</span> : null}
      {description ? (
        <span className={styles.rowText}>
          {/* 标题必须完整显示：不省略、不滚动；空间不够时优先压缩右侧的取值 */}
          <span className={styles.rowLabel}>{label}</span>
          <span className={styles.rowDescription}>
            <ScrollingText>{description}</ScrollingText>
          </span>
        </span>
      ) : (
        <span className={styles.rowLabel}>{label}</span>
      )}
      {value ? (
        <span className={styles.value}>
          <ScrollingText>{value}</ScrollingText>
        </span>
      ) : null}
      {control}
      {arrow ? (
        <span className={styles.arrow}>
          <IconChevronRightOutline14 />
        </span>
      ) : null}
    </>
  )

  if (href) {
    return (
      <a
        className={styles.row}
        data-description={description ? '' : undefined}
        href={href}
        onClick={(event) => {
          // 外链交给原生打开，避免在 WebView 里跳走
          if (openAndroidPage(href)) {
            event.preventDefault()
          }
        }}
      >
        {contents}
      </a>
    )
  }
  if (onClick || onLongPress) {
    return (
      <button
        type="button"
        className={styles.row}
        data-description={description ? '' : undefined}
        data-danger={danger}
        disabled={disabled}
        {...pressHandlers}
        onClick={(event) => {
          // 长按已经触发过回调时，松手后的 click 不再当作普通点击
          if (onLongPress && longPress.current.fired) {
            longPress.current.fired = false
            event.preventDefault()
            return
          }
          onClick?.()
        }}
      >
        {contents}
      </button>
    )
  }
  return (
    <div
      className={styles.row}
      data-description={description ? '' : undefined}
      data-danger={danger}
    >
      {contents}
    </div>
  )
}
