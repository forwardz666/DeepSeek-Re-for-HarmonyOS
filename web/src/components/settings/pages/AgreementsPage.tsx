import { android } from '../../../app/android.js'
import { openAndroidPage } from '../../../app/openAndroidPage.js'
import { useSettings } from '../../../services/settings.js'
import { SettingsGroup, SettingsRow } from '../ui/index.js'

const policiesUrl = 'https://cdn.deepseek.com/policies'
const chinesePoliciesUrl = `${policiesUrl}/zh-CN`

/** 协议与权限：用户协议、隐私政策、清单与系统权限入口 */
export const AgreementsPage = () => {
  const locale = useSettings((state) => state.locale)
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)
  const localizedPoliciesUrl = `${policiesUrl}/${locale}`

  return (
    <SettingsGroup label={tr('协议与权限', 'Agreements & permissions')}>
      <SettingsRow
        label={tr('用户协议', 'Terms of Use')}
        onClick={() => openAndroidPage(`${localizedPoliciesUrl}/deepseek-terms-of-use.html`)}
      />
      <SettingsRow
        label={tr('隐私政策', 'Privacy Policy')}
        onClick={() => openAndroidPage(`${localizedPoliciesUrl}/deepseek-privacy-policy.html`)}
      />
      <SettingsRow
        label={tr('第三方信息共享清单', 'SDK Sharing List')}
        onClick={() =>
          openAndroidPage(`${chinesePoliciesUrl}/third-party-info-sharing-list.html`)
        }
      />
      <SettingsRow
        label={tr('个人信息收集清单', 'Collected Personal Information')}
        onClick={() => openAndroidPage(`${chinesePoliciesUrl}/collected-personal-information.html`)}
      />
      <SettingsRow
        label={tr('应用权限', 'App Permissions')}
        onClick={() => android?.openAppPermissions()}
      />
    </SettingsGroup>
  )
}
