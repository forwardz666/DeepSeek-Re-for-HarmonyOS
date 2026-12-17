import { useEffect, useState } from 'react'
import { android } from '../../../app/android.js'
import { showToast } from '../../base/toastState.js'
import type { TranslationKey } from '../../../i18n/index.js'

export type UpdateStatus = {
  phase: 'idle' | 'checking' | 'available' | 'downloading' | 'ready'
  version?: string
  progress?: number
  message?: keyof typeof updateMessages
}

const updateMessages = {
  current: 'updateCurrent',
  checkFailed: 'updateCheckFailed',
  downloadFailed: 'updateDownloadFailed',
  invalidApk: 'updateInvalidApk',
  apkMissing: 'updateApkMissing',
  permissionDenied: 'updatePermissionDenied',
  installerUnavailable: 'updateInstallerUnavailable',
} satisfies Record<string, TranslationKey>

const readUpdateStatus = (): UpdateStatus => {
  try {
    const raw = android?.updateStatus?.() ?? ''
    const parsed = JSON.parse(raw) as UpdateStatus | null
    return parsed ?? { phase: 'idle' }
  } catch {
    return { phase: 'idle' }
  }
}

/** 应用更新状态：监听原生 android-update 事件并给出是否有更新/失败 */
export const useAppUpdate = () => {
  const [update, setUpdate] = useState<UpdateStatus>(readUpdateStatus)
  const [fallback, setFallback] = useState(false)

  useEffect(() => {
    if (!android?.updateStatus) {
      return
    }
    const onUpdate = (event: Event) => {
      const status = (event as CustomEvent<UpdateStatus>).detail
      setUpdate(status)
      if (status.message) {
        showToast({
          key: updateMessages[status.message],
          type: status.message === 'current' ? undefined : 'error',
        })
      }
      setFallback(
        status.message === 'checkFailed' ||
          status.message === 'downloadFailed' ||
          status.message === 'installerUnavailable'
      )
    }
    window.addEventListener('android-update', onUpdate)
    setUpdate(readUpdateStatus())
    return () => window.removeEventListener('android-update', onUpdate)
  }, [])

  const busy = update.phase === 'checking' || update.phase === 'downloading'
  return { update, busy, fallback }
}
