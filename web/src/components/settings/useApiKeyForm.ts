import { useEffect, useRef, useState } from 'react'
import { ApiError, verifyApiKey } from '../../services/api/client.js'
import { classifyApiError } from '../../services/api/errors.js'
import { setApiKey } from '../../services/settings.js'
import { useTranslate } from '../../i18n/index.js'

/** 输入 API Key 后先用 GET /models 校验，通过才保存 */
export type ApiKeyFormFailure = { cause: unknown }

export const useApiKeyForm = (onSaved?: () => void) => {
  const t = useTranslate()
  const [value, setValue] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [failure, setFailure] = useState<ApiKeyFormFailure | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  // 组件卸载（关闭设置页）时取消进行中的校验，避免请求继续消耗并写已卸载状态
  useEffect(() => () => {
    controllerRef.current?.abort()
  }, [])
  const cause = failure?.cause
  const error =
    failure === null
      ? null
      : classifyApiError(cause) === 'unauthorized'
        ? t('apiKeyInvalid')
        : classifyApiError(cause) === 'network'
          ? t('commonNetworkErrorToast')
          : t('apiKeyVerificationFailed', {
              message:
                cause instanceof ApiError && cause.localMessage
                  ? t(cause.localMessage.key, cause.localMessage.params)
                  : cause instanceof Error
                    ? cause.message
                    : String(cause),
            })

  const submit = async () => {
    const apiKey = value.trim()
    if (!apiKey || verifying) {
      return
    }
    setVerifying(true)
    setFailure(null)
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    try {
      await verifyApiKey(apiKey, controller.signal)
      if (controller.signal.aborted) {
        return
      }
      if (!setApiKey(apiKey)) {
        throw new Error(t('apiKeyStorageFailed'))
      }
      setValue('')
      onSaved?.()
    } catch (e) {
      if (!controller.signal.aborted) {
        setFailure({ cause: e })
      }
    } finally {
      if (!controller.signal.aborted) {
        setVerifying(false)
      }
    }
  }

  return { value, setValue, verifying, error, cause, submit }
}
