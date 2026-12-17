import { create } from 'zustand'
import { resolveCurrentNewChatTarget, useSettings } from '../../services/settings.js'
import type { ResolvedChatTarget } from '../../services/api/chatConfig.js'

export type SettingsSection = 'general' | 'account' | 'data' | 'externalApi'

/** 设置弹窗：侧边栏底部、没有 API Key 时的操作与 401 提示都可以打开；section 为打开时选中的分组 */
export const useSettingsDialog = create(() => ({
  open: false,
  section: 'general' as SettingsSection,
}))

export const openSettings = (section: SettingsSection) =>
  useSettingsDialog.setState({ open: true, section })

export const closeSettings = () => useSettingsDialog.setState({ open: false })

/** 没有 API Key 时打开设置并选中 API Key 所在的「数据管理」，返回是否已有 Key */
export const ensureApiKey = (deepSeekOnly = false, target?: ResolvedChatTarget) => {
  const apiKey = useSettings.getState().apiKey
  if (!deepSeekOnly) {
    const current = target ?? resolveCurrentNewChatTarget()
    if (current.providerKind === 'external') {
      if (current.ready) {
        return true
      }
      openSettings('externalApi')
      return false
    }
  }
  if (apiKey) {
    return true
  }
  // 没有 DeepSeek API Key：打开「服务商与模型」（DeepSeek 内置服务商卡片里填 Key）
  openSettings('externalApi')
  return false
}
