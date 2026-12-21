import clsx from 'clsx'
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { Turn } from '../../services/chat/turns.js'
import styles from './TurnNavigator.module.css'

/** 长按多久进入选轮模式；与移动端约 350ms 的手感保持一致。 */
const LONG_PRESS_MS = 350
/** 长按激活前允许的轻微抖动，超过即视为普通触摸。 */
const PRESS_CANCEL_DISTANCE = 10
/** 选轮过程中横向滑出该距离则取消，避免误跳。 */
const DRAG_CANCEL_X = 48
const TURN_GAP = 24
const RAIL_PADDING = 14
const PANEL_OPEN_DELAY = 70
const PANEL_CLOSE_DELAY = 160

export const TurnNavigator = memo(function TurnNavigator({
  turns,
  activeIndex,
  isMobile,
  onJump,
}: {
  turns: Turn[]
  activeIndex: number
  isMobile: boolean
  onJump: (index: number) => void
}) {
  const t = useTranslate()
  const rootRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const pressTimerRef = useRef<number | undefined>(undefined)
  const openTimerRef = useRef<number | undefined>(undefined)
  const closeTimerRef = useRef<number | undefined>(undefined)
  const pressRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    lastY: number
    activated: boolean
    cancelled: boolean
    index: number
  } | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)
  const [drag, setDrag] = useState<{ index: number; y: number } | null>(null)

  const count = turns.length
  const safeActive = count > 0 ? Math.max(0, Math.min(count - 1, activeIndex)) : 0
  const displayIndex = drag ? drag.index : safeActive

  const clearPressTimer = useCallback(() => {
    if (pressTimerRef.current !== undefined) {
      window.clearTimeout(pressTimerRef.current)
      pressTimerRef.current = undefined
    }
  }, [])
  const clearHoverTimers = useCallback(() => {
    if (openTimerRef.current !== undefined) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = undefined
    }
    if (closeTimerRef.current !== undefined) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = undefined
    }
  }, [])

  const turnAtClientY = useCallback(
    (clientY: number): number | null => {
      const track = trackRef.current
      if (!track || count <= 0) {
        return null
      }
      const rect = track.getBoundingClientRect()
      if (rect.height <= 0) {
        return 0
      }
      const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))
      return Math.round(ratio * (count - 1))
    },
    [count]
  )

  const previewPosition = useCallback((clientY: number): number => {
    const root = rootRef.current
    if (!root) {
      return 0
    }
    const rect = root.getBoundingClientRect()
    return Math.max(48, Math.min(Math.max(48, rect.height - 48), clientY - rect.top))
  }, [])

  const titleFor = useCallback(
    (turn: Turn): string => {
      if (turn.title) {
        return turn.title
      }
      if (turn.kind === 'image') {
        return turn.attachmentCount > 1
          ? `${t('turnImage')} × ${turn.attachmentCount}`
          : t('turnImage')
      }
      if (turn.kind === 'file') {
        return t('turnAttachment')
      }
      return t('turnEmpty')
    },
    [t]
  )

  const scheduleClosePanel = useCallback(() => {
    if (closeTimerRef.current !== undefined) {
      window.clearTimeout(closeTimerRef.current)
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = undefined
      if (!rootRef.current?.contains(document.activeElement)) {
        setPanelOpen(false)
      }
    }, PANEL_CLOSE_DELAY)
  }, [])

  useEffect(
    () => () => {
      clearPressTimer()
      clearHoverTimers()
    },
    [clearHoverTimers, clearPressTimer]
  )

  useEffect(() => {
    if (isMobile) {
      clearHoverTimers()
      setPanelOpen(false)
      setHoverIndex(null)
    } else {
      clearPressTimer()
      pressRef.current = null
      setDrag(null)
    }
  }, [clearHoverTimers, clearPressTimer, isMobile])

  useEffect(() => {
    if (count > 1) {
      return
    }
    setPanelOpen(false)
    setDrag(null)
    pressRef.current = null
    clearPressTimer()
  }, [clearPressTimer, count])

  // 目录打开时把当前轮次滚到可见位置，不带动聊天正文滚动。
  useEffect(() => {
    if (!panelOpen || isMobile) {
      return
    }
    const list = listRef.current
    const item = list?.querySelector<HTMLElement>('[data-active="true"]')
    if (!list || !item) {
      return
    }
    const listRect = list.getBoundingClientRect()
    const itemRect = item.getBoundingClientRect()
    if (itemRect.top < listRect.top) {
      list.scrollTop -= listRect.top - itemRect.top
    } else if (itemRect.bottom > listRect.bottom) {
      list.scrollTop += itemRect.bottom - listRect.bottom
    }
  }, [activeIndex, isMobile, panelOpen])

  if (count <= 1) {
    return null
  }

  const naturalHeight = Math.max(56, (count - 1) * TURN_GAP + RAIL_PADDING * 2)
  const previewTurn = drag ? turns[displayIndex] : null

  const handleRailPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isMobile || !event.isPrimary) {
      return
    }
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return
    }
    event.preventDefault()
    clearPressTimer()
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // 指针捕获不可用时仍可依赖冒泡中的移动事件。
    }
    pressRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastY: event.clientY,
      activated: false,
      cancelled: false,
      index: turnAtClientY(event.clientY) ?? safeActive,
    }
    pressTimerRef.current = window.setTimeout(() => {
      pressTimerRef.current = undefined
      const press = pressRef.current
      if (!press || press.cancelled) {
        return
      }
      press.activated = true
      const index = turnAtClientY(press.lastY) ?? press.index
      press.index = index
      setDrag({ index, y: previewPosition(press.lastY) })
    }, LONG_PRESS_MS)
  }

  const handleRailPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isMobile) {
      const index = turnAtClientY(event.clientY)
      setHoverIndex((current) => (current === index ? current : index))
      return
    }
    const press = pressRef.current
    if (!press || press.pointerId !== event.pointerId) {
      return
    }
    press.lastY = event.clientY
    if (!press.activated) {
      if (
        Math.hypot(event.clientX - press.startX, event.clientY - press.startY) >
        PRESS_CANCEL_DISTANCE
      ) {
        clearPressTimer()
        press.cancelled = true
        pressRef.current = null
        try {
          event.currentTarget.releasePointerCapture(event.pointerId)
        } catch {
          // 已经释放时忽略。
        }
      }
      return
    }
    event.preventDefault()
    if (press.cancelled) {
      return
    }
    if (Math.abs(event.clientX - press.startX) > DRAG_CANCEL_X) {
      press.cancelled = true
      setDrag(null)
      return
    }
    const index = turnAtClientY(event.clientY)
    if (index === null) {
      return
    }
    press.index = index
    const y = previewPosition(event.clientY)
    setDrag((current) =>
      current && current.index === index && current.y === y ? current : { index, y }
    )
  }

  const finishPress = (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const press = pressRef.current
    if (!press || press.pointerId !== event.pointerId) {
      return
    }
    clearPressTimer()
    pressRef.current = null
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch {
      // 指针捕获已释放时忽略。
    }
    if (cancelled || press.cancelled) {
      setDrag(null)
      return
    }
    // 短按直接跳到按下的刻度（不显示预览卡）；长按拖动后松手跳到选中轮次。
    const index = turnAtClientY(event.clientY) ?? press.index
    setDrag(null)
    onJump(index)
  }

  return (
    <div ref={rootRef} className={styles.navigator}>
      {previewTurn && drag ? (
        <div className={styles.preview} style={{ top: drag.y }} aria-hidden="true">
          <span className={styles.previewRound}>{t('turnRound', { count: displayIndex + 1 })}</span>
          <span className={styles.previewTitle}>{titleFor(previewTurn)}</span>
        </div>
      ) : null}
      <div
        className={styles.anchor}
        onFocus={() => {
          if (!isMobile) {
            clearHoverTimers()
            setPanelOpen(true)
          }
        }}
        onBlur={(event) => {
          if (isMobile) {
            return
          }
          const next = event.relatedTarget
          if (next instanceof Node && event.currentTarget.contains(next)) {
            return
          }
          clearHoverTimers()
          setPanelOpen(false)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && panelOpen) {
            event.stopPropagation()
            setPanelOpen(false)
          }
        }}
      >
        <div
          className={clsx(styles.rail, drag && styles.railDragging)}
          style={{ '--turn-natural-height': `${naturalHeight}px` } as CSSProperties}
          role="slider"
          aria-orientation="vertical"
          aria-label={
            isMobile
              ? `${t('turnOutlineLabel')} · ${t('turnLongPressHint')}`
              : t('turnOutlineLabel')
          }
          aria-valuemin={1}
          aria-valuemax={count}
          aria-valuenow={displayIndex + 1}
          aria-valuetext={
            `${t('turnRound', { count: displayIndex + 1 })} · ${titleFor(turns[displayIndex])}`
          }
          tabIndex={0}
          onPointerDown={handleRailPointerDown}
          onPointerMove={handleRailPointerMove}
          onPointerUp={(event) => finishPress(event, false)}
          onPointerCancel={(event) => finishPress(event, true)}
          onLostPointerCapture={(event) => {
            const press = pressRef.current
            if (!isMobile || !press || press.pointerId !== event.pointerId) {
              return
            }
            clearPressTimer()
            pressRef.current = null
            setDrag(null)
          }}
          onPointerEnter={(event) => {
            if (isMobile || event.pointerType === 'touch') {
              return
            }
            if (closeTimerRef.current !== undefined) {
              window.clearTimeout(closeTimerRef.current)
              closeTimerRef.current = undefined
            }
            if (!panelOpen && openTimerRef.current === undefined) {
              openTimerRef.current = window.setTimeout(() => {
                openTimerRef.current = undefined
                setPanelOpen(true)
              }, PANEL_OPEN_DELAY)
            }
          }}
          onPointerLeave={(event) => {
            if (isMobile || event.pointerType === 'touch') {
              return
            }
            if (openTimerRef.current !== undefined) {
              window.clearTimeout(openTimerRef.current)
              openTimerRef.current = undefined
            }
            setHoverIndex(null)
            scheduleClosePanel()
          }}
          onClick={(event) => {
            if (isMobile) {
              return
            }
            const index = turnAtClientY(event.clientY)
            if (index !== null) {
              onJump(index)
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
              event.preventDefault()
              if (displayIndex > 0) {
                onJump(displayIndex - 1)
              }
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
              event.preventDefault()
              if (displayIndex < count - 1) {
                onJump(displayIndex + 1)
              }
            } else if (event.key === 'Home') {
              event.preventDefault()
              onJump(0)
            } else if (event.key === 'End') {
              event.preventDefault()
              onJump(count - 1)
            } else if (!isMobile && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault()
              setPanelOpen((open) => !open)
            }
          }}
          onContextMenu={(event) => event.preventDefault()}
          onDragStart={(event) => event.preventDefault()}
        >
          <div ref={trackRef} className={styles.track}>
            {turns.map((turn, index) => (
              <span
                key={turn.userMessageId}
                className={clsx(
                  styles.tickSlot,
                  index === displayIndex && styles.tickSlotActive,
                  !isMobile &&
                    index === hoverIndex &&
                    index !== displayIndex &&
                    styles.tickSlotHovered
                )}
                style={{ top: `${(index / (count - 1)) * 100}%` }}
              >
                <span className={styles.tick} />
              </span>
            ))}
          </div>
        </div>
        {!isMobile && panelOpen ? (
          <div
            className={styles.panelWrap}
            onPointerEnter={(event) => {
              if (event.pointerType === 'touch') {
                return
              }
              if (closeTimerRef.current !== undefined) {
                window.clearTimeout(closeTimerRef.current)
                closeTimerRef.current = undefined
              }
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === 'touch') {
                return
              }
              scheduleClosePanel()
            }}
          >
            <div
              ref={listRef}
              className={styles.panelList}
              role="navigation"
              aria-label={t('turnOutlineLabel')}
            >
              {turns.map((turn, index) => (
                <button
                  key={turn.userMessageId}
                  type="button"
                  className={clsx(
                    styles.turnItem,
                    index === displayIndex && styles.turnItemActive
                  )}
                  data-active={index === displayIndex ? 'true' : undefined}
                  aria-current={index === displayIndex ? 'true' : undefined}
                  onClick={() => {
                    clearHoverTimers()
                    setPanelOpen(false)
                    onJump(index)
                  }}
                >
                  <span className={styles.turnItemRound}>
                    {t('turnRound', { count: index + 1 })}
                  </span>
                  <span className={styles.turnItemTitle}>{titleFor(turn)}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
})
