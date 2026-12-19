import { openSettings } from '../components/settings/settingsDialogState.js'
import {
  closeDrawerSearch,
  closeMobileSider,
  openDrawerSearch,
  openMobileSider,
  useMobileSider,
} from '../components/sider/mobileSiderState.js'
import { newChat, useChatStore } from '../services/chat/store.js'
import { setSiderCollapsed, useSettings } from '../services/settings.js'

const mobileQuery = window.matchMedia('not all and (min-width: 768px)')

/** 桌面端侧栏搜索框已渲染就直接聚焦，否则打开移动端抽屉搜索 */
const focusSearch = () => {
  const input = document.querySelector<HTMLInputElement>('input[type="search"]')
  if (input) {
    input.focus()
    input.select()
    return
  }
  openDrawerSearch()
}

/**
 * 2in1 / 外接键盘快捷键：Ctrl/Cmd+N 新对话、Ctrl/Cmd+K 搜索、Ctrl/Cmd+B 侧栏、Ctrl/Cmd+, 设置。
 * 输入法组字或带 Alt/Shift 的组合键不处理，避免抢输入框的按键。
 */
export const installKeyboardShortcuts = () => {
  window.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing) {
      return
    }
    switch (event.key.toLowerCase()) {
      case 'n':
        if (useChatStore.getState().importingHistory) {
          return
        }
        newChat()
        closeDrawerSearch()
        closeMobileSider()
        break
      case 'k':
        focusSearch()
        break
      case 'b':
        if (mobileQuery.matches) {
          if (useMobileSider.getState().open) {
            closeMobileSider()
          } else {
            openMobileSider()
          }
        } else {
          setSiderCollapsed(!useSettings.getState().siderCollapsed)
        }
        break
      case ',':
        openSettings('general')
        break
      default:
        return
    }
    event.preventDefault()
  })
}
