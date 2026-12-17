import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import clsx from 'clsx'
import styles from './Sider.module.css'

type Metrics = { top: number; height: number; max: number }

const MIN_THUMB = 36

/**
 * 侧边栏历史列表的自定义滚动条。
 *
 * 原生滚动条在触摸屏上几乎拖不动（命中区只有几像素），这里自绘一条覆盖在
 * 列表右侧的滚动条：命中区 20px 宽、拇指最小 36px，按住拖动可快速定位，
 * 点轨道任意位置会先把拇指跳过去再跟着拖。
 */
export const SiderScrollbar = ({
  listRef,
  contentKey,
  className,
}: {
  listRef: RefObject<HTMLDivElement>
  /** 列表内容变化（会话数量等）时重新量一次滚动范围 */
  contentKey?: string | number
  className?: string
}) => {
  const trackRef = useRef<HTMLDivElement>(null)
  const [metrics, setMetrics] = useState<Metrics>({ top: 0, height: 0, max: 0 })
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const list = listRef.current
    if (!list) {
      return
    }
    const update = () => {
      const max = Math.max(0, list.scrollHeight - list.clientHeight)
      setMetrics((previous) =>
        previous.top === list.scrollTop &&
        previous.height === list.clientHeight &&
        previous.max === max
          ? previous
          : { top: list.scrollTop, height: list.clientHeight, max }
      )
    }
    update()
    list.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(list)
    // 内容高度变化（加载会话、虚拟列表补位）不改变 list 自身尺寸，额外在下一次绘制前补量一次
    const frame = requestAnimationFrame(update)
    return () => {
      cancelAnimationFrame(frame)
      list.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [contentKey, listRef])

  const visible = metrics.max > 0 && metrics.height > 0
  const thumbHeight = visible
    ? Math.min(metrics.height, Math.max(MIN_THUMB, (metrics.height / (metrics.height + metrics.max)) * metrics.height))
    : 0
  const thumbTop = visible
    ? (metrics.top / metrics.max) * Math.max(0, metrics.height - thumbHeight)
    : 0

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const list = listRef.current
    const track = trackRef.current
    if (!list || !track || !visible) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const rect = track.getBoundingClientRect()
    const travel = Math.max(1, rect.height - thumbHeight)
    const onThumb = (event.target as HTMLElement).dataset.thumb !== undefined
    let startTop = list.scrollTop
    if (!onThumb) {
      // 点轨道：先把拇指中心移到手指位置，再从那里开始拖
      const offset = event.clientY - rect.top - thumbHeight / 2
      const ratio = Math.min(1, Math.max(0, offset / travel))
      startTop = ratio * metrics.max
      list.scrollTop = startTop
    }
    const startY = event.clientY
    setDragging(true)
    const move = (moveEvent: PointerEvent) => {
      const ratio = (moveEvent.clientY - startY) / travel
      list.scrollTop = Math.min(metrics.max, Math.max(0, startTop + ratio * metrics.max))
    }
    const finish = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      setDragging(false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  if (!visible) {
    return null
  }

  return (
    <div
      ref={trackRef}
      className={clsx(styles.scrollbar, className)}
      data-dragging={dragging ? '' : undefined}
      aria-hidden="true"
      onPointerDown={onPointerDown}
    >
      <div
        className={styles.scrollThumb}
        data-thumb=""
        style={{ height: `${thumbHeight}px`, transform: `translateY(${thumbTop}px)` }}
      />
    </div>
  )
}
