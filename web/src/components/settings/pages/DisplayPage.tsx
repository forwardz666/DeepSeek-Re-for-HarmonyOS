import { android } from '../../../app/android.js'
import {
  setFoldThinking,
  setFontSize,
  setLocale,
  setThemePreference,
  useSettings,
  type LocalePreference,
  type ThemePreference,
} from '../../../services/settings.js'
import { SettingsCheck, SettingsGroup, SettingsNote, SettingsRow, SettingsSwitch } from '../ui/index.js'
import layout from '../AndroidSettings.module.css'

/** 外观与显示：主题、字体大小、语言、对话显示 */
export const DisplayPage = () => {
  const locale = useSettings((state) => state.locale)
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)
  const localePreference = useSettings((state) => state.localePreference)
  const themePreference = useSettings((state) => state.themePreference)
  const fontSize = useSettings((state) => state.fontSize)
  const foldThinking = useSettings((state) => state.foldThinking)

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
  const systemFontStep = Math.min(
    6,
    Math.max(0, Math.round(((android?.systemFontScale() ?? 1) - 1) / 0.1 + 2))
  )

  return (
    <>
      <SettingsGroup label={tr('外观', 'Appearance')}>
        {themes.map((item) => (
          <SettingsRow
            key={item.id}
            label={item.label}
            description={
              item.id === 'system' ? tr('跟随系统外观', 'Use system appearance') : undefined
            }
            arrow={false}
            control={<SettingsCheck selected={themePreference === item.id} />}
            onClick={() => setThemePreference(item.id)}
          />
        ))}
      </SettingsGroup>

      <SettingsGroup label={tr('字体大小', 'Text size')}>
        <SettingsRow
          label={tr('跟随系统', 'Follow system')}
          control={
            <SettingsSwitch
              label={tr('跟随系统', 'Follow system')}
              checked={fontSize === null}
              toggle={() => setFontSize(fontSize === null ? systemFontStep : null)}
            />
          }
        />
        <div className={layout.fontPanel}>
          <div
            className={layout.fontPreview}
            style={{
              fontSize: `${16 * (fontSize === null ? (android?.systemFontScale() ?? 1) : 1 + (fontSize - 2) * 0.1)}px`,
            }}
          >
            {tr('预览文字大小', 'Preview text size')}
          </div>
          <div className={layout.fontLabels}>
            <small>A</small>
            <span>{tr('标准', 'Standard')}</span>
            <strong>A</strong>
          </div>
          <div className={layout.rangeWrap}>
            <div className={layout.rangeTicks} aria-hidden="true">
              {Array.from({ length: 7 }, (_, step) => (
                <span key={step} />
              ))}
            </div>
            <input
              type="range"
              aria-label={tr('字体大小', 'Text size')}
              min="0"
              max="6"
              step="1"
              value={fontSize ?? systemFontStep}
              onChange={(event) => setFontSize(event.target.valueAsNumber)}
            />
          </div>
        </div>
      </SettingsGroup>

      <SettingsGroup label={tr('语言', 'Language')}>
        {languages.map((item) => (
          <SettingsRow
            key={item.id}
            label={item.label}
            description={
              item.id === 'system' ? tr('跟随系统语言', 'Use system language') : undefined
            }
            arrow={false}
            control={<SettingsCheck selected={localePreference === item.id} />}
            onClick={() => setLocale(item.id)}
          />
        ))}
      </SettingsGroup>

      <SettingsGroup label={tr('对话显示', 'Chat display')}>
        <SettingsRow
          label={tr('思考内容自动折叠', 'Collapse thinking automatically')}
          control={
            <SettingsSwitch
              label={tr('思考内容自动折叠', 'Collapse thinking automatically')}
              checked={foldThinking}
              toggle={() => setFoldThinking(!foldThinking)}
            />
          }
        />
      </SettingsGroup>

      <SettingsNote>
        {tr(
          '外观、语言和字体大小会立即应用；开启自动折叠后，思考结束后将折叠思考内容。',
          'Appearance, language and text size apply immediately; auto-collapse folds thinking once an answer is ready.'
        )}
      </SettingsNote>
    </>
  )
}
