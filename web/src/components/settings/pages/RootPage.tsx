import { android } from '../../../app/android.js'
import { openAndroidPage } from '../../../app/openAndroidPage.js'
import { useTranslate } from '../../../i18n/index.js'
import { resolveCurrentNewChatTarget, useSettings } from '../../../services/settings.js'
import { useDiag } from '../../../services/diagStore.js'
import {
  IconDataOutline16,
  IconDownloadOutline16,
  IconLightOutline16,
  IconLinkOutline16,
  IconRefreshOutline16,
  IconSearchOutline16,
} from '../../base/icons.js'
import { ProfileIcon } from '../ProfileAvatar.js'
import { SettingsGroup, SettingsRow } from '../ui/index.js'
import { InfoBadge, PolicyIcon, VoiceIcon } from './icons.js'
import { useAppUpdate } from './useAppUpdate.js'
import type { SettingsPage } from './types.js'

/** 版本信息优先取原生包版本（鸿蒙版由 AppScope/app.json5 决定）；上游 Android
 *  构建没有 appVersion，回退到 index.html 的 meta（其 package.json 版本）。 */
const readAppVersion = () =>
  android?.appVersion?.() ||
  document.querySelector<HTMLMetaElement>('meta[name="application-version"]')?.content

const faqUrl = 'https://static.deepseek.com/faq/index.html'
const releasesUrl = 'https://github.com/LiJiaHua1024/deepseek-app-replica/releases/latest'

export const RootPage = ({ openPage }: { openPage: (page: SettingsPage) => void }) => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)
  const apiKey = useSettings((state) => state.apiKey)
  const chatCatalog = useSettings((state) => state.chatCatalog)
  const themePreference = useSettings((state) => state.themePreference)
  const ttsVoice = useSettings((state) => state.ttsVoice)
  const diagCount = useDiag().entries.length
  const { update, busy: updateBusy, fallback: updateFallback } = useAppUpdate()
  const current = resolveCurrentNewChatTarget()

  const themeLabel =
    themePreference === 'light'
      ? tr('浅色', 'Light')
      : themePreference === 'dark'
        ? tr('深色', 'Dark')
        : tr('系统', 'System')
  const toneLabel =
    ttsVoice === 'stella'
      ? t('settingsTtsVoiceStella')
      : ttsVoice === 'tide'
        ? t('settingsTtsVoiceTide')
        : t('settingsTtsVoiceLocal')
  const targetValue =
    apiKey || chatCatalog.providers.length > 0
      ? `${current.providerName} ${current.modelName}`
      : tr('未配置', 'Not configured')

  return (
    <>
      <SettingsGroup label={tr('账户', 'Account')}>
        <SettingsRow
          label={tr('账户与资源', 'Account & resources')}
          icon={<ProfileIcon />}
          onClick={() => openPage('account')}
        />
      </SettingsGroup>

      <SettingsGroup label={tr('模型与用量', 'Models & usage')}>
        <SettingsRow
          label={tr('服务商与模型', 'Providers & models')}
          value={targetValue}
          icon={<IconLinkOutline16 />}
          onClick={() => openPage('providers')}
        />
        <SettingsRow
          label={t('settingsUsage')}
          icon={<IconDataOutline16 />}
          onClick={() => openPage('usage')}
        />
      </SettingsGroup>

      <SettingsGroup label={tr('显示与语音', 'Display & voice')}>
        <SettingsRow
          label={tr('外观与显示', 'Appearance & display')}
          value={themeLabel}
          icon={<IconLightOutline16 />}
          onClick={() => openPage('display')}
        />
        <SettingsRow
          label={tr('语音', 'Voice')}
          value={toneLabel}
          icon={<VoiceIcon />}
          onClick={() => openPage('voice')}
        />
      </SettingsGroup>

      <SettingsGroup label={tr('数据', 'Data')}>
        <SettingsRow
          label={tr('数据管理', 'Data management')}
          icon={<IconDataOutline16 />}
          onClick={() => openPage('data')}
        />
        <SettingsRow
          label={tr('开发者诊断', 'Developer diagnostics')}
          value={diagCount > 0 ? `${diagCount} ${tr('条', 'records')}` : ''}
          icon={<IconSearchOutline16 />}
          onClick={() => openPage('diag')}
        />
      </SettingsGroup>

      <SettingsGroup label={tr('关于', 'About')}>
        <SettingsRow label={tr('版本信息', 'Version')} value={readAppVersion()} icon={<InfoBadge />} />
        {android?.checkForUpdate ? (
          <SettingsRow
            label={t('checkForUpdate')}
            value={update.phase === 'checking' ? t('checkingForUpdate') : undefined}
            icon={<IconRefreshOutline16 />}
            onClick={() => android?.checkForUpdate()}
            disabled={updateBusy}
            arrow={false}
          />
        ) : null}
        {update.version && android ? (
          <SettingsRow
            label={t(
              update.phase === 'downloading'
                ? 'updateDownloading'
                : update.phase === 'ready'
                  ? 'updateInstall'
                  : 'updateDownload'
            )}
            value={
              update.phase === 'downloading' ? `${update.progress ?? 0}%` : `v${update.version}`
            }
            icon={<IconDownloadOutline16 />}
            onClick={() => android?.installUpdate()}
            disabled={updateBusy}
            arrow={false}
          />
        ) : null}
        {updateFallback || update.phase === 'ready' ? (
          <SettingsRow label={t('updateOpenReleases')} icon={<IconLinkOutline16 />} href={releasesUrl} />
        ) : null}
        <SettingsRow
          label={tr('协议与权限', 'Agreements & permissions')}
          icon={<PolicyIcon />}
          onClick={() => openPage('agreements')}
        />
        <SettingsRow
          label={tr('帮助与反馈', 'Help & Feedback')}
          icon={<InfoBadge glyph="?" />}
          onClick={() => openAndroidPage(faqUrl, { showBrowserAction: false })}
        />
      </SettingsGroup>
    </>
  )
}
