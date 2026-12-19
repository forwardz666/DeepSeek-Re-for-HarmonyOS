import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import clsx from 'clsx'
import styles from './settingsUi.module.css'

/**
 * 单行文字：宽度放得下就正常显示；放不下时不省略、不换行，改为自动来回滚动。
 * 用于设置行的标题/取值、用量统计里的模型名等「必须看全」但可能很长的文字。
 */
export const ScrollingText = ({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) => {
  const clipRef = useRef<HTMLSpanElement>(null)
  const innerRef = useRef<HTMLSpanElement>(null)
  const frameRef = useRef(0)
  const [overflow, setOverflow] = useState(0)

  useLayoutEffect(() => {
    const clip = clipRef.current
    const inner = innerRef.current
    if (!clip || !inner) {
      return
    }
    const measure = () => {
      const hidden = Math.max(0, Math.ceil(inner.scrollWidth - clip.clientWidth))
      setOverflow((previous) => (previous === hidden ? previous : hidden))
    }
    // 窗口拖动 / 旋屏时 resize 很密，合并到每帧最多量一次，避免反复读写布局
    const schedule = () => {
      if (frameRef.current !== 0) {
        return
      }
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = 0
        measure()
      })
    }
    measure()
    const observer = new ResizeObserver(schedule)
    observer.observe(clip)
    observer.observe(inner)
    window.addEventListener('resize', schedule)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', schedule)
      if (frameRef.current !== 0) {
        window.cancelAnimationFrame(frameRef.current)
        frameRef.current = 0
      }
    }
  }, [children])

  const style =
    overflow > 0
      ? ({
          '--scroll-distance': `-${overflow}px`,
          '--scroll-duration': `${Math.max(2.6, overflow / 26)}s`,
        } as CSSProperties)
      : undefined

  return (
    <span ref={clipRef} className={clsx(styles.scrollClip, className)}>
      <span ref={innerRef} className={styles.scrollInner} data-scroll={overflow > 0 ? '' : undefined} style={style}>
        {children}
      </span>
    </span>
  )
}
