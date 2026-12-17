import { useTranslate } from '../../../i18n/index.js'
import type { TtsVoice } from '../../../services/api/speech.js'
import { setAsrMode, setTtsVoice, useSettings, type AsrMode } from '../../../services/settings.js'
import { SettingsCheck, SettingsGroup, SettingsNote, SettingsRow } from '../ui/index.js'

/** 语音：朗读音色与语音识别 */
export const VoicePage = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const tr = (chinese: string, english: string) => (locale === 'zh-CN' ? chinese : english)
  const ttsVoice = useSettings((state) => state.ttsVoice)
  const asrMode = useSettings((state) => state.asrMode)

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
    { id: 'api', label: t('settingsAsrApi'), description: t('settingsAsrApiDescription') },
    { id: 'local', label: t('settingsAsrLocal'), description: t('settingsAsrLocalDescription') },
  ]

  return (
    <>
      <SettingsGroup label={tr('朗读音色', 'Read-aloud voice')}>
        {tones.map((item) => (
          <SettingsRow
            key={item.id}
            label={item.label}
            description={item.description}
            arrow={false}
            control={<SettingsCheck selected={ttsVoice === item.id} />}
            onClick={() => setTtsVoice(item.id)}
          />
        ))}
      </SettingsGroup>

      <SettingsGroup label={tr('语音识别', 'Speech recognition')}>
        {asrModes.map((item) => (
          <SettingsRow
            key={item.id}
            label={item.label}
            description={item.description}
            arrow={false}
            control={<SettingsCheck selected={asrMode === item.id} />}
            onClick={() => setAsrMode(item.id)}
          />
        ))}
      </SettingsGroup>

      <SettingsNote>
        {tr(
          '朗读音色用于朗读助手回复；语音识别方式决定语音转文字的运行位置。',
          'The read-aloud voice is used for assistant replies; speech recognition mode controls where speech is transcribed.'
        )}
      </SettingsNote>
    </>
  )
}
