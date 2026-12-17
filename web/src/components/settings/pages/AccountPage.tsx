import { useSettings } from '../../../services/settings.js'
import { BalanceCard } from '../BalanceCard.js'
import { SettingsGroup, SettingsNote, SettingsRow } from '../ui/index.js'
import { LogoutIcon } from './icons.js'

/** 账户与资源：余额、DeepSeek 链接、清除 API Key */
export const AccountPage = ({ onClearApiKey }: { onClearApiKey: () => void }) => {
  const locale = useSettings((state) => state.locale)
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)
  const apiKey = useSettings((state) => state.apiKey)

  return (
    <>
      <SettingsGroup label={tr('账户', 'Account')}>
        <BalanceCard />
      </SettingsGroup>

      <SettingsGroup label="DeepSeek">
        <SettingsRow
          label={tr('DeepSeek 开放平台', 'DeepSeek open platform')}
          href="https://platform.deepseek.com/api_keys"
        />
        <SettingsRow
          label={tr('DeepSeek API 文档', 'DeepSeek API docs')}
          href="https://api-docs.deepseek.com/zh-cn/"
        />
        {apiKey ? (
          <SettingsRow
            label={tr('清除 API Key', 'Clear API key')}
            icon={<LogoutIcon />}
            danger
            arrow={false}
            onClick={onClearApiKey}
          />
        ) : null}
      </SettingsGroup>

      <SettingsNote>
        {tr(
          'DeepSeek API Key 在「服务商与模型 → DeepSeek」中设置，只用于 DeepSeek 内置模型和联网/文档等 DeepSeek 服务；外部服务商使用各自配置的 Key。',
          'The DeepSeek API key is set under Providers & models → DeepSeek and is used only for built-in DeepSeek models and services; external providers use their own keys.'
        )}
      </SettingsNote>
    </>
  )
}
