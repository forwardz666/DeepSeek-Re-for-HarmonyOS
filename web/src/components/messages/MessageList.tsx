import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import {
  buildMessageVersions,
  getVisibleMessages,
  type MessageVersions,
} from '../../services/chat/branches.js'
import {
  extractTurnsFromMessages,
  resolveActiveTurn,
  sameTurns,
  type Turn,
} from '../../services/chat/turns.js'
import { clearPendingJump, selectMessageVersion, useChatStore } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { closeSearchPanel } from '../search/searchPanelState.js'
import { AssistantMessage } from './AssistantMessage.js'
import { JumpToBottomButton } from './JumpToBottomButton.js'
import { ScrollToBottomContext } from './scrollContext.js'
import { prefersReducedMotion, stepCriticallyDampedSpring, type SpringState } from './spring.js'
import { TurnNavigator } from './TurnNavigator.js'
import { UserMessage } from './UserMessage.js'
import type { Message } from '../../services/chat/types.js'

/**
 * 会话共用可重试的附件上传失败入口，覆盖当前提问与历史消息中的附件。
 * 点击后按失败的回答重新补传附件并请求。
 */
const getUploadRetryId = (messages: Message[], streaming: boolean) => {
  const last = messages.at(-1)
  return !streaming &&
    last?.role === 'assistant' &&
    last.status === 'error' &&
    last.error?.kind === 'upload' &&
    last.error.retryable
    ? last.id
    : null
}
import styles from './MessageList.module.css'

/** 距底部小于该值时视为在底部，流式内容增长时跟随 */
const STICKY_THRESHOLD = 40
const JUMP_TO_BOTTOM_THRESHOLD = 48
const JUMP_TO_BOTTOM_MIN_HEIGHT = 64
const JUMP_SCROLL_STIFFNESS = 700
const EMPTY_VERSIONS: MessageVersions = { ids: [], index: -1 }
const INITIAL_MESSAGES = 4
const OLDER_MESSAGES = 8
const OLDER_THRESHOLD = 320
const SEARCH_JUMP_TOP_OFFSET = 10
const SEARCH_JUMP_SETTLE_MS = 650
const SEARCH_HIGHLIGHT_MS = 1800

