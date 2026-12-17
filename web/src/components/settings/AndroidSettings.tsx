import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { android, saveAndroidHistory } from '../../app/android.js'
import { openAndroidPage } from '../../app/openAndroidPage.js'
import {
  subscribeToAndroidBackPreview,
  useAndroidBackInterception,
} from '../../app/useAndroidBackInterception.js'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import type { TtsVoice } from '../../services/api/speech.js'
import {
  BackupError,
  clearHistory,
  exportHistory,
  formatImportResult,
  importHistory,
  type ImportMode,
} from '../../services/chat/backup.js'
import { useChatStore } from '../../services/chat/store.js'
import {
  resolveCurrentNewChatTarget,
  setApiKey,
  setAsrMode,
  setFoldThinking,
  setFontSize,
  setLocale,
  setThemePreference,
  setTtsVoice,
  useSettings,
  type AsrMode,
  type LocalePreference,
  type ThemePreference,
} from '../../services/settings.js'
import {
  IconChevronRightOutline14,
  IconCloseOutline16,
  IconDataOutline16,
  IconDownloadOutline16,
  IconGlobeLanguageOutline14,
  IconLightOutline16,
  IconLinkOutline16,
  IconRefreshOutline16,
  IconSearchOutline16,
} from '../base/icons.js'
import { useDiag } from '../../services/diagStore.js'
import { showToast } from '../base/toastState.js'
import { closeMobileSider } from '../sider/mobileSiderState.js'
import { BalanceCard } from './BalanceCard.js'
import { UsagePanel } from './UsagePanel.js'
import { createSettingsPageMotion } from './androidSettingsMotion.js'
import { ProfileIcon } from './ProfileAvatar.js'
import { ExternalApiSettings } from './ExternalApiSettings.js'
import { DiagPanel } from './DiagPanel.js'
import { closeSettings, useSettingsDialog } from './settingsDialogState.js'
import { useImportJob } from './importJobState.js'
import styles from './AndroidSettings.module.css'

// 版本信息优先取原生包版本（鸿蒙版由 AppScope/app.json5 决定）；上游 Android
// 构建没有 appVersion，回退到 index.html 的 meta（其 package.json 版本）。
// 惰性读取：模块求值时桥可能尚未注入，等到渲染设置页时一定就绪。
const readAppVersion = () =>
  android?.appVersion?.() ||
  document.querySelector<HTMLMetaElement>('meta[name="application-version"]')?.content
const policiesUrl = 'https://cdn.deepseek.com/policies'
const chinesePoliciesUrl = `${policiesUrl}/zh-CN`
const faqUrl = 'https://static.deepseek.com/faq/index.html'
const releasesUrl = 'https://github.com/LiJiaHua1024/deepseek-app-replica/releases/latest'

const updateMessages = {
  current: 'updateCurrent',
  checkFailed: 'updateCheckFailed',
  downloadFailed: 'updateDownloadFailed',
  invalidApk: 'updateInvalidApk',
  apkMissing: 'updateApkMissing',
  permissionDenied: 'updatePermissionDenied',
  installerUnavailable: 'updateInstallerUnavailable',
} satisfies Record<string, TranslationKey>

type UpdateStatus = {
  phase: 'idle' | 'checking' | 'available' | 'downloading' | 'ready'
  version?: string
  progress?: number
  message?: keyof typeof updateMessages
}

type Page =
  | 'root'
  | 'account'
  | 'data'
  | 'export'
  | 'font'
  | 'personalization'
  | 'language'
  | 'appearance'
  | 'voice'
  | 'asr'
  | 'usage'
  | 'agreements'
  | 'externalApi'
  | 'diag'
type Popup = 'locale' | 'theme' | 'voice' | 'asr' | 'logout' | 'delete' | 'import'

const parentPage: Record<Page, Page | null> = {
  root: null,
  account: 'root',
  data: 'root',
  export: 'data',
  font: 'root',
  personalization: 'root',
  language: 'root',
  appearance: 'root',
  voice: 'root',
  asr: 'root',
  usage: 'account',
  agreements: 'root',
  externalApi: 'account',
  diag: 'root',
}

const PersonalizationIcon = () => (
  <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor">
    <path
      fillRule="evenodd"
      d="M6.374 5.017 4.897 4.499c-.247-.086-.484.151-.398.398l.518 1.477c.349.992.174 2.093-.463 2.929l-.95 1.244c-.158.208-.006.508.256.502l1.564-.037c1.052-.024 2.045.481 2.643 1.346l.89 1.287c.149.216.481.163.556-.088l.448-1.499a3.32 3.32 0 0 1 2.097-2.097l1.499-.448c.251-.075.304-.407.088-.556l-1.287-.89a3.32 3.32 0 0 1-1.346-2.643l.037-1.564c.006-.262-.294-.414-.502-.256l-1.244.95a3.32 3.32 0 0 1-2.929.463Zm-1.573-2.207c-1.236-.433-2.424.755-1.991 1.991l.734 2.09a1.32 1.32 0 0 1-.232 1.465l-1.344 1.761c-.794 1.041-.031 2.539 1.279 2.508l2.214-.052c.526-.012 1.022.241 1.321.674l1.26 1.821c.745 1.078 2.405.815 2.781-.44l.635-2.122c.15-.504.544-.898 1.048-1.048l2.122-.635c1.255-.376 1.518-2.036.44-2.781l-1.821-1.26a1.32 1.32 0 0 1-.674-1.321l.052-2.214c.031-1.31-1.467-2.073-2.509-1.279l-1.76 1.344a1.32 1.32 0 0 1-1.465.232l-2.09-.734Z"
    />
    <path d="M12.387 13.729a.9.9 0 1 1 1.344-1.344l3.384 2.722a1.5 1.5 0 1 1-1.885 2.007l-2.72-3.385Z" />
  </svg>
)

const PolicyIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M4.4 2.75h6.8c.8 0 1.4.6 1.4 1.4v5.9" />
    <path d="M4.4 2.75c-.8 0-1.4.6-1.4 1.4v9.1c0 .8.6 1.4 1.4 1.4h2.9" />
    <path d="M6 5.8h5M6 8.5h3.3" />
    <path d="m10.1 13.3 3.65-3.65 1.55 1.55-3.65 3.65-2.05.5.5-2.05Z" />
  </svg>
)

const LogoutIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M8.2 3H5.6A1.6 1.6 0 0 0 4 4.6v8.8A1.6 1.6 0 0 0 5.6 15h2.6" />
    <path d="M10.7 5.7 14 9l-3.3 3.3M7.5 9H14" />
  </svg>
)

const VoiceIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M3.2 7.2h2.1l3.1-2.5v8.6L5.3 10.8H3.2V7.2Z" />
    <path d="M11 6.1c1.55 1.6 1.55 4.2 0 5.8" />
    <path d="M12.6 4.5c2 2.5 2 6.5 0 9" />
  </svg>
)

const MicIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="6.6" y="2.4" width="4.8" height="8" rx="2.4" />
    <path d="M4 8.4a5 5 0 0 0 10 0" />
    <path d="M9 13.4v2.2M6.6 15.6h4.8" />
  </svg>
)

const Info = ({ glyph = 'i' }: { glyph?: string }) => <span className={styles.info}>{glyph}</span>

const Group = ({
  label,
  children,
  spaced,
}: {
  label?: string
  children: ReactNode
  spaced?: boolean
}) => (
  <section className={styles.group} data-spaced={spaced ? '' : undefined}>
    {label ? <h2>{label}</h2> : null}
    <div className={styles.card}>{children}</div>
  </section>
)

const Row = ({
  label,
  description,
  icon,
  value,
  onClick,
  href,
  control,
  danger = false,
  disabled = false,
  arrow = Boolean(onClick || href),
}: {
  label: string
  description?: string
  icon?: ReactNode
  value?: string
  onClick?: () => void
  href?: string
  control?: ReactNode
  danger?: boolean
  disabled?: boolean
  arrow?: boolean
}) => {
  const contents = (
    <>
      {icon ? <span className={styles.icon}>{icon}</span> : null}
      {description ? (
        <span className={styles.rowText}>
          <span className={styles.rowLabel}>{label}</span>
          <span className={styles.rowDescription}>{description}</span>
        </span>
      ) : (
        <span className={styles.rowLabel}>{label}</span>
      )}
      {value ? <span className={styles.value}>{value}</span> : null}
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
          if (openAndroidPage(href)) {
            event.preventDefault()
          }
        }}
      >
        {contents}
      </a>
    )
  }
  if (onClick) {
    return (
      <button
        type="button"
        className={styles.row}
        data-description={description ? '' : undefined}
        data-danger={danger}
        disabled={disabled}
        onClick={onClick}
      >
        {contents}
      </button>
    )
  }
  return <div className={styles.row}>{contents}</div>
}

const Switch = ({
  label,
  checked,
  toggle,
}: {
  label: string
  checked: boolean
  toggle?: () => void
}) => (
  <button
    type="button"
    className={styles.switch}
    role="switch"
    aria-label={label}
    aria-checked={checked}
    disabled={!toggle}
    onClick={toggle}
  >
    <span />
  </button>
)

const SelectionMark = ({ selected }: { selected: boolean }) => (
  <span className={styles.selectionMark} data-checked={selected ? '' : undefined} aria-hidden="true">
    ✓
  </span>
)

const Choice = <T extends string>({
  title,
  icon,
  value,
  fields,
  confirmLabel,
  confirm,
  dismiss,
}: {
  title: string
  icon?: ReactNode
  value: T
  fields: ReadonlyArray<{ id: T; label: string }>
  confirmLabel?: string
  confirm: (value: T) => void
  dismiss: () => void
}) => {
  const t = useTranslate()
  const [next, setNext] = useState(value)
  return (
    <div
      className={styles.overlay}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          dismiss()
        }
      }}
    >
      <section className={styles.choice} role="dialog" aria-modal="true" aria-label={title}>
        <header>
          {icon}
          {title}
        </header>
        <div className={styles.options} role="radiogroup" aria-label={title}>
          {fields.map((field) => (
            <button
              key={field.id}
              type="button"
              role="radio"
              aria-checked={next === field.id}
              onClick={() => setNext(field.id)}
            >
              {field.label}
            </button>
          ))}
        </div>
        <button type="button" className={styles.confirm} onClick={() => confirm(next)}>
          {confirmLabel ?? t('confirm')}
        </button>
      </section>
    </div>
  )
}

