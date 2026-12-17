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
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(clip)
    observer.observe(inner)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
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
