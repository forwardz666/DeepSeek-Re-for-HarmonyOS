import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  BackupError,
  clearHistory,
  formatImportResult,
  importHistory,
  type ImportMode,
} from '../../services/chat/backup.js'
import { setApiKey, useSettings } from '../../services/settings.js'
import {
  subscribeToAndroidBackPreview,
  useAndroidBackInterception,
} from '../../app/useAndroidBackInterception.js'
import { IconChevronRightOutline14 } from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { closeMobileSider } from '../sider/mobileSiderState.js'
import { createSettingsPageMotion } from './androidSettingsMotion.js'
import { closeSettings, useSettingsDialog } from './settingsDialogState.js'
import { useImportJob } from './importJobState.js'
import { ExternalApiSettings } from './ExternalApiSettings.js'
import { ProviderDetail } from './external/ProviderDetail.js'
import { useProviderDraft } from './external/draftStore.js'
import { UsagePanel } from './UsagePanel.js'
import { DiagPanel } from './DiagPanel.js'
import {
  SettingsConfirm,
  SettingsDialog,
  SettingsDialogOption,
  SettingsGroup,
  SettingsOverlay,
  settingsUiStyles,
} from './ui/index.js'
import { pageLabels } from './pages/labels.js'
import { parentPage, type SettingsPage } from './pages/types.js'
import { RootPage } from './pages/RootPage.js'
import { AccountPage } from './pages/AccountPage.js'
import { DisplayPage } from './pages/DisplayPage.js'
import { VoicePage } from './pages/VoicePage.js'
import { DataPage } from './pages/DataPage.js'
import { ExportPage } from './pages/ExportPage.js'
import { AgreementsPage } from './pages/AgreementsPage.js'
import styles from './AndroidSettings.module.css'

type Popup = 'logout' | 'delete' | 'import'

export const AndroidSettings = ({ chatFrame }: { chatFrame: RefObject<HTMLDivElement> }) => {
  const open = useSettingsDialog((state) => state.open)
  const section = useSettingsDialog((state) => state.section)
  const start: SettingsPage =
    section === 'general'
      ? 'root'
      : section === 'externalApi'
        ? 'providers'
        : section === 'data'
          ? 'data'
          : 'account'
  return open ? <Settings start={start} chatFrame={chatFrame} key={section} /> : null
}

