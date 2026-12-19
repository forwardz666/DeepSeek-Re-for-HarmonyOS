import clsx from 'clsx'
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { android } from '../../app/android.js'
import { useAndroidBackInterception } from '../../app/useAndroidBackInterception.js'
import {
  IconGlobeLanguageOutline14,
  IconPaperclipOutline16,
  IconSendOutline16,
  IconStopFill16,
  IconThinkOutline14,
} from '../base/icons.js'
import { setSearch, setThinking, useSettings } from '../../services/settings.js'
import {
  DEEPSEEK_DEFAULT_TARGET,
  resolveChatTarget,
  resolveMessageTarget,
  resolveNewChatTarget,
  supportsDeepSeekExtensions,
} from '../../services/api/chatConfig.js'
import { useIsMobile } from '../../app/viewport.js'
import { sendMessage, stopReply, useChatStore } from '../../services/chat/store.js'
import {
  addDraftFiles,
  EMPTY_DRAFT,
  getDraft,
  prepareDraftMessage,
  removeDraftAttachment,
  replaceDraftImage,
  retryDraftAttachment,
  setDraftText,
  useDrafts,
} from '../../services/chat/drafts.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import { IconButton } from '../base/IconButton.js'
import { AndroidCircle } from '../base/AndroidIcons.js'
import { Tooltip } from '../base/Tooltip.js'
import { ensureApiKey } from '../settings/settingsDialogState.js'
import { DragMask, useFileDrop } from './DragMask.js'
import { showToast } from '../base/toastState.js'
import { ACCEPT, isAttachmentImage, useUploads } from '../../services/attachments.js'
import { DraftAttachments } from './DraftAttachments.js'
import { useVoiceInput } from './useVoiceInput.js'
import { VoiceButton } from './VoiceButton.js'
import { Spectrum } from './Spectrum.js'
import { AndroidAttachments } from './AndroidAttachments.js'
import { AndroidDraftAttachments } from './AndroidDraftAttachments.js'
import { AndroidImageViewer } from '../files/AndroidImageViewer.js'
import { AndroidVoiceOverlay } from './AndroidVoiceOverlay.js'
import { ChatBackendSwitch } from './ChatBackendSwitch.js'
import { useHoldToTalk } from './useHoldToTalk.js'
import { useTranslate } from '../../i18n/index.js'
import styles from './ChatInput.module.css'

const useVoiceMode = create<{ enabled: boolean }>(() => ({ enabled: false }))

/** 输入框：自适应高度的文本框 + 文件 + 深度思考与智能搜索开关 + 语音输入 + 发送 / 停止 */
export const ChatInput = memo(function ChatInput({ sessionId }: { sessionId: string | null }) {
  // 切换目标时释放录音、转写和 DOM 状态；文字与附件由草稿服务保留。
  return <Input key={sessionId === null ? 'new' : `session:${sessionId}`} sessionId={sessionId} />
})