export const MessageList = ({
  session,
  streaming,
  footer,
}: {
  session: Session
  streaming: boolean
  footer: React.ReactNode
}) => {
  const isMobile = useIsMobile()
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const desktopFooterRef = useRef<HTMLDivElement>(null)
  const jumpSlotRef = useRef<HTMLDivElement>(null)
  const stickyRef = useRef(true)
  const jumpingRef = useRef(false)
  const scrollTopRef = useRef(0)
  const jumpFrameRef = useRef(0)
  const restoreScrollRef = useRef<{ messageId: string; top: number } | null>(null)
  const jumpAnchorRef = useRef<{ messageId: string; expiresAt: number } | null>(null)
  const searchHighlightTimerRef = useRef<number | undefined>(undefined)
  const activeTurnFrameRef = useRef(0)
  const activeTurnIndexRef = useRef(-1)
  const turnJumpActiveRef = useRef<string | null>(null)
  const turnJumpNonceRef = useRef(0)
  const [activeTurnIndex, setActiveTurnIndex] = useState(-1)
  const [turnJump, setTurnJump] = useState<{
    sessionId: string
    messageId: string
    nonce: number
  } | null>(null)
  const [searchHighlight, setSearchHighlight] = useState<{
    sessionId: string
    messageId: string
    nonce: number
  } | null>(null)
  const pendingJump = useChatStore((state) =>
    state.pendingJump?.sessionId === session.id ? state.pendingJump : null
  )
  const messages = useMemo(() => getVisibleMessages(session), [session])
  const rawTurns = useMemo(() => extractTurnsFromMessages(messages), [messages])
  const previousTurnsRef = useRef<Turn[]>(rawTurns)
  const turns = useMemo(() => {
    const previous = previousTurnsRef.current
    if (sameTurns(previous, rawTurns)) {
      return previous
    }
    previousTurnsRef.current = rawTurns
    return rawTurns
  }, [rawTurns])
  const turnIds = useMemo(() => new Set(turns.map((turn) => turn.userMessageId)), [turns])
  const pendingJumpIndex = pendingJump
    ? messages.findIndex((message) => message.id === pendingJump.messageId)
    : -1
  const turnJumpIndex =
    turnJump && turnJump.sessionId === session.id
      ? messages.findIndex((message) => message.id === turnJump.messageId)
      : -1
  const latestStart = Math.max(0, messages.length - INITIAL_MESSAGES)
  const requiredStart = Math.min(
    latestStart,
    pendingJumpIndex >= 0 ? Math.max(0, pendingJumpIndex - 1) : latestStart,
    turnJumpIndex >= 0 ? Math.max(0, turnJumpIndex - 1) : latestStart
  )
  const [messageWindow, setMessageWindow] = useState({
    sessionId: session.id,
    start: requiredStart,
  })
  const start =
    messageWindow.sessionId === session.id
      ? Math.min(messageWindow.start, requiredStart)
      : requiredStart
  if (messageWindow.sessionId !== session.id || messageWindow.start !== start) {
    setMessageWindow({ sessionId: session.id, start })
  }
  const prependAnchor = useRef<{ element: Element; top: number } | null>(null)
  const [showJumpToBottom, setShowJumpToBottom] = useState(false)
  const [previousVersions, setPreviousVersions] = useState(() =>
    buildMessageVersions(session, new Map())
  )
  const versions = useMemo(
    () => buildMessageVersions(session, previousVersions),
    [session, previousVersions]
  )
  if (versions !== previousVersions) {
    setPreviousVersions(versions)
  }
  const lastMessageId = messages.at(-1)?.id
  const cancelJump = useCallback(() => {
    cancelAnimationFrame(jumpFrameRef.current)
    jumpFrameRef.current = 0
    jumpingRef.current = false
  }, [])
  const updateJumpVisibility = useCallback(() => {
    const el = scrollRef.current
    if (!el || stickyRef.current || jumpingRef.current) {
      setShowJumpToBottom(false)
      return
    }
    const footerHeight =
      !isMobile && desktopFooterRef.current ? desktopFooterRef.current.offsetHeight : 0
    const availableHeight = Math.max(0, el.clientHeight - footerHeight)
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    setShowJumpToBottom(
      availableHeight >= JUMP_TO_BOTTOM_MIN_HEIGHT && distance > JUMP_TO_BOTTOM_THRESHOLD
    )
  }, [isMobile])
  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current
    if (el && stickyRef.current && !jumpingRef.current) {
      el.scrollTop = el.scrollHeight
      scrollTopRef.current = el.scrollTop
      setShowJumpToBottom(false)
    }
  }, [])
  // 把搜索定位到的消息滚到视口顶部附近；目标未挂载时返回 false。
  const alignJumpTarget = useCallback((messageId: string) => {
    const scroll = scrollRef.current
    const content = contentRef.current
    if (!scroll || !content) {
      return false
    }
    const target = content.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(messageId)}"]`
    )
    if (!target) {
      return false
    }
    const scrollRect = scroll.getBoundingClientRect()
    const targetRect = target.getBoundingClientRect()
    const maxTop = Math.max(0, scroll.scrollHeight - scroll.clientHeight)
    const nextTop = Math.max(
      0,
      Math.min(
        maxTop,
        scroll.scrollTop + (targetRect.top - scrollRect.top) - SEARCH_JUMP_TOP_OFFSET
      )
    )
    scroll.scrollTop = nextTop
    scrollTopRef.current = scroll.scrollTop
    return true
  }, [])
  const highlightMessage = useCallback(
    (messageId: string, nonce: number) => {
      window.clearTimeout(searchHighlightTimerRef.current)
      setSearchHighlight({ sessionId: session.id, messageId, nonce })
      searchHighlightTimerRef.current = window.setTimeout(() => {
        setSearchHighlight((current) => (current?.nonce === nonce ? null : current))
      }, SEARCH_HIGHLIGHT_MS)
    },
    [session.id]
  )
  // 根据已挂载消息的位置找当前阅读轮次；目录刻度不依赖未挂载旧消息的高度。
  const updateActiveTurn = useCallback(() => {
    const scroll = scrollRef.current
    const content = contentRef.current
    if (!scroll || !content || turns.length === 0) {
      if (activeTurnIndexRef.current !== -1) {
        activeTurnIndexRef.current = -1
        setActiveTurnIndex(-1)
      }
      return
    }
    if (turns.length === 1) {
      if (activeTurnIndexRef.current !== 0) {
        activeTurnIndexRef.current = 0
        setActiveTurnIndex(0)
      }
      return
    }
    const distance = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight
    if (distance <= STICKY_THRESHOLD) {
      const last = turns.length - 1
      if (activeTurnIndexRef.current !== last) {
        activeTurnIndexRef.current = last
        setActiveTurnIndex(last)
      }
      return
    }
    const scrollRect = scroll.getBoundingClientRect()
    const tops = new Map<string, number>()
    for (const element of content.querySelectorAll<HTMLElement>('[data-message-id]')) {
      const id = element.dataset.messageId
      if (!id || !turnIds.has(id)) {
        continue
      }
      tops.set(id, element.getBoundingClientRect().top - scrollRect.top)
    }
    const next = resolveActiveTurn(
      turns,
      tops,
      Math.min(scrollRect.height * 0.28, 160),
      false
    )
    if (activeTurnIndexRef.current !== next) {
      activeTurnIndexRef.current = next
      setActiveTurnIndex(next)
    }
  }, [turnIds, turns])
  const scheduleActiveTurn = useCallback(() => {
    if (activeTurnFrameRef.current) {
      return
    }
    activeTurnFrameRef.current = requestAnimationFrame(() => {
      activeTurnFrameRef.current = 0
      updateActiveTurn()
    })
  }, [updateActiveTurn])
  const jumpToTurn = useCallback(
    (index: number) => {
      const turn = turns[index]
      if (!turn) {
        return
      }
      closeSearchPanel()
      cancelJump()
      jumpAnchorRef.current = null
      stickyRef.current = false
      setShowJumpToBottom(false)
      turnJumpActiveRef.current = session.id
      turnJumpNonceRef.current += 1
      setTurnJump({
        sessionId: session.id,
        messageId: turn.userMessageId,
        nonce: turnJumpNonceRef.current,
      })
    },
    [cancelJump, session.id, turns]
  )
  const stopFollowing = useCallback(() => {
    jumpAnchorRef.current = null
    cancelJump()
    stickyRef.current = false
    updateJumpVisibility()
  }, [cancelJump, updateJumpVisibility])
  const jumpToBottom = useCallback(() => {
    const el = scrollRef.current
    if (!el || jumpingRef.current) {
      return
    }
    const initialTarget = Math.max(0, el.scrollHeight - el.clientHeight)
    if (el.scrollTop >= initialTarget - 0.5 || prefersReducedMotion()) {
      el.scrollTop = el.scrollHeight
      scrollTopRef.current = el.scrollTop
      stickyRef.current = true
      setShowJumpToBottom(false)
      return
    }
    cancelJump()
    jumpingRef.current = true
    // 到达底部前不恢复 stickyRef，避免流式增长触发 ResizeObserver 瞬间拉底打断弹簧动画。
    stickyRef.current = false
    setShowJumpToBottom(false)

    let state: SpringState = { value: el.scrollTop, velocity: 0 }
    let lastTime = performance.now()
    const step = (now: number) => {
      if (!jumpingRef.current || scrollRef.current !== el) {
        jumpFrameRef.current = 0
        jumpingRef.current = false
        return
      }
      const target = Math.max(0, el.scrollHeight - el.clientHeight)
      if (target <= 0) {
        el.scrollTop = el.scrollHeight
        scrollTopRef.current = el.scrollTop
        jumpingRef.current = false
        jumpFrameRef.current = 0
        stickyRef.current = true
        setShowJumpToBottom(false)
        return
      }
      const stepTime = now > lastTime ? now : lastTime
      const dt = Math.min(0.05, (stepTime - lastTime) / 1000)
      lastTime = stepTime
      state = stepCriticallyDampedSpring(state, target, JUMP_SCROLL_STIFFNESS, dt)
      if (state.value >= target) {
        state = { value: target, velocity: Math.min(0, state.velocity) }
      }
      el.scrollTop = state.value
      scrollTopRef.current = el.scrollTop
      if (Math.abs(target - state.value) <= 0.5 && Math.abs(state.velocity) < 12) {
        el.scrollTop = el.scrollHeight
        scrollTopRef.current = el.scrollTop
        jumpingRef.current = false
        jumpFrameRef.current = 0
        stickyRef.current = true
        setShowJumpToBottom(false)
        return
      }
      jumpFrameRef.current = requestAnimationFrame(step)
    }
    jumpFrameRef.current = requestAnimationFrame(step)
  }, [cancelJump])
  // 内容、键盘和输入框高度变化时，继续遵循当前跟随状态，或刷新回到底部按钮的显示状态。
  useLayoutEffect(() => {
    const content = contentRef.current
    const scroll = scrollRef.current
    const desktopFooter = desktopFooterRef.current
    const root = rootRef.current
    if (!content || !scroll) {
      return
    }
    const syncFooterInset = () => {
      if (!root) {
        return
      }
      if (!isMobile && desktopFooter) {
        root.style.setProperty('--turn-nav-bottom', `${desktopFooter.offsetHeight}px`)
      } else {
        root.style.removeProperty('--turn-nav-bottom')
      }
    }
    syncFooterInset()
    // 搜索定位后的一小段时间内继续对准目标消息，避免首帧高度未稳定时被其他布局变化带偏。
    const keepView = () => {
      syncFooterInset()
      scheduleActiveTurn()
      const jumpAnchor = jumpAnchorRef.current
      if (jumpAnchor) {
        if (performance.now() < jumpAnchor.expiresAt) {
          stickyRef.current = false
          alignJumpTarget(jumpAnchor.messageId)
          return
        }
        jumpAnchorRef.current = null
      }
      if (stickyRef.current && !jumpingRef.current) {
        scrollToBottom()
      } else {
        updateJumpVisibility()
      }
    }
    const observer = new ResizeObserver(keepView)
    observer.observe(content)
    observer.observe(scroll)
    if (!isMobile && desktopFooter) {
      observer.observe(desktopFooter)
    }
    return () => {
      observer.disconnect()
      root?.style.removeProperty('--turn-nav-bottom')
    }
  }, [alignJumpTarget, isMobile, scheduleActiveTurn, scrollToBottom, updateJumpVisibility])

  // 首屏从最近几条消息开始。向上浏览时逐批补齐，保持原来的阅读位置。
  useLayoutEffect(() => {
    const scroll = scrollRef.current
    const content = contentRef.current
    if (!scroll || !content) {
      return
    }
    const anchor = prependAnchor.current
    prependAnchor.current = null
    if (anchor?.element.isConnected && !stickyRef.current) {
      scroll.scrollTop += anchor.element.getBoundingClientRect().top - anchor.top
      scrollTopRef.current = scroll.scrollTop
    }
    if (!start) {
      return
    }

    let frame = 0
    const loadOlder = () => {
      if (frame || jumpingRef.current) {
        return
      }
      frame = requestAnimationFrame(() => {
        frame = 0
        if (jumpingRef.current) {
          return
        }
        const fits = scroll.scrollHeight - scroll.clientHeight <= STICKY_THRESHOLD
        if (!fits && (stickyRef.current || scroll.scrollTop > OLDER_THRESHOLD)) {
          return
        }
        const element = content.firstElementChild
        if (element) {
          prependAnchor.current = { element, top: element.getBoundingClientRect().top }
        }
        setMessageWindow({ sessionId: session.id, start: Math.max(0, start - OLDER_MESSAGES) })
      })
    }
    const observer = new ResizeObserver(loadOlder)
    observer.observe(scroll)
    observer.observe(content)
    scroll.addEventListener('scroll', loadOlder, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      scroll.removeEventListener('scroll', loadOlder)
    }
  }, [isMobile, session.id, start])

  // 切换版本后将选择器留在原位置，避免回答长短变化导致操作区跳出视口。
  useLayoutEffect(() => {
    const anchor = restoreScrollRef.current
    const scroll = scrollRef.current
    if (anchor && scroll) {
      const switcher = scroll.querySelector<HTMLElement>(
        `[data-message-version="${CSS.escape(anchor.messageId)}"]`
      )
      if (switcher) {
        scroll.scrollTop += switcher.getBoundingClientRect().top - anchor.top
      }
      restoreScrollRef.current = null
      scrollTopRef.current = scroll.scrollTop
      updateJumpVisibility()
      return
    }
    if (
      useChatStore.getState().pendingJump?.sessionId === session.id ||
      turnJumpActiveRef.current === session.id
    ) {
      return
    }
    jumpAnchorRef.current = null
    cancelJump()
    stickyRef.current = true
    scrollToBottom()
  }, [session.id, lastMessageId, cancelJump, scrollToBottom, updateJumpVisibility])

  // 消费来自搜索结果的消息定位请求：滚动到目标消息并显示短暂底色高亮，随后自动淡出。
  useLayoutEffect(() => {
    if (!pendingJump) {
      return
    }
    if (pendingJumpIndex < 0) {
      clearPendingJump(pendingJump.nonce)
      return
    }
    cancelJump()
    stickyRef.current = false
    if (alignJumpTarget(pendingJump.messageId)) {
      jumpAnchorRef.current = {
        messageId: pendingJump.messageId,
        expiresAt: performance.now() + SEARCH_JUMP_SETTLE_MS,
      }
      highlightMessage(pendingJump.messageId, pendingJump.nonce)
      clearPendingJump(pendingJump.nonce)
    }
  }, [
    alignJumpTarget,
    cancelJump,
    highlightMessage,
    pendingJump,
    pendingJumpIndex,
    session.id,
    start,
  ])

  // 对话目录跳转：必要时先扩大消息窗口挂载目标，再滚到该轮提问并短暂高亮。
  useLayoutEffect(() => {
    if (!turnJump || turnJump.sessionId !== session.id) {
      return
    }
    if (turnJumpIndex < 0) {
      turnJumpActiveRef.current = null
      setTurnJump(null)
      return
    }
    cancelJump()
    stickyRef.current = false
    if (!alignJumpTarget(turnJump.messageId)) {
      return
    }
    jumpAnchorRef.current = {
      messageId: turnJump.messageId,
      expiresAt: performance.now() + SEARCH_JUMP_SETTLE_MS,
    }
    highlightMessage(turnJump.messageId, turnJump.nonce)
    turnJumpActiveRef.current = null
    setTurnJump(null)
    updateJumpVisibility()
    scheduleActiveTurn()
  }, [
    alignJumpTarget,
    cancelJump,
    highlightMessage,
    scheduleActiveTurn,
    session.id,
    start,
    turnJump,
    turnJumpIndex,
    updateJumpVisibility,
  ])

  useEffect(closeSearchPanel, [session.id, lastMessageId])
  useEffect(() => {
    setTurnJump(null)
    turnJumpActiveRef.current = null
  }, [session.id])
  useEffect(() => cancelJump, [cancelJump])
  useEffect(
    () => () => {
      window.clearTimeout(searchHighlightTimerRef.current)
      cancelAnimationFrame(activeTurnFrameRef.current)
    },
    []
  )

  const selectVersion = useCallback(
    (messageId: string, anchorTop: number) => {
      if (streaming) {
        return
      }
      cancelJump()
      restoreScrollRef.current = { messageId, top: anchorTop }
      stickyRef.current = false
      closeSearchPanel()
      selectMessageVersion(session.id, messageId)
    },
    [cancelJump, session.id, streaming]
  )

  // 跨移动端断点时切换滚动层，并保持输入框、当前阅读位置与回到底部按钮状态。
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) {
      return
    }
    cancelJump()
    if (stickyRef.current) {
      scrollToBottom()
    } else {
      el.scrollTop = scrollTopRef.current
      updateJumpVisibility()
    }
    const onScroll = () => {
      scheduleActiveTurn()
      const scrollTop = el.scrollTop
      if (jumpingRef.current) {
        scrollTopRef.current = scrollTop
        return
      }
      const clientHeight = el.clientHeight
      const scrollHeight = el.scrollHeight
      const distance = scrollHeight - scrollTop - clientHeight
      // 仅在用户向上滚动时停止跟随底部，布局或内容增高时保持跟随状态。
      if (distance < STICKY_THRESHOLD) {
        stickyRef.current = true
      } else if (scrollTop < scrollTopRef.current) {
        // 用户主动向上滚动时放弃搜索定位锚点，后续高度变化继续按跟随状态处理。
        jumpAnchorRef.current = null
        stickyRef.current = false
      }
      scrollTopRef.current = scrollTop
      if (stickyRef.current) {
        setShowJumpToBottom(false)
        return
      }
      const footerHeight =
        !isMobile && desktopFooterRef.current ? desktopFooterRef.current.offsetHeight : 0
      const availableHeight = Math.max(0, clientHeight - footerHeight)
      setShowJumpToBottom(
        availableHeight >= JUMP_TO_BOTTOM_MIN_HEIGHT && distance > JUMP_TO_BOTTOM_THRESHOLD
      )
    }
    const interruptJump = (event: Event) => {
      if (!jumpingRef.current) {
        return
      }
      const target = event.target
      if (
        target instanceof Node &&
        (desktopFooterRef.current?.contains(target) || jumpSlotRef.current?.contains(target))
      ) {
        return
      }
      cancelJump()
      stickyRef.current = false
      scrollTopRef.current = el.scrollTop
      updateJumpVisibility()
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    el.addEventListener('touchstart', interruptJump, { passive: true })
    el.addEventListener('pointerdown', interruptJump, { passive: true })
    el.addEventListener('wheel', interruptJump, { passive: true })
    return () => {
      cancelJump()
      el.removeEventListener('scroll', onScroll)
      el.removeEventListener('touchstart', interruptJump)
      el.removeEventListener('pointerdown', interruptJump)
      el.removeEventListener('wheel', interruptJump)
    }
  }, [isMobile, cancelJump, scheduleActiveTurn, scrollToBottom, updateJumpVisibility])

  // 切换会话、消息窗口或断点后立即刷新当前轮次（含初始滚到底部后的状态）。
  useLayoutEffect(() => {
    if (activeTurnFrameRef.current) {
      cancelAnimationFrame(activeTurnFrameRef.current)
      activeTurnFrameRef.current = 0
    }
    updateActiveTurn()
  }, [isMobile, session.id, start, updateActiveTurn])

  const lastIndex = messages.length - 1
  const uploadRetryId = getUploadRetryId(messages, streaming)
  const jumpButton = (
    <JumpToBottomButton
      visible={showJumpToBottom}
      streaming={streaming}
      resetKey={session.id}
      onClick={jumpToBottom}
    />
  )
  const turnNavigator =
    turns.length > 1 ? (
      <TurnNavigator
        turns={turns}
        activeIndex={activeTurnIndex}
        isMobile={isMobile}
        onJump={jumpToTurn}
      />
    ) : null
  return (
    <ScrollToBottomContext.Provider value={stopFollowing}>
      <div ref={rootRef} className={styles.root}>
        <div ref={isMobile ? undefined : scrollRef} className={styles.container}>
          <div className={styles.scrollArea}>
            <div ref={isMobile ? scrollRef : undefined} className={styles.scroll}>
              <div ref={contentRef} className={styles.column}>
                {messages.slice(start).map((message, offset) => {
                  const index = start + offset
                  const highlightNonce =
                    searchHighlight?.sessionId === session.id &&
                    searchHighlight.messageId === message.id
                      ? searchHighlight.nonce
                      : null
                  return message.role === 'user' ? (
                    <UserMessage
                      key={message.id}
                      sessionId={session.id}
                      message={message}
                      retryUploadId={uploadRetryId}
                      isFirst={index === 0}
                      isLast={index === lastIndex || index === lastIndex - 1}
                      busy={streaming}
                      searchHighlightNonce={highlightNonce}
                      versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                      onSelectVersion={selectVersion}
                    />
                  ) : (
                    <AssistantMessage
                      key={message.id}
                      sessionId={session.id}
                      message={message}
                      isLast={index === lastIndex}
                      streaming={streaming && index === lastIndex}
                      busy={streaming}
                      searchHighlightNonce={highlightNonce}
                      versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                      onSelectVersion={selectVersion}
                    />
                  )
                })}
              </div>
            </div>
            {isMobile ? turnNavigator : null}
            {isMobile ? (
              <div ref={jumpSlotRef} className={styles.mobileJumpSlot}>
                {jumpButton}
              </div>
            ) : null}
          </div>
          {isMobile ? (
            footer
          ) : (
            <div ref={desktopFooterRef} className={styles.desktopFooter}>
              <div ref={jumpSlotRef} className={styles.desktopJumpSlot}>
                {jumpButton}
              </div>
              {footer}
            </div>
          )}
        </div>
        {!isMobile ? turnNavigator : null}
      </div>
    </ScrollToBottomContext.Provider>
  )
}