const Settings = ({
  start,
  chatFrame,
}: {
  start: SettingsPage
  chatFrame: RefObject<HTMLDivElement>
}) => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)

  const [page, setPage] = useState<SettingsPage>(start)
  const [providerKey, setProviderKey] = useState<string | null>(null)
  const draftProviders = useProviderDraft((state) => state.providers)
  const providerTitle =
    providerKey === 'deepseek'
      ? 'DeepSeek'
      : draftProviders.find((provider) => provider.key === providerKey)?.name.trim() ||
        tr('服务商', 'Provider')
  const labels = { ...pageLabels(t, tr), provider: providerTitle }

  const [popup, setPopup] = useState<Popup | null>(null)
  const [busy, setBusy] = useState(false)
  const importJob = useImportJob()
  const [file, setFile] = useState<File | null>(null)
  const [importMode, setImportMode] = useState<ImportMode>('merge')
  const pagesRef = useRef<HTMLDivElement>(null)
  const motionRef = useRef<ReturnType<typeof createSettingsPageMotion>>()
  const enterNext = useRef(true)
  const exiting = useRef(false)

  // 每次打开设置都按当前服务商目录重建草稿，避免上次未保存的改动残留
  useEffect(() => {
    useProviderDraft.getState().reset(useSettings.getState().chatCatalog)
  }, [])

  const openPage = (next: SettingsPage) => {
    if (exiting.current) {
      return
    }
    closeMobileSider()
    enterNext.current = true
    setPage(next)
  }

  /** 打开某个服务商的独立设置页（key 为 'deepseek' 或草稿里的 provider.key） */
  const openProvider = (key: string) => {
    if (exiting.current) {
      return
    }
    setProviderKey(key)
    closeMobileSider()
    enterNext.current = true
    setPage('provider')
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
    const getPage = (screen: SettingsPage) =>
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

  const canPreview = page !== 'display' && popup === null && !busy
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

  const pageContent = (screen: SettingsPage) => {
    switch (screen) {
      case 'root':
        return <RootPage openPage={openPage} />
      case 'account':
        return <AccountPage onClearApiKey={() => setPopup('logout')} />
      case 'providers':
        return <ExternalApiSettings onOpenProvider={openProvider} />
      case 'provider':
        return providerKey ? <ProviderDetail providerKey={providerKey} onBack={back} /> : null
      case 'usage':
        return <UsagePanel />
      case 'display':
        return <DisplayPage />
      case 'voice':
        return <VoicePage />
      case 'data':
        return (
          <DataPage
            busy={busy}
            onOpenExport={() => openPage('export')}
            onPickImportFile={(selected) => {
              setImportMode('merge')
              setFile(selected)
              setPopup('import')
            }}
            onRequestDelete={() => setPopup('delete')}
          />
        )
      case 'export':
        return <ExportPage />
      case 'diag':
        return (
          <SettingsGroup label={labels.diag}>
            <DiagPanel />
          </SettingsGroup>
        )
      case 'agreements':
        return <AgreementsPage />
    }
  }

  const renderPage = (screen: SettingsPage) => (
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
      <div className={styles.scroll}>{pageContent(screen)}</div>
    </>
  )

  const dialogs = (
    <>
      {popup === 'import' ? (
        <SettingsOverlay onDismiss={busy ? undefined : back}>
          <SettingsDialog
            title={t('historyImportConfirmTitle')}
            actions={
              <>
                <button
                  type="button"
                  className={settingsUiStyles.dialogButton}
                  disabled={busy}
                  onClick={back}
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  className={settingsUiStyles.dialogButton}
                  data-danger={importMode === 'replace' ? '' : undefined}
                  disabled={busy}
                  onClick={() => void confirmAction()}
                >
                  {t(
                    importMode === 'merge'
                      ? 'historyImportMergeConfirm'
                      : 'historyImportReplaceConfirm'
                  )}
                </button>
              </>
            }
          >
            <div
              className={settingsUiStyles.dialogOptions}
              role="radiogroup"
              aria-label={t('historyImportConfirmTitle')}
            >
              <SettingsDialogOption
                label={t('historyImportModeMerge')}
                checked={importMode === 'merge'}
                disabled={busy}
                onClick={() => setImportMode('merge')}
              />
              <SettingsDialogOption
                label={t('historyImportModeReplace')}
                checked={importMode === 'replace'}
                disabled={busy}
                onClick={() => setImportMode('replace')}
              />
            </div>
            <p className={settingsUiStyles.dialogParagraph}>
              {t(
                importMode === 'merge'
                  ? 'historyImportModeMergeDescription'
                  : 'historyImportModeReplaceDescription'
              )}
            </p>
          </SettingsDialog>
        </SettingsOverlay>
      ) : null}
      {popup === 'logout' ? (
        <SettingsConfirm
          title={tr('清除 API Key', 'Clear API key')}
          message={tr('确认清除已保存的 DeepSeek API Key？', 'Remove the saved DeepSeek API key?')}
          cancelLabel={t('cancel')}
          confirmLabel={t('confirm')}
          danger
          busy={busy}
          onCancel={back}
          onConfirm={() => void confirmAction()}
        />
      ) : null}
      {popup === 'delete' ? (
        <SettingsConfirm
          title={tr('删除所有历史对话', 'Delete all conversations')}
          message={t('deleteAllSessionsModalDescription')}
          cancelLabel={t('cancel')}
          confirmLabel={t('confirm')}
          danger
          busy={busy}
          onCancel={back}
          onConfirm={() => void confirmAction()}
        />
      ) : null}
    </>
  )

  const pages: SettingsPage[] = [page]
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
            {active ? dialogs : null}
          </section>
        )
      })}
    </div>
  )
}
