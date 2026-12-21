import clsx from 'clsx'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { android, saveAndroidHistory, shareExportedHtml } from '../../app/android.js'
import { useTranslate } from '../../i18n/index.js'
import {
  IconPanelLeftOutline16,
  IconSettingsOutline16,
  IconPinOutline16,
  IconSearchOutline16,
  IconCloseOutline16,
  IconTrashOutline16,
  NewChatIcon,
} from '../base/icons.js'
import * as db from '../../services/chat/db.js'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { setPinnedSessions, setSiderCollapsed, useSettings } from '../../services/settings.js'
import { groupSessions } from '../../services/chat/sessionGroups.js'
import { newChat, removeSession, useChatStore } from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { IconButton } from '../base/IconButton.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { closeMobileSider, openDrawerSearch, useMobileSider } from './mobileSiderState.js'
import { AndroidContentSearch } from './AndroidContentSearch.js'
import { SessionActionDialog } from './SessionActionDialog.js'
import { SessionItem } from './SessionItem.js'
import { SiderScrollbar } from './SiderScrollbar.js'
import { useSessionSearch } from './useSessionSearch.js'
import styles from './Sider.module.css'

const ROW_OVERSCAN = 8

/** 展开的侧边栏：名称与收起按钮、开启新对话、按时间分组的会话列表、底部设置；移动端放在抽屉里，收起按钮关闭抽屉 */
export const Sider = memo(function Sider({ mobile = false }: { mobile?: boolean }) {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const activeId = useChatStore((state) => state.activeId)
  const pinnedIds = useSettings((state) => state.pinnedSessions)
  const androidDrawer = Boolean(mobile && android)
  const drawerSearchOpen = useMobileSider((state) => state.searchOpen)
  const showAndroidSearch = Boolean(androidDrawer && drawerSearchOpen)
  const [query, setQuery] = useState('')
  // 桌面（非抽屉）布局原先没有搜索入口：手机上搜索框常驻侧栏顶部，PC 上
  // 只剩标题和收起按钮，用户找不到搜索。改成标题左侧一个放大镜按钮，
  // 点开后在标题行下方展开搜索框（与手机版同一样式）。
  const [searchOpen, setSearchOpen] = useState(false)
  const matches = useSessionSearch(query, sessions)
  const [now, setNow] = useState(Date.now)
  const [selecting, setSelecting] = useState(false)
  const [checked, setChecked] = useState<Set<string>>(() => new Set())
  const [pinning, setPinning] = useState<{ ids: Set<string>; unpin: boolean } | null>(null)
  const unpin = checked.size > 0 && [...checked].every((id) => pinnedIds.includes(id))
  const groups = useMemo(() => {
    if (!androidDrawer || pinnedIds.length === 0) {
      return groupSessions(matches, now, t)
    }
    const pinned = matches.filter((session) => pinnedIds.includes(session.id))
    const rest = groupSessions(
      matches.filter((session) => !pinnedIds.includes(session.id)),
      now,
      t
    )
    return pinned.length
      ? [{ key: 'pinned', label: t('androidPinned'), sessions: pinned }, ...rest]
      : rest
  }, [androidDrawer, matches, now, pinnedIds, t])
  const listRef = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState({ top: 0, height: 720 })
  const rowHeight = androidDrawer ? (selecting ? 48 : 44.8) : mobile ? 44 : 40
  const positionedGroups = useMemo(() => {
    let end = 0
    return groups.map((group, index) => {
      // 与分组的 margin、padding、标题行高和会话行高相同，保留原生粘性标题。
      const top = androidDrawer
        ? end + (index ? 6.4 : 5.6889) + 22.4
        : end + (index ? 16 : 0) + 4 + (mobile ? 29 : 22)
      end = top + group.sessions.length * rowHeight + (group.key === 'pinned' ? 29 : 0)
      return { ...group, top }
    })
  }, [androidDrawer, groups, mobile, rowHeight])
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) {
      return
    }
    const update = () => {
      const top = list.scrollTop
      const height = list.clientHeight
      setViewport((previous) =>
        previous.top === top && previous.height === height ? previous : { top, height }
      )
    }
    const observer = new ResizeObserver(update)
    observer.observe(list)
    list.addEventListener('scroll', update, { passive: true })
    update()
    return () => {
      observer.disconnect()
      list.removeEventListener('scroll', update)
    }
  }, [showAndroidSearch])
  const [deleting, setDeleting] = useState<SessionSummary[]>([])
  const deleteOne = useCallback((session: SessionSummary) => setDeleting([session]), [])
  const sharingRef = useRef(false)
  const shareSession = useCallback(
    async (session: SessionSummary) => {
      if (sharingRef.current) {
        return
      }
      sharingRef.current = true
      try {
        const cached = useChatStore.getState().sessionCache[session.id]
        const stored = cached ?? (await db.loadSession(session.id))
        if (!stored) {
          throw new Error('session not found')
        }
        if (!getVisibleMessages(stored).some((message) => message.role === 'user')) {
          showToast({ key: 'shareEmpty' })
          return
        }
        showToast({ key: 'shareExporting' })
        const { exportSessionShareFile } = await import('../../services/chat/shareHtml.js')
        const exported = await exportSessionShareFile(
          { ...stored, title: session.title || stored.title },
          useSettings.getState().locale
        )
        if (android) {
          if (await saveAndroidHistory(exported.name, exported.blob)) {
            showToast({ key: 'shareSaved', params: { name: exported.name } })
            // 文件已保存到 Download/DeepSeek Re，接着拉起系统分享面板分享同一份 HTML
            shareExportedHtml(exported.name)
          }
          return
        }
        const url = URL.createObjectURL(exported.blob)
        const link = document.createElement('a')
        link.href = url
        link.download = exported.name
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
        showToast({ key: 'shareSaved', params: { name: exported.name } })
      } catch (error) {
        showToast({
          key: 'shareFailed',
          params: { message: error instanceof Error ? error.message : String(error) },
          type: 'error',
        })
      } finally {
        sharingRef.current = false
      }
    },
    []
  )
  const togglePinned = useCallback(
    (session: SessionSummary) => {
      setPinnedSessions(
        pinnedIds.includes(session.id)
          ? pinnedIds.filter((id) => id !== session.id)
          : [...new Set([...pinnedIds, session.id])]
      )
    },
    [pinnedIds]
  )
  const startSelection = useCallback((session: SessionSummary) => {
    setSelecting(true)
    setChecked(new Set([session.id]))
    setPinning(null)
  }, [])
  const [deletePending, setDeletePending] = useState(false)
  const drawerOpen = useMobileSider((state) => state.open)
  const closeSelection = useCallback(() => {
    setSelecting(false)
    setChecked((previous) => (previous.size === 0 ? previous : new Set()))
    setPinning(null)
  }, [])

  useEffect(() => {
    if (!drawerOpen || drawerSearchOpen) {
      closeSelection()
    }
  }, [closeSelection, drawerOpen, drawerSearchOpen])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const midnight = new Date(time).setHours(24, 0, 0, 0)
      timer = setTimeout(refresh, midnight - time)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }
    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  if (showAndroidSearch) {
    return (
      <div className={clsx(styles.sider, styles.mobile)}>
        <AndroidContentSearch />
      </div>
    )
  }

  return (
    <div className={clsx(styles.sider, mobile && styles.mobile)}>
      {selecting ? (
        <div className={styles.selectionHeader}>
          {checked.size
            ? t('androidSelectedChats', { count: checked.size })
            : t('androidSelectChats')}
          <IconButton
            tone="primary"
            icon={<IconCloseOutline16 />}
            aria-label={t('close')}
            onClick={closeSelection}
          />
        </div>
      ) : androidDrawer ? (
        <button
          type="button"
          className={styles.search}
          aria-label={t('androidSearchChats')}
          onClick={openDrawerSearch}
        >
          <IconSearchOutline16 />
          <span className={styles.searchPlaceholder}>{t('androidSearchChats')}</span>
        </button>
      ) : (
        <>
          <div className={styles.top}>
            <div className={styles.appName}>{t('appName')}</div>
            <div className={styles.topActions}>
              <IconButton
                size="m"
                icon={<IconSearchOutline16 />}
                tooltip={t('androidSearchChats')}
                tooltipPlacement="bottom"
                onClick={() => setSearchOpen((open) => !open)}
              />
              <IconButton
                size="m"
                icon={<IconPanelLeftOutline16 />}
                tooltip={t('collapseSiderbarButton')}
                tooltipPlacement="bottom"
                onClick={() => (mobile ? closeMobileSider() : setSiderCollapsed(true))}
              />
            </div>
          </div>
          {searchOpen ? (
            <label className={styles.search}>
              <IconSearchOutline16 />
              <input
                type="search"
                placeholder={t('androidSearchChats')}
                aria-label={t('androidSearchChats')}
                value={query}
                autoFocus
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    setSearchOpen(false)
                  }
                }}
              />
            </label>
          ) : null}
          <button
            type="button"
            className={styles.newChat}
            onClick={() => {
              newChat()
              closeMobileSider()
            }}
          >
            <span className={styles.newChatIcon}>
              <NewChatIcon />
            </span>
            {t('newChat')}
          </button>
        </>
      )}
      <div className={styles.listWrap}>
        {androidDrawer && !selecting ? (
          <IconButton
            className={styles.selectChats}
            icon={
              <svg
                width="18"
                height="18"
                viewBox="0 0 18 18"
                fill="none"
                stroke="currentColor"
                aria-hidden="true"
              >
                <circle cx="4" cy="5" r="1.6" />
                <circle cx="4" cy="13" r="1.6" />
                <path d="M8 5h7M8 13h7" strokeWidth="1.2" />
              </svg>
            }
            aria-label={t('androidMultiSelect')}
            onClick={() => setSelecting(true)}
          />
        ) : null}
        <div ref={listRef} className={styles.list}>
          {positionedGroups.map((group) => {
            const limit = group.sessions.length
            const start = Math.min(
              limit,
              Math.max(0, Math.floor((viewport.top - group.top) / rowHeight) - ROW_OVERSCAN)
            )
            const end = Math.min(
              limit,
              Math.max(
                start,
                Math.ceil((viewport.top + viewport.height - group.top) / rowHeight) + ROW_OVERSCAN
              )
            )
            return (
              <div
                key={group.key}
                className={clsx(styles.section, group.key === 'pinned' && styles.pinnedSection)}
              >
                <div className={styles.sectionHeader}>{group.label}</div>
                {start ? <div aria-hidden="true" style={{ height: start * rowHeight }} /> : null}
                {group.sessions.slice(start, end).map((session) => (
                  <SessionItem
                    key={session.id}
                    session={session}
                    active={session.id === activeId}
                    pinned={pinnedIds.includes(session.id)}
                    onTogglePin={togglePinned}
                    onMultiSelect={startSelection}
                    onShare={shareSession}
                    onDelete={deleteOne}
                    selection={
                      selecting
                        ? {
                            checked: checked.has(session.id),
                            toggle: () => {
                              setChecked((previous) => {
                                const next = new Set(previous)
                                if (next.has(session.id)) {
                                  next.delete(session.id)
                                } else {
                                  next.add(session.id)
                                }
                                return next
                              })
                            },
                          }
                        : undefined
                    }
                  />
                ))}
                {end < limit ? (
                  <div aria-hidden="true" style={{ height: (limit - end) * rowHeight }} />
                ) : null}
              </div>
            )
          })}
        </div>
        <SiderScrollbar
          listRef={listRef}
          contentKey={`${sessions.length}:${selecting ? 1 : 0}:${matches.length}`}
          className={androidDrawer ? styles.scrollbarMobile : undefined}
        />
      </div>
      <div className={styles.bottom}>
        {selecting ? (
          <div className={styles.selectionActions}>
            <button
              type="button"
              disabled={!checked.size}
              onClick={() => setPinning({ ids: checked, unpin })}
            >
              <IconPinOutline16 />
              {t(unpin ? 'androidUnpin' : 'androidPinned')}
            </button>
            <button
              type="button"
              data-danger=""
              disabled={!checked.size}
              onClick={() => setDeleting(sessions.filter((session) => checked.has(session.id)))}
            >
              <IconTrashOutline16 />
              {t('delete')}
            </button>
          </div>
        ) : (
          // 抽屉（手机/平板）与桌面（PC）底部统一为齿轮 + 「设置」：原来的
          // 头像 + 本地用户名这一组没有任何可操作对象，两边都不需要区分。
          <button
            type="button"
            className={styles.settings}
            aria-label={t('settings')}
            onClick={() => {
              openSettings('general')
            }}
          >
            <span className={styles.settingsIcon}>
              <IconSettingsOutline16 />
            </span>
            <span className={styles.settingsLabel}>{t('settings')}</span>
          </button>
        )}
      </div>
      {pinning ? (
        <SessionActionDialog
          title={t(pinning.unpin ? 'androidUnpinConfirm' : 'androidPinConfirm', {
            count: pinning.ids.size,
          })}
          cancelLabel={t(pinning.unpin ? 'androidKeepPinned' : 'cancel')}
          confirmLabel={t(pinning.unpin ? 'androidUnpin' : 'androidPinned')}
          onCancel={() => setPinning(null)}
          onConfirm={() => {
            const ids = sessions.filter((session) => pinning.ids.has(session.id))
            setPinnedSessions(
              pinning.unpin
                ? pinnedIds.filter((id) => !pinning.ids.has(id))
                : [...new Set([...pinnedIds, ...ids.map(({ id }) => id)])]
            )
            showToast({
              key: pinning.unpin ? 'androidUnpinnedChats' : 'androidPinnedChats',
              params: { count: ids.length },
            })
            closeSelection()
          }}
        />
      ) : null}
      {deleting.length ? (
        <SessionActionDialog
          title={
            deleting.length === 1
              ? t('androidDeleteOneTitle')
              : t('androidDeleteManyTitle', { count: deleting.length })
          }
          description={
            deleting.length === 1
              ? t('androidDeleteOneDescription')
              : t('androidDeleteManyDescription')
          }
          cancelLabel={t('cancel')}
          confirmLabel={
            deleting.length === 1 ? t('androidDeleteOneConfirm') : t('androidDeleteManyConfirm')
          }
          danger
          stacked
          closeDisabled={deletePending}
          confirmDisabled={deletePending}
          onCancel={() => setDeleting([])}
          onConfirm={async () => {
            setDeletePending(true)
            try {
              const remaining: SessionSummary[] = []
              const deleted = new Set<string>()
              for (const session of deleting) {
                if (await removeSession(session.id)) {
                  deleted.add(session.id)
                } else {
                  remaining.push(session)
                }
              }
              setDeleting(remaining)
              if (deleted.size) {
                setPinnedSessions(pinnedIds.filter((id) => !deleted.has(id)))
              }
              if (remaining.length) {
                showToast({ key: 'sessionDeleteFailed', type: 'error' })
              } else {
                closeSelection()
              }
            } finally {
              setDeletePending(false)
            }
          }}
        />
      ) : null}
    </div>
  )
})

/** 移动端抽屉：浮在页面上方，点空白区域关闭。 */
export const MobileSider = memo(function MobileSider() {
  const t = useTranslate()
  const open = useMobileSider((state) => state.open)
  const drawerSearchOpen = useMobileSider((state) => state.searchOpen)
  const drawer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (drawer.current) {
      drawer.current.inert = !open
    }
  }, [open])
  if (!android && !open) {
    return null
  }
  return (
    <>
      {open && !drawerSearchOpen ? (
        <div
          className={styles.drawerMask}
          role="button"
          aria-label={t('closeSiderbarButton')}
          onClick={closeMobileSider}
        />
      ) : null}
      <div className={styles.drawer} ref={drawer} data-android-drawer={android ? '' : undefined}>
        <Sider mobile />
      </div>
    </>
  )
})
