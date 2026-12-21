import { createRoot } from 'react-dom/client'
import { App } from './app/App.js'
import { android } from './app/android.js'
import { setupTheme } from './app/theme.js'
import { installKeyboardShortcuts } from './app/shortcuts.js'
import { ensureKatex } from './services/markdown/katex.js'
import { diagEvent, installDiagCapture } from './services/diagStore.js'
import './app/theme.css'
import './app/global.css'
import './app/android.css'

ensureKatex()
installDiagCapture()
if (android) {
  document.title = ''
  const device = android
  const root = document.documentElement
  const applyInsets = () => {
    const buttonNavigationInset = device.buttonNavigationInset()
    root.style.setProperty('--android-status-inset', `${device.statusInset()}px`)
    root.style.setProperty('--android-button-nav-inset', `${buttonNavigationInset}px`)
    root.toggleAttribute('data-button-navigation', buttonNavigationInset > 0)
  }
  root.dataset.android = ''
  applyInsets()
  // 原生侧避让区变化（旋转 / 分屏 / 折叠 / 导航方式切换）后通知重读一次
  window.addEventListener('android-insets-changed', applyInsets)
}
setupTheme()
installKeyboardShortcuts()
diagEvent('info', 'app', '应用启动', `version=${android?.appVersion?.() || 'unknown'}`)

createRoot(document.getElementById('root') as HTMLElement).render(<App />)