const Input = ({ sessionId }: { sessionId: string | null }) => {
  const t = useTranslate()
  const draft = useDrafts((state) => state.drafts.get(sessionId) ?? EMPTY_DRAFT)
  const { text, attachments } = draft
  const catalog = useSettings((state) => state.chatCatalog)
  const defaultTargetMode = useSettings((state) => state.defaultTargetMode)
  const fixedTarget = useSettings((state) => state.fixedTarget)
  const lastUsedTarget = useSettings((state) => state.lastUsedTarget)
  const draftTarget = useSettings((state) => state.draftTarget)
  const sessionProvider = useChatStore((state) =>
    sessionId ? state.sessionCache[sessionId]?.providerId : undefined
  )
  const sessionModel = useChatStore((state) =>
    sessionId ? state.sessionCache[sessionId]?.modelId : undefined
  )
  const currentTarget =
    sessionId === null
      ? resolveNewChatTarget(
          catalog,
          defaultTargetMode,
          fixedTarget,
          lastUsedTarget,
          draftTarget
        )
      : ((sessionProvider
          ? resolveMessageTarget(catalog, sessionProvider, sessionModel, undefined)
          : resolveChatTarget(catalog, DEEPSEEK_DEFAULT_TARGET)) ??
        resolveChatTarget(catalog, DEEPSEEK_DEFAULT_TARGET)!)
  const customEndpoint = currentTarget.providerKind === 'external'
  // 官方 DeepSeek 的服务端搜索只有受支持的模型能用（Pro 等不支持），此时不显示搜索开关。
  const showSearch = customEndpoint || supportsDeepSeekExtensions(currentTarget.apiModelId)
  const apiKey = useSettings((state) => state.apiKey)
  const uploadKey = customEndpoint ? null : apiKey
  const setText = (value: string) => setDraftText(sessionId, value)
  const draftReady = useUploads(
    (state) => prepareDraftMessage(draft, state.tasks, customEndpoint) !== null
  )
  const imagesUploading = useUploads(
    (state) =>
      !customEndpoint &&
      attachments.some(
        (item) =>
          item.isImage && (!state.tasks[item.id] || state.tasks[item.id].status === 'uploading')
      )
  )
  const streaming = useChatStore(
    (state) => sessionId !== null && Object.hasOwn(state.streaming, sessionId)
  )
  const thinking = useSettings((state) => state.thinking)
  const importingHistory = useChatStore((state) => state.importingHistory)
  const isMobile = useIsMobile()
  const search = useSettings((state) => state.search)
  const thinkingAvailable = currentTarget.capabilities.thinking
  const effectiveThinking = thinkingAvailable ? thinking : false
  // 外部接口需要 Provider 声明标准工具协议；搜索由 App 执行 DeepSeek Search API。
  const searchSupported = currentTarget.supportsSearch
  const searchAvailable = searchSupported && (!customEndpoint || Boolean(apiKey))
  const effectiveSearch = searchAvailable ? search : false
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const togglesRef = useRef<HTMLDivElement>(null)
  const voiceMode = useVoiceMode((state) => state.enabled)
  const [showAttachments, setShowAttachments] = useState(false)
  const [previewId, setPreviewId] = useState<string>()
  const preview = attachments.find((item) => item.id === previewId)
  const [typing, setTyping] = useState(false)
  const sendSpoken = useRef(false)

  useEffect(() => {
    if (!uploadKey) {
      return
    }
    for (const { id } of attachments) {
      if (!useUploads.getState().tasks[id]) {
        retryDraftAttachment(sessionId, id, uploadKey)
      }
    }
  }, [attachments, sessionId, uploadKey])

  useEffect(() => {
    if (!apiKey) {
      useVoiceMode.setState({ enabled: false })
    }
  }, [apiKey])

  useLayoutEffect(() => {
    const toggles = togglesRef.current
    if (!toggles) {
      return
    }

    if (android) {
      toggles.classList.remove(styles.collapsedToggles)
      const updateFade = () => {
        const overflow = toggles.scrollWidth - toggles.clientWidth > 1
        const fadeLeft = overflow && toggles.scrollLeft > 1
        const fadeRight =
          overflow && toggles.scrollLeft + toggles.clientWidth < toggles.scrollWidth - 1
        const fade =
          fadeLeft && fadeRight ? 'both' : fadeRight ? 'right' : fadeLeft ? 'left' : ''
        if (fade) {
          toggles.dataset.fade = fade
        } else {
          delete toggles.dataset.fade
        }
      }

      updateFade()
      const observer = new ResizeObserver(updateFade)
      observer.observe(toggles)
      toggles.addEventListener('scroll', updateFade, { passive: true })
      return () => {
        observer.disconnect()
        toggles.removeEventListener('scroll', updateFade)
        delete toggles.dataset.fade
      }
    }

    const updateLabels = () => {
      toggles.classList.remove(styles.collapsedToggles)
      toggles.classList.toggle(styles.collapsedToggles, toggles.scrollWidth > toggles.clientWidth)
    }

    updateLabels()
    const observer = new ResizeObserver(updateLabels)
    observer.observe(toggles)
    return () => observer.disconnect()
  }, [customEndpoint, showSearch, t])

  const acceptFiles = (files: File[], recentPhotoId?: string) => {
    if (
      files.length === 0 ||
      useChatStore.getState().importingHistory ||
      !ensureApiKey(false, currentTarget)
    ) {
      return
    }
    if (!currentTarget.capabilities.vision && files.some(isAttachmentImage)) {
      showToast(t('visionUnsupported'))
      return
    }
    const error = addDraftFiles(sessionId, files, uploadKey, recentPhotoId)
    if (error) {
      showToast(error)
    }
  }
  const retryFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory && uploadKey && ensureApiKey(true)) {
        retryDraftAttachment(sessionId, id, uploadKey)
      }
    },
    [sessionId, uploadKey]
  )
  const removeFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory) {
        removeDraftAttachment(sessionId, id)
      }
    },
    [sessionId]
  )
  const dragging = useFileDrop(acceptFiles)

  /** 转写结果插入到光标处，并把光标移到插入内容之后 */
  const voice = useVoiceInput((transcript) => {
    const textarea = textareaRef.current
    const current = getDraft(sessionId).text
    const start = textarea?.selectionStart ?? current.length
    const end = textarea?.selectionEnd ?? current.length
    setText(current.slice(0, start) + transcript + current.slice(end))
    if (sendSpoken.current) {
      sendSpoken.current = false
      if (!useChatStore.getState().importingHistory && ensureApiKey(false, currentTarget)) {
        stopReadAloud()
        sendMessage(sessionId)
      }
      return
    }
    requestAnimationFrame(() => {
      textarea?.focus({ preventScroll: true })
      textarea?.setSelectionRange(start + transcript.length, start + transcript.length)
    })
  })
  const hold = useHoldToTalk(voice, () => {
    if (importingHistory || streaming || !ensureApiKey(true)) {
      return false
    }
    setShowAttachments(false)
    sendSpoken.current = true
    return true
  })

  // 欢迎页导入后会话 ID 不变，不能依赖卸载取消语音；订阅开始事件也覆盖快速完成的导入。
  const cancelVoice = voice.cancel
  useEffect(
    () =>
      useChatStore.subscribe((state, previous) => {
        if (state.importingHistory && !previous.importingHistory) {
          cancelVoice()
          setPreviewId(undefined)
        }
      }),
    [cancelVoice]
  )

  // 移动端录音时用频谱替代输入框内容
  const recording = voice.status === 'recording'
  const voiceOverlayActive = recording || voice.status === 'transcribing'

  const focusComposer = useCallback(() => {
    setShowAttachments(false)
    useVoiceMode.setState({ enabled: false })
    if (android) {
      setTyping(true)
    }
    requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }))
  }, [])

  useEffect(() => {
    if (!android) {
      return
    }
    const onFocusRequest = (event: Event) => {
      if ((event as CustomEvent<string>).detail === sessionId) {
        focusComposer()
      }
    }
    window.addEventListener('android-focus-composer', onFocusRequest)
    return () => window.removeEventListener('android-focus-composer', onFocusRequest)
  }, [focusComposer, sessionId])

  // 排队、上传中或上传失败的附件都留在输入框，全部上传成功后才能发送
  const canSend = !importingHistory && !streaming && voice.status === 'idle' && draftReady
  const showSend = !android || streaming || draftReady || typing

  useAndroidBackInterception(showAttachments)
  // 点空白处关闭附件面板。用 pointerdown/move/up 判断是否为「点击」：
  // 位移超过 8px 视为拖动（侧栏右滑、滚动），不关闭；点击面板内部、
  // 或任何已有交互语义的控件（加号/叉号自己会 toggle）也不关闭。
  useEffect(() => {
    if (!showAttachments) {
      return
    }
    let startX = 0
    let startY = 0
    let startTarget: EventTarget | null = null
    let moved = false
    const onDown = (event: Event) => {
      const pointer = event as PointerEvent
      startX = pointer.clientX
      startY = pointer.clientY
      startTarget = pointer.target
      moved = false
    }
    const onMove = (event: Event) => {
      const pointer = event as PointerEvent
      if (Math.abs(pointer.clientX - startX) > 8 || Math.abs(pointer.clientY - startY) > 8) {
        moved = true
      }
    }
    const onUp = () => {
      const target = startTarget instanceof Element ? startTarget : null
      startTarget = null
      if (moved || !target) {
        return
      }
      if (target.closest('[data-attachment-panel]')) {
        return
      }
      const interactive = target.closest(
        'button, a, input, textarea, select, label, [role="button"], [role="switch"], [role="link"], [data-drawer-gesture-ignore]'
      )
      if (interactive) {
        return
      }
      setShowAttachments(false)
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('pointermove', onMove, true)
    document.addEventListener('pointerup', onUp, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('pointermove', onMove, true)
      document.removeEventListener('pointerup', onUp, true)
    }
  }, [showAttachments])
  useEffect(() => {
    if (!showAttachments) {
      return
    }
    const closeOnBack = (event: Event) => {
      if (event.defaultPrevented) {
        return
      }
      event.preventDefault()
      setShowAttachments(false)
    }
    window.addEventListener('android-back', closeOnBack)
    return () => window.removeEventListener('android-back', closeOnBack)
  }, [showAttachments])

  useEffect(() => {
    if (!android) {
      return
    }
    const root = document.documentElement
    const observer = new MutationObserver(() => {
      const textarea = textareaRef.current
      if (!root.hasAttribute('data-keyboard') && document.activeElement === textarea) {
        textarea?.blur()
      }
    })
    observer.observe(root, { attributes: true, attributeFilter: ['data-keyboard'] })
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (!android || !typing) {
      return
    }
    textareaRef.current?.focus({ preventScroll: true })
  }, [typing])

  const send = () => {
    if (
      useChatStore.getState().importingHistory ||
      voice.status !== 'idle' ||
      !prepareDraftMessage(getDraft(sessionId), useUploads.getState().tasks, customEndpoint)
    ) {
      return
    }
    if (!currentTarget.capabilities.vision && attachments.some((item) => item.isImage)) {
      showToast(t('visionUnsupported'))
      return
    }
    // 文本与上传完成态由提交动作读取最新快照，不使用上一次渲染的草稿。
    if (!ensureApiKey(false, currentTarget) || !sendMessage(sessionId)) {
      return
    }
    setShowAttachments(false)
    stopReadAloud()
    if (isMobile) {
      textareaRef.current?.blur()
    } else {
      textareaRef.current?.focus()
    }
  }

  const photoSuggestions = !!android && !text.trim() && attachments.some((item) => item.isImage)

  return (
    <div className={styles.composer} data-photo-suggestions={photoSuggestions ? '' : undefined}>
      <ChatBackendSwitch sessionId={sessionId} />
      <div
        data-drawer-gesture-ignore=""
        className={clsx(
          styles.wrapper,
          sessionId === null ? styles.home : styles.session,
          android && voiceOverlayActive && styles.recordingCard
        )}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            focusComposer()
          }
        }}
      >
        {android ? (
          <AndroidDraftAttachments
            items={attachments}
            suggestions={photoSuggestions}
            loading={imagesUploading}
            localOnly={customEndpoint}
            canSend={canSend}
            onRetry={retryFile}
            onRemove={removeFile}
            onPreview={(id) => {
              textareaRef.current?.blur()
              setPreviewId(id)
            }}
            onSuggestion={(message) => {
              if (!canSend || getDraft(sessionId).text.trim()) {
                return
              }
              setText(message)
              send()
            }}
          />
        ) : (
          <DraftAttachments
            items={attachments}
            localOnly={customEndpoint}
            onRetry={retryFile}
            onRemove={removeFile}
          />
        )}
        <div
          className={styles.textareaWrapper}
          onClick={(event) => {
            if (android && event.target === event.currentTarget) {
              focusComposer()
            }
          }}
        >
          {android && voiceMode ? (
            <button
              type="button"
              className={styles.holdButton}
              disabled={importingHistory || streaming}
              {...hold.direct}
              onPointerDown={(event) => {
                if (voice.status === 'transcribing') {
                  voice.cancel()
                } else {
                  hold.direct.onPointerDown(event)
                }
              }}
            >
              {t(voice.status === 'transcribing' ? 'voiceInputCancel' : 'androidHoldToTalk')}
            </button>
          ) : (
            <textarea
              ref={textareaRef}
              className={clsx(styles.textarea, recording && isMobile && styles.textareaHidden)}
              placeholder={t(
                android
                  ? typing
                    ? 'androidMessageHint'
                    : 'androidHoldHint'
                  : 'chatInputPlaceholderChat'
              )}
              rows={2}
              // 移动端不自动聚焦，避免一打开就弹出键盘
              autoFocus={!isMobile}
              disabled={importingHistory}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onFocus={() => {
                setTyping(true)
                setShowAttachments(false)
              }}
              onBlur={() => setTyping(false)}
              {...(android ? hold.delayed : {})}
              onPointerDown={(event) => {
                if (android && !text && !typing) {
                  hold.delayed.onPointerDown(event)
                }
              }}
              onContextMenu={(event) => {
                if (recording && android) {
                  event.preventDefault()
                }
              }}
              onMouseDown={(event) => {
                // 首次点击时手动聚焦，避免 Safari 把整个页面滚到输入框位置。
                if (
                  isMobile &&
                  event.button === 0 &&
                  document.activeElement !== event.currentTarget
                ) {
                  event.preventDefault()
                  event.currentTarget.focus({ preventScroll: true })
                }
              }}
              enterKeyHint={android || isMobile ? 'enter' : undefined}
              onKeyDown={(event) => {
                if (
                  !android &&
                  !isMobile &&
                  event.key === 'Enter' &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault()
                  send()
                }
              }}
              onPaste={(event) => {
                const files = Array.from(event.clipboardData.files)
                if (files.length > 0) {
                  event.preventDefault()
                  acceptFiles(files)
                }
              }}
            />
          )}
          {recording && isMobile && !android ? <Spectrum getAnalyser={voice.getAnalyser} /> : null}
          {voiceMode ? null : (
            <div className={styles.mirror} aria-hidden>
              {`${text}\n`}
            </div>
          )}
        </div>
        <div className={styles.functionRow}>
          {/* 深度思考 / 智能搜索开关，tooltip 在按钮上方 */}
          <div ref={togglesRef} className={styles.toggles}>
            {/*
             * 两个开关始终显示、各自独立开闭。
             * 此前外层有 `customEndpoint ? null : ...`：配了自定义端点就整组隐藏。
             * 但高级设置已被移除，用户无法清掉历史遗留的端点值，结果开关永久消失
             * 且无从恢复 —— 所以不再以端点作为显示前提。
             */}
            <>
                <Tooltip
                  content={
                    thinkingAvailable
                      ? t('deactivatedThinkTooltip')
                      : t('externalApiThinkingUnsupported')
                  }
                >
                  <button
                    type="button"
                    className={clsx(
                      styles.toggle,
                      effectiveThinking && styles.selected
                    )}
                    aria-label={t('thinkingSwitch')}
                    aria-pressed={effectiveThinking}
                    aria-disabled={!thinkingAvailable}
                    disabled={!thinkingAvailable}
                    onClick={() => setThinking(!thinking)}
                  >
                    <IconThinkOutline14 />
                    <span className={styles.toggleLabel}>{t('thinkingSwitch')}</span>
                  </button>
                </Tooltip>
                {showSearch ? (
                  <Tooltip
                    content={
                      !searchSupported
                        ? t('externalApiSearchUnsupported')
                        : customEndpoint
                          ? apiKey
                            ? t('externalApiSearchProvidedByDeepSeek')
                            : t('externalApiSearchNeedsDsKey')
                          : t('deactivatedSearchTooltip')
                    }
                  >
                    <button
                      type="button"
                      className={clsx(
                        styles.toggle,
                        effectiveSearch && styles.selected
                      )}
                      aria-label={t('search')}
                      aria-pressed={effectiveSearch}
                      aria-disabled={!searchAvailable}
                      data-unavailable={searchAvailable ? undefined : ''}
                      onClick={() => {
                        if (!searchAvailable) {
                          showToast(
                            searchSupported
                              ? t('externalApiSearchNeedsDsKey')
                              : t('externalApiSearchUnsupported')
                          )
                          return
                        }
                        setSearch(!search)
                      }}
                    >
                      <IconGlobeLanguageOutline14 />
                      <span className={styles.toggleLabel}>{t('search')}</span>
                    </button>
                  </Tooltip>
                ) : null}
            </>
          </div>
          <div className={styles.right}>
            {android ? (
              <>
                <IconButton
                  size="xl"
                  tone="primary"
                  className={styles.androidToolButton}
                  icon={<AndroidCircle icon={showAttachments ? 'close' : 'add'} />}
                  aria-label={t(showAttachments ? 'close' : 'uploadFile')}
                  aria-expanded={showAttachments}
                  disabled={importingHistory}
                  onClick={() => {
                    textareaRef.current?.blur()
                    setShowAttachments(!showAttachments)
                  }}
                />
                {typing || (draftReady && (attachments.length === 0 || text.trim())) ? null : (
                  <IconButton
                    size="xl"
                    tone="primary"
                    className={styles.androidToolButton}
                    icon={<AndroidCircle icon={voiceMode ? 'keys' : 'voice'} />}
                    aria-label={t(voiceMode ? 'androidTextMode' : 'androidVoiceMode')}
                    aria-pressed={voiceMode}
                    onClick={() => {
                      if (!voiceMode && !ensureApiKey(true)) {
                        return
                      }
                      voice.cancel()
                      useVoiceMode.setState({ enabled: !voiceMode })
                      if (voiceMode) {
                        focusComposer()
                      }
                    }}
                  />
                )}
              </>
            ) : (
              <>
                <VoiceButton
                  status={voice.status}
                  disabled={!voice.available}
                  seconds={voice.seconds}
                  onClick={() => {
                    if (
                      voice.status !== 'idle' ||
                      (!useChatStore.getState().importingHistory && ensureApiKey(true))
                    ) {
                      void voice.toggle()
                    }
                  }}
                />
                <IconButton
                  size="m"
                  tone="primary"
                  icon={<IconPaperclipOutline16 />}
                  tooltip={t('uploadFile')}
                  disabled={importingHistory}
                  onClick={() => ensureApiKey(false, currentTarget) && fileInputRef.current?.click()}
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  hidden
                  accept={ACCEPT}
                  onChange={(event) => {
                    acceptFiles(Array.from(event.target.files ?? []))
                    event.target.value = ''
                  }}
                />
              </>
            )}
            {streaming && sessionId ? (
              <button
                type="button"
                className={styles.sendButton}
                aria-label={t('chatInputStopButtonTooltip')}
                onClick={() => {
                  stopReadAloud()
                  stopReply(sessionId)
                }}
              >
                <IconStopFill16 />
              </button>
            ) : showSend ? (
              <button
                type="button"
                className={clsx(styles.sendButton, !canSend && styles.disabled)}
                aria-label={t('send')}
                aria-disabled={!canSend}
                onPointerDown={(event) => {
                  if (android && !canSend) {
                    event.preventDefault()
                  }
                }}
                onClick={send}
              >
                <IconSendOutline16 />
              </button>
            ) : null}
          </div>
        </div>
        {dragging ? <DragMask /> : null}
      </div>
      {android ? (
        <>
          <AndroidAttachments
            open={showAttachments}
            selectedPhotos={
              new Map(
                attachments.flatMap((item) =>
                  item.recentPhotoId ? [[item.recentPhotoId, item.id] as const] : []
                )
              )
            }
            onRecentFile={(file, photoId) => acceptFiles([file], photoId)}
            onRemove={removeFile}
            onFiles={(files, source) => {
              setShowAttachments(false)
              acceptFiles(files)
              if (source === 'gallery') {
                focusComposer()
              }
            }}
          />
          <AndroidVoiceOverlay
            active={voiceOverlayActive}
            canceling={hold.canceling}
            level={voice.getLevel}
          />
        </>
      ) : null}
      {android && !importingHistory && preview?.previewUrl ? (
        <AndroidImageViewer
          key={preview.id}
          blob={preview.file}
          name={preview.file.name}
          source={preview.previewUrl}
          onClose={() => setPreviewId(undefined)}
          onConfirm={(file) => {
            const error = replaceDraftImage(sessionId, preview.id, file, uploadKey)
            if (!error) {
              setPreviewId(undefined)
              focusComposer()
            }
            return error
          }}
        />
      ) : null}
    </div>
  )
}