export const AndroidSettings = ({ chatFrame }: { chatFrame: RefObject<HTMLDivElement> }) => {
  const open = useSettingsDialog((state) => state.open)
  const section = useSettingsDialog((state) => state.section)
  const start: Page =
    section === 'general'
      ? 'root'
      : section === 'externalApi'
        ? 'externalApi'
        : section === 'data'
          ? 'data'
          : 'account'
  return open ? <Settings start={start} chatFrame={chatFrame} key={section} /> : null
}

const Settings = ({ start, chatFrame }: { start: Page; chatFrame: RefObject<HTMLDivElement> }) => {
  const t = useTranslate()
  const {
    locale,
    localePreference,
    themePreference,
    fontSize,
    foldThinking,
    ttsVoice,
    asrMode,
    chatCatalog,
    apiKey,
  } = useSettings()
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)
  const diagEntries = useDiag().entries
  const diagCountLabel = diagEntries.length > 0 ? `${diagEntries.length} 条` : ''
  const currentNewChatTarget = resolveCurrentNewChatTarget()
  const [page, setPage] = useState<Page>(start)
  const [popup, setPopup] = useState<Popup | null>(null)
  const [tone, setTone] = useState(ttsVoice)
  const [busy, setBusy] = useState(false)
  const importJob = useImportJob()
  const [update, setUpdate] = useState<UpdateStatus>({ phase: 'idle' })
  const [updateFallback, setUpdateFallback] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [importMode, setImportMode] = useState<ImportMode>('merge')
  const [exportSavedName, setExportSavedName] = useState<string | null>(null)
  const [exportProgress, setExportProgress] = useState<{ written: number; total: number } | null>(null)
  const importInput = useRef<HTMLInputElement>(null)
  const pagesRef = useRef<HTMLDivElement>(null)
  const motionRef = useRef<ReturnType<typeof createSettingsPageMotion>>()
  const enterNext = useRef(true)
  const exiting = useRef(false)
  const sessions = useChatStore((state) => state.sessions.length)
  const updateBusy = update.phase === 'checking' || update.phase === 'downloading'

  useEffect(() => {
    if (!android?.updateStatus) {
      return
    }
    const onUpdate = (event: Event) => {
      const status = (event as CustomEvent<UpdateStatus>).detail
      setUpdate(status)
      if (status.message) {
        showToast({
          key: updateMessages[status.message],
          type: status.message === 'current' ? undefined : 'error',
        })
      }
      setUpdateFallback(
        status.message === 'checkFailed' ||
          status.message === 'downloadFailed' ||
          status.message === 'installerUnavailable'
      )
    }
    window.addEventListener('android-update', onUpdate)
    setUpdate(JSON.parse(android.updateStatus()) as UpdateStatus)
    return () => window.removeEventListener('android-update', onUpdate)
  }, [])

  const labels: Record<Page, string> = {
    root: t('settings'),
    account: tr('账户与资源', 'Account & resources'),
    data: tr('数据管理', 'Data management'),
    export: t('exportAllLabel'),
    font: tr('字体大小', 'Text size'),
    personalization: tr('对话显示', 'Chat display'),
    language: tr('语言', 'Language'),
    appearance: tr('外观', 'Appearance'),
    voice: tr('朗读音色', 'Read-aloud voice'),
    asr: tr('语音识别', 'Speech recognition'),
    usage: t('settingsUsageTitle'),
    agreements: tr('协议与权限', 'Agreements & permissions'),
    externalApi: tr('API 与模型', 'API & models'),
    diag: tr('开发者诊断', 'Developer diagnostics'),
  }
  const language = tr('语言', 'Language')
  const appearance = tr('外观', 'Appearance')
  const voice = tr('朗读音色', 'Read-aloud voice')
  const voiceRecognition = tr('语音识别', 'Speech recognition')
  const autoFold = tr('思考内容自动折叠', 'Collapse thinking automatically')
  const follow = tr('跟随系统', 'Follow system')
  const clearApiKey = tr('清除 API Key', 'Clear API key')
  const clear = tr('删除所有历史对话', 'Delete all conversations')
  const themes: { id: ThemePreference; label: string }[] = [
    { id: 'system', label: tr('系统', 'System') },
    { id: 'light', label: tr('浅色', 'Light') },
    { id: 'dark', label: tr('深色', 'Dark') },
  ]
  const languages: { id: LocalePreference; label: string }[] = [
    { id: 'system', label: tr('系统', 'System') },
    { id: 'zh-CN', label: '中文 (简体中文)' },
    { id: 'en-US', label: 'English' },
  ]
  const tones: { id: TtsVoice; label: string; description: string }[] = [
    {
      id: 'stella',
      label: t('settingsTtsVoiceStella'),
      description: t('settingsTtsVoiceStellaDescription'),
    },
    {
      id: 'tide',
      label: t('settingsTtsVoiceTide'),
      description: t('settingsTtsVoiceTideDescription'),
    },
    {
      id: 'local',
      label: t('settingsTtsVoiceLocal'),
      description: t('settingsTtsVoiceLocalDescription'),
    },
  ]
  const asrModes: { id: AsrMode; label: string; description: string }[] = [
    {
      id: 'api',
      label: t('settingsAsrApi'),
      description: t('settingsAsrApiDescription'),
    },
    {
      id: 'local',
      label: t('settingsAsrLocal'),
      description: t('settingsAsrLocalDescription'),
    },
  ]
  const currentTone = tones.find((item) => item.id === ttsVoice) ?? tones[0]
  const currentAsr = asrModes.find((item) => item.id === asrMode) ?? asrModes[0]
  const systemFontStep = Math.min(
    6,
    Math.max(0, Math.round(((android?.systemFontScale() ?? 1) - 1) / 0.1 + 2))
  )
  const languageLabel = languages.find((item) => item.id === localePreference)?.label
  const themeLabel = themes.find((item) => item.id === themePreference)?.label
  const localizedPoliciesUrl = `${policiesUrl}/${locale}`

  const openPage = (next: Page) => {
    if (exiting.current) {
      return
    }
    closeMobileSider()
    enterNext.current = true
    setPage(next)
  }

  const back = () => {
    if (busy || exiting.current) {
      return
    }
    if (popup) {
      setPopup(null)
      setFile(null)
      return
    }
    const finish = () => {
      const previous = parentPage[page]
      if (previous) {
        enterNext.current = false
        setPage(previous)
      } else {
        closeSettings()
      }
    }
    const motion = motionRef.current
    if (!motion) {
      finish()
      return
    }
    closeMobileSider()
    exiting.current = true
    void motion.play('back').then((finished) => {
      if (motionRef.current !== motion) {
        return
      }
      if (finished) {
        finish()
      } else {
        exiting.current = false
      }
    })
  }

  useAndroidBackInterception()
  useLayoutEffect(() => {
    const pages = pagesRef.current
    const getPage = (screen: Page) =>
      pages?.querySelector<HTMLElement>(`[data-settings-page="${screen}"]`)
    const settings = getPage(page)
    const content = settings?.querySelector<HTMLElement>(`.${styles.pageContent}`)
    if (!settings || !content) {
      return
    }
    const parent = parentPage[page]
    const previous = parent
      ? (getPage(parent)?.querySelector<HTMLElement>(`.${styles.pageContent}`) ?? null)
      : chatFrame.current
    exiting.current = false
    const motion = createSettingsPageMotion(settings, content, previous)
    motionRef.current = motion
    if (enterNext.current) {
      void motion.play('enter').then((finished) => {
        if (finished && motionRef.current === motion && !exiting.current) {
          motion.cancel()
          closeMobileSider()
        }
      })
    }
    return () => {
      motionRef.current = undefined
      motion.cancel()
    }
  }, [chatFrame, page])

  const canPreview = page !== 'font' && popup === null && !busy
  useLayoutEffect(() => {
    const motion = motionRef.current
    if (!canPreview || !motion) {
      return
    }
    let previewing = false
    const unsubscribe = subscribeToAndroidBackPreview((preview) => {
      if (!exiting.current) {
        if (preview && !previewing) {
          closeMobileSider()
        }
        previewing = Boolean(preview)
        motion.seek(preview?.progress ?? 0)
      }
    })
    return () => {
      unsubscribe?.()
      if (previewing && !exiting.current && motionRef.current === motion) {
        motion.seek(0)
      }
    }
  }, [canPreview, page])

  useEffect(() => {
    const onBack = (event: Event) => {
      // 导出/删除等忙碌时不要吞掉返回键：让系统正常退出，比「按了没反应」清晰
      if (busy) {
        return
      }
      event.preventDefault()
      back()
    }
    window.addEventListener('android-back', onBack)
    return () => window.removeEventListener('android-back', onBack)
  })

  const runExportAction = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
    } catch (error) {
      showToast({
        key: 'historyExportFailed',
        params: { message: error instanceof Error ? error.message : String(error) },
        type: 'error',
      })
    } finally {
      setBusy(false)
    }
  }

  const confirmAction = async () => {
    if (busy || importJob.running) {
      return
    }
    if (popup === 'logout') {
      if (setApiKey(null)) {
        closeSettings()
      } else {
        showToast({ key: 'apiKeyStorageFailed' })
      }
      return
    }
    if (popup === 'import' && file) {
      const selected = file
      const mode = importMode
      setPopup(null)
      setFile(null)
      importJob.start()
      void importHistory(
        selected,
        (status, progress) => importJob.update(status, progress),
        mode
      )
        .then((result) => importJob.finish(formatImportResult(result)))
        .catch((error: unknown) =>
          importJob.finish({
            key: error instanceof BackupError ? error.key : 'historyImportFailed',
            type: 'error',
          })
        )
      return
    }
    setBusy(true)
    try {
      if (popup === 'delete') {
        await clearHistory()
        showToast({ key: 'historyDeleted' })
        setPopup(null)
      }
    } catch {
      showToast({ key: 'historyDeleteFailed', type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const renderPage = (screen: Page) => (
    <>
      <header className={styles.header}>
        <button
          type="button"
          className={styles.back}
          aria-label={tr('返回', 'Back')}
          onClick={back}
        >
          <IconChevronRightOutline14 />
        </button>
        <h1>{labels[screen]}</h1>
      </header>
      <div className={styles.scroll}>
        {screen === 'root' ? (
          <>
            <Group label={tr('账户', 'Account')}>
              <Row
                label={labels.account}
                icon={<ProfileIcon />}
                onClick={() => openPage('account')}
              />
              <Row
                label={labels.data}
                icon={<IconDataOutline16 />}
                onClick={() => openPage('data')}
              />
              <Row
                label={labels.diag}
                value={diagCountLabel}
                icon={<IconSearchOutline16 />}
                onClick={() => openPage('diag')}
              />
            </Group>
            <Group label={tr('应用', 'App')}>
              <Row
                label={language}
                value={languageLabel}
                icon={<IconGlobeLanguageOutline14 />}
                onClick={() => openPage('language')}
              />
              <Row
                label={appearance}
                value={themeLabel}
                icon={<IconLightOutline16 />}
                onClick={() => openPage('appearance')}
              />
              <Row
                label={labels.font}
                icon={<span className={styles.fontIcon}>ᴀA</span>}
                onClick={() => openPage('font')}
              />
              <Row
                label={labels.personalization}
                icon={<PersonalizationIcon />}
                onClick={() => openPage('personalization')}
              />
            </Group>
            <Group label={tr('语音', 'Voice')}>
              <Row
                label={voice}
                value={currentTone.label}
                icon={<VoiceIcon />}
                onClick={() => openPage('voice')}
              />
              <Row
                label={voiceRecognition}
                value={currentAsr.label}
                icon={<MicIcon />}
                onClick={() => openPage('asr')}
              />
            </Group>
            <Group label={tr('关于', 'About')}>
              <Row label={tr('版本信息', 'Version')} value={readAppVersion()} icon={<Info />} />
              {android?.checkForUpdate ? (
                <Row
                  label={t('checkForUpdate')}
                  value={update.phase === 'checking' ? t('checkingForUpdate') : undefined}
                  icon={<IconRefreshOutline16 />}
                  onClick={() => android?.checkForUpdate()}
                  disabled={updateBusy}
                  arrow={false}
                />
              ) : null}
              {update.version && android ? (
                <Row
                  label={t(
                    update.phase === 'downloading'
                      ? 'updateDownloading'
                      : update.phase === 'ready'
                        ? 'updateInstall'
                        : 'updateDownload'
                  )}
                  value={
                    update.phase === 'downloading'
                      ? `${update.progress ?? 0}%`
                      : `v${update.version}`
                  }
                  icon={<IconDownloadOutline16 />}
                  onClick={() => android?.installUpdate()}
                  disabled={updateBusy}
                  arrow={false}
                />
              ) : null}
              {updateFallback || update.phase === 'ready' ? (
                <Row
                  label={t('updateOpenReleases')}
                  icon={<IconLinkOutline16 />}
                  href={releasesUrl}
                />
              ) : null}
              <Row
                label={labels.agreements}
                icon={<PolicyIcon />}
                onClick={() => openPage('agreements')}
              />
            </Group>
            <Group spaced>
              <Row
                label={tr('帮助与反馈', 'Help & Feedback')}
                icon={<Info glyph="?" />}
                onClick={() => openAndroidPage(faqUrl, { showBrowserAction: false })}
              />
            </Group>
          </>
        ) : null}
        {screen === 'diag' ? (
          <>
            <Group>
              <DiagPanel />
            </Group>
          </>
        ) : null}
        {screen === 'account' ? (
          <>
            <Group label={tr('账户', 'Account')}>
              <BalanceCard />
              <Row
                label={tr('API 与模型', 'API & models')}
                value={
                  apiKey || chatCatalog.providers.length > 0
                    ? `${currentNewChatTarget.providerName} ${currentNewChatTarget.modelName}`
                    : tr('未配置', 'Not configured')
                }
                onClick={() => openPage('externalApi')}
              />
              {apiKey ? (
                <Row
                  label={clearApiKey}
                  icon={<LogoutIcon />}
                  danger
                  arrow={false}
                  onClick={() => setPopup('logout')}
                />
              ) : null}
              <Row
                label={labels.usage}
                onClick={() => openPage('usage')}
              />
              <Row
                label={tr('DeepSeek 开放平台', 'DeepSeek open platform')}
                href="https://platform.deepseek.com/api_keys"
              />
              <Row
                label={tr('DeepSeek API 文档', 'DeepSeek API docs')}
                href="https://api-docs.deepseek.com/zh-cn/"
              />
              <Row
                label={tr('账户数据', 'Account data')}
                value={tr('仅保存在本机', 'This device only')}
                arrow={false}
              />
            </Group>
          </>
        ) : null}
        {screen === 'data' ? (
          <>
            <Group label={tr('历史记录', 'History')}>
              <Row
                label={labels.export}
                disabled={busy || importJob.running}
                onClick={() => {
                  setExportSavedName(null)
                  openPage('export')
                }}
              />
              <Row
                label={t('historyImport')}
                arrow={false}
                disabled={busy || importJob.running}
                onClick={() => importInput.current?.click()}
              />
              <input
                ref={importInput}
                hidden
                type="file"
                accept=".zip,application/zip"
                onChange={(event) => {
                  const selected = event.target.files?.[0]
                  event.target.value = ''
                  if (selected) {
                    setImportMode('merge')
                    setFile(selected)
                    setPopup('import')
                  }
                }}
              />
              {importJob.status ? (
                <div
                  className={styles.importStatus}
                  data-running={importJob.running ? '' : undefined}
                  data-error={importJob.status.type === 'error' ? '' : undefined}
                  role={importJob.status.type === 'error' ? 'alert' : 'status'}
                >
                  <span>{t(importJob.status.key, importJob.status.params)}</span>
                  {importJob.running ? (
                    <span className={styles.importTrack} aria-hidden="true">
                      <span
                        style={{
                          width:
                            importJob.progress && importJob.progress.total > 0
                              ? `${Math.min(100, Math.floor((importJob.progress.bytes / importJob.progress.total) * 100))}%`
                              : '0%',
                        }}
                      />
                    </span>
                  ) : null}
                </div>
              ) : null}
            </Group>
            <Group label={tr('危险操作', 'Danger zone')}>
              <Row
                label={clear}
                danger
                arrow={false}
                disabled={busy || importJob.running}
                onClick={() => setPopup('delete')}
              />
            </Group>
            <p className={styles.caption}>
              {tr(
                '历史对话保存在此设备。API 数据处理适用 ',
                'Chat history is stored on this device. API usage is subject to the '
              )}
              <a href={`${chinesePoliciesUrl}/deepseek-open-platform-privacy-policy.html`}>
                {tr('DeepSeek 开放平台隐私政策', 'DeepSeek Open Platform Privacy Policy')}
              </a>
              {tr('。', '.')}
            </p>
          </>
        ) : null}
        {screen === 'export' ? (
          <>
            <Group label={labels.export}>
              <Row
                label={tr('保存到设备', 'Save to device')}
                arrow={false}
                disabled={busy || !sessions}
                onClick={() =>
                  void runExportAction(async () => {
                    setExportSavedName(null)
                    setExportProgress(null)
                    const exported = await exportHistory()
                    if (android) {
                      try {
                        if (
                          await saveAndroidHistory(exported.name, exported.blob, (written, total) => {
                            setExportProgress((prev) => {
                              const pct = total > 0 ? Math.floor((written / total) * 100) : 0
                              const prevPct =
                                prev && prev.total > 0 ? Math.floor((prev.written / prev.total) * 100) : -1
                              return pct !== prevPct || !prev || written - prev.written >= 262144
                                ? { written, total }
                                : prev
                            })
                          })
                        ) {
                          setExportSavedName(exported.name)
                        }
                      } finally {
                        setExportProgress(null)
                      }
                      return
                    }
                    const url = URL.createObjectURL(exported.blob)
                    const link = document.createElement('a')
                    link.href = url
                    link.download = exported.name
                    link.click()
                    setTimeout(() => URL.revokeObjectURL(url), 10_000)
                    setExportSavedName(exported.name)
                  })
                }
              />
            </Group>
            <p className={styles.caption} role="status">
              {busy
                ? exportProgress !== null && exportProgress.total > 0
                  ? t('historyExportProgress', {
                      percent: Math.floor(
                        (exportProgress.written / exportProgress.total) * 100
                      ),
                      written: (exportProgress.written / 1048576).toFixed(1),
                      total: (exportProgress.total / 1048576).toFixed(1),
                    })
                  : t('historyExporting')
                : exportSavedName
                  ? t('historyExportSaved', { name: exportSavedName })
                  : t(sessions ? 'historyExportDescription' : 'androidNoChats')}
            </p>
          </>
        ) : null}
        {screen === 'font' ? (
          <>
            <Group label={labels.font}>
              <Row
                label={follow}
                control={
                  <Switch
                    label={follow}
                    checked={fontSize === null}
                    toggle={() => setFontSize(fontSize === null ? systemFontStep : null)}
                  />
                }
              />
              <div className={styles.fontPanel}>
                <div
                  className={styles.fontPreview}
                  style={{
                    fontSize: `${16 * (fontSize === null ? (android?.systemFontScale() ?? 1) : 1 + (fontSize - 2) * 0.1)}px`,
                  }}
                >
                  {tr('预览文字大小', 'Preview text size')}
                </div>
                <div className={styles.fontLabels}>
                  <small>A</small>
                  <span>{tr('标准', 'Standard')}</span>
                  <strong>A</strong>
                </div>
                <div className={styles.rangeWrap}>
                  <div className={styles.rangeTicks} aria-hidden="true">
                    {Array.from({ length: 7 }, (_, step) => (
                      <span key={step} />
                    ))}
                  </div>
                  <input
                    type="range"
                    aria-label={labels.font}
                    min="0"
                    max="6"
                    step="1"
                    value={fontSize ?? systemFontStep}
                    onChange={(event) => setFontSize(event.target.valueAsNumber)}
                  />
                </div>
              </div>
            </Group>
            <p className={styles.caption}>
              {tr(
                '调整字体大小会影响聊天文字和设置页面的显示大小。',
                'Text size affects chat text and the settings interface.'
              )}
            </p>
          </>
        ) : null}
        {screen === 'personalization' ? (
          <>
            <Group label={labels.personalization}>
              <Row
                label={autoFold}
                control={
                  <Switch
                    label={autoFold}
                    checked={foldThinking}
                    toggle={() => setFoldThinking(!foldThinking)}
                  />
                }
              />
            </Group>
            <p className={styles.caption}>
              {tr(
                '开启后，思考结束后将自动折叠思考内容',
                'Collapse thinking once an answer is ready.'
              )}
            </p>
          </>
        ) : null}
        {screen === 'language' ? (
          <>
            <Group label={language}>
              {languages.map((item) => (
                <Row
                  key={item.id}
                  label={item.label}
                  description={
                    item.id === 'system' ? tr('跟随系统语言', 'Use system language') : undefined
                  }
                  arrow={false}
                  control={<SelectionMark selected={localePreference === item.id} />}
                  onClick={() => setLocale(item.id)}
                />
              ))}
            </Group>
            <p className={styles.caption}>
              {tr('界面语言会立即应用。', 'The interface language is applied immediately.')}
            </p>
          </>
        ) : null}
        {screen === 'appearance' ? (
          <>
            <Group label={appearance}>
              {themes.map((item) => (
                <Row
                  key={item.id}
                  label={item.label}
                  description={
                    item.id === 'system' ? tr('跟随系统外观', 'Use system appearance') : undefined
                  }
                  arrow={false}
                  control={<SelectionMark selected={themePreference === item.id} />}
                  onClick={() => setThemePreference(item.id)}
                />
              ))}
            </Group>
            <p className={styles.caption}>
              {tr('外观会立即应用到整个应用。', 'Appearance is applied throughout the app immediately.')}
            </p>
          </>
        ) : null}
        {screen === 'voice' ? (
          <>
            <Group label={voice}>
              {tones.map((item) => (
                <Row
                  key={item.id}
                  label={item.label}
                  description={item.description}
                  arrow={false}
                  control={<SelectionMark selected={ttsVoice === item.id} />}
                  onClick={() => setTtsVoice(item.id)}
                />
              ))}
            </Group>
            <p className={styles.caption}>
              {tr(
                '朗读音色用于朗读助手回复。',
                'The read-aloud voice is used when reading assistant replies.'
              )}
            </p>
          </>
        ) : null}
        {screen === 'asr' ? (
          <>
            <Group label={voiceRecognition}>
              {asrModes.map((item) => (
                <Row
                  key={item.id}
                  label={item.label}
                  description={item.description}
                  arrow={false}
                  control={<SelectionMark selected={asrMode === item.id} />}
                  onClick={() => setAsrMode(item.id)}
                />
              ))}
            </Group>
            <p className={styles.caption}>
              {tr(
                '语音识别方式决定语音转文字的运行位置。',
                'Speech recognition mode controls where speech is transcribed.'
              )}
            </p>
          </>
        ) : null}

        {screen === 'usage' ? (
          <Group label={labels.usage}>
            <UsagePanel />
          </Group>
        ) : null}
        {screen === 'externalApi' ? (
          <Group label={tr('服务商与模型', 'Providers and models')}>
            <ExternalApiSettings />
          </Group>
        ) : null}
        {screen === 'agreements' ? (
          <Group label={tr('协议与权限', 'Agreements & permissions')}>
            <Row
              label={tr('用户协议', 'Terms of Use')}
              onClick={() => openAndroidPage(`${localizedPoliciesUrl}/deepseek-terms-of-use.html`)}
            />
            <Row
              label={tr('隐私政策', 'Privacy Policy')}
              onClick={() =>
                openAndroidPage(`${localizedPoliciesUrl}/deepseek-privacy-policy.html`)
              }
            />
            <Row
              label={tr('第三方信息共享清单', 'SDK Sharing List')}
              onClick={() =>
                openAndroidPage(`${chinesePoliciesUrl}/third-party-info-sharing-list.html`)
              }
            />
            <Row
              label={tr('个人信息收集清单', 'Collected Personal Information')}
              onClick={() =>
                openAndroidPage(`${chinesePoliciesUrl}/collected-personal-information.html`)
              }
            />
            <Row label={tr('应用权限', 'App Permissions')} onClick={() => android?.openAppPermissions()} />
          </Group>
        ) : null}
      </div>
    </>
  )

  const popups = (
    <>
      {popup === 'locale' ? (
        <Choice
          title={language}
          icon={<IconGlobeLanguageOutline14 />}
          value={localePreference}
          fields={languages}
          confirmLabel={tr('确认', 'Confirm')}
          confirm={(value) => {
            setLocale(value)
            setPopup(null)
          }}
          dismiss={back}
        />
      ) : null}
      {popup === 'theme' ? (
        <Choice
          title={appearance}
          value={themePreference}
          fields={themes}
          confirmLabel={tr('确认', 'Confirm')}
          confirm={(value) => {
            setThemePreference(value)
            setPopup(null)
          }}
          dismiss={back}
        />
      ) : null}
      {popup === 'voice' ? (
        <div className={styles.overlay} data-sheet="">
          <section className={styles.voiceSheet} role="dialog" aria-modal="true" aria-label={voice}>
            <header>
              {voice}
              <button type="button" aria-label={t('close')} onClick={back}>
                <IconCloseOutline16 />
              </button>
            </header>
            <div
              className={styles.voiceBody}
              onTouchStart={(event) => {
                event.currentTarget.dataset.swipeX = String(event.touches[0].clientX)
              }}
              onTouchEnd={(event) => {
                const dx =
                  event.changedTouches[0].clientX - Number(event.currentTarget.dataset.swipeX)
                if (Math.abs(dx) > 32) {
                  // 左右滑动在音色间循环，避免硬编码只有两项
                  const index = tones.findIndex((item) => item.id === tone)
                  const step = dx > 0 ? -1 : 1
                  const next = (index + step + tones.length) % tones.length
                  setTone(tones[next].id)
                }
              }}
            >
              <div className={styles.voiceArt} data-tone={tone} aria-hidden="true" />
              <div>{currentTone.label}</div>
              <small>{currentTone.description}</small>
              <div className={styles.dots} role="radiogroup" aria-label={voice}>
                {tones.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-label={item.label}
                    aria-checked={tone === item.id}
                    onClick={() => setTone(item.id)}
                  />
                ))}
              </div>
            </div>
            <button
              className={styles.primary}
              type="button"
              onClick={() => {
                setTtsVoice(tone)
                setPopup(null)
              }}
            >
              {tr('确认', 'Confirm')}
            </button>
          </section>
        </div>
      ) : null}
      {popup === 'asr' ? (
        <Choice
          title={voiceRecognition}
          icon={<MicIcon />}
          value={asrMode}
          fields={asrModes}
          confirmLabel={tr('确认', 'Confirm')}
          confirm={(value) => {
            setAsrMode(value)
            setPopup(null)
          }}
          dismiss={back}
        />
      ) : null}
      {popup === 'import' ? (
        <div
          className={styles.overlay}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              back()
            }
          }}
        >
          <section
            className={styles.choice}
            role="dialog"
            aria-modal="true"
            aria-label={t('historyImportConfirmTitle')}
          >
            <header>{t('historyImportConfirmTitle')}</header>
            <div
              className={styles.options}
              role="radiogroup"
              aria-label={t('historyImportConfirmTitle')}
            >
              <button
                type="button"
                role="radio"
                aria-checked={importMode === 'merge'}
                disabled={busy}
                onClick={() => setImportMode('merge')}
              >
                {t('historyImportModeMerge')}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={importMode === 'replace'}
                disabled={busy}
                onClick={() => setImportMode('replace')}
              >
                {t('historyImportModeReplace')}
              </button>
            </div>
            <p className={styles.importDescription}>
              {t(
                importMode === 'merge'
                  ? 'historyImportModeMergeDescription'
                  : 'historyImportModeReplaceDescription'
              )}
            </p>
            <div className={styles.confirmActions}>
              <button type="button" className={styles.confirm} disabled={busy} onClick={back}>
                {t('cancel')}
              </button>
              <button
                type="button"
                className={styles.confirm}
                disabled={busy}
                data-danger={importMode === 'replace'}
                onClick={() => void confirmAction()}
              >
                {t(
                  importMode === 'merge'
                    ? 'historyImportMergeConfirm'
                    : 'historyImportReplaceConfirm'
                )}
              </button>
            </div>
          </section>
        </div>
      ) : null}
      {popup === 'logout' || popup === 'delete' ? (
        <div className={styles.overlay}>
          <section className={styles.choice} role="dialog" aria-modal="true">
            <header>{popup === 'logout' ? clearApiKey : clear}</header>
            <p className={styles.message}>
              {popup === 'logout'
                ? tr('确认清除已保存的 DeepSeek API Key？', 'Remove the saved DeepSeek API key?')
                : t('deleteAllSessionsModalDescription')}
            </p>
            <div className={styles.confirmActions}>
              <button className={styles.confirm} disabled={busy} onClick={back}>
                {t('cancel')}
              </button>
              <button
                className={styles.confirm}
                disabled={busy}
                data-danger
                onClick={() => void confirmAction()}
              >
                {t('confirm')}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </>
  )

  const pages = [page]
  for (let parent = parentPage[page]; parent; parent = parentPage[parent]) {
    pages.unshift(parent)
  }

  return (
    <div ref={pagesRef}>
      {pages.map((screen) => {
        const active = screen === page
        return (
          <section
            key={screen}
            ref={(element) => {
              if (element) {
                element.inert = !active
              }
            }}
            className={styles.page}
            data-settings-page={screen}
            role="region"
            aria-label={labels[screen]}
            aria-hidden={active ? undefined : true}
          >
            <div className={styles.pageContent}>{renderPage(screen)}</div>
            {active ? popups : null}
          </section>
        )
      })}
    </div>
  )
}
