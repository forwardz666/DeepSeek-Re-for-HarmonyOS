import type { TranslationKey, TranslationParams } from '../../../i18n/index.js'
import type { SettingsPage } from './types.js'

export type Translate = (key: TranslationKey, params?: TranslationParams) => string
/** 设置页里只属于本页的双语短句：中文 / English 二选一 */
export type TranslateBoth = (chinese: string, english: string) => string

export const pageLabels = (t: Translate, tr: TranslateBoth): Record<SettingsPage, string> => ({
  root: t('settings'),
  account: tr('账户与资源', 'Account & resources'),
  providers: tr('服务商与模型', 'Providers & models'),
  provider: tr('服务商', 'Provider'),
  usage: t('settingsUsage'),
  display: tr('外观与显示', 'Appearance & display'),
  voice: tr('语音', 'Voice'),
  data: tr('数据管理', 'Data management'),
  export: t('exportAllLabel'),
  diag: tr('开发者诊断', 'Developer diagnostics'),
  agreements: tr('协议与权限', 'Agreements & permissions'),
})
