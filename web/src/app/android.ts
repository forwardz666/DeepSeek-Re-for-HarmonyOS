import { readBlobChunks } from '../utils/blob.js'

type AndroidBridge = {
  /** HarmonyOS 包版本名（如 "1.0.12"）；Android 版没有该方法 */
  appVersion?: () => string
  statusInset: () => number
  buttonNavigationInset: () => number
  systemFontScale: () => number
  openAppPermissions: () => void
  updateStatus: () => string
  checkForUpdate: () => void
  installUpdate: () => void
  getMusicVolume?: () => number
  openSourcePage: (
    url: string,
    dark: boolean,
    closeLabel: string,
    browserLabel: string,
    loadingLabel: string,
    errorLabel: string,
    retryLabel: string
  ) => void
  readApiKey: () => string | null
  writeApiKey: (value: string | null) => boolean
  readChatConfig: () => string | null
  writeChatConfig: (value: string | null) => boolean
  /** 本机历史镜像：写入全部会话的 JSON 文本；鸿蒙版专用，Android 版没有该方法 */
  writeHistoryMirror?: (data: string) => boolean
  /** 读取本机历史镜像 JSON；文件不存在或读取失败为 null */
  readHistoryMirror?: () => string | null
  beginChatRequest: (
    endpoint: string,
    format: string,
    body: string,
    providerId?: string,
    sessionId?: string
  ) => string | null
  cancelChatRequest: (id: string) => void
  /** 打开 ArkUI 原生模型选择面板；items 为 JSON 字符串。 */
  showChatTargetMenu?: (payload: string) => boolean
  /** GET /models 连接测试，结果经 android-external-api-test 异步回传 */
  testExternalApi?: (url: string, apiKey: string) => string
  /** 原生 HTTP GET 网页，结果经 android-web-page 异步回传 */
  fetchWebPage?: (url: string) => string
  readAccountProfile: () => string | null
  writeAccountProfile: (value: string | null) => boolean
  setDarkBars: (dark: boolean) => void
  setHandlesBack: (handlesBack: boolean) => void
  setBackPreviewEnabled: (enabled: boolean) => void
  setPickerKind?: (kind: string) => void
  setImageViewerFullscreen: (fullscreen: boolean) => void
  requestRecentPhotos: () => void
  prefetchRecentPhotos: () => void
  requestHistoryExport: (name: string) => void
  writeHistoryExport: (bytes: string) => boolean
  finishHistoryExport: () => boolean
  /** 用系统分享面板分享刚保存到 Download/DeepSeek Re 的文件（Html 分享页） */
  shareExportedHtml?: (name: string) => boolean
  beginImageSave: (name: string, mime: string) => boolean
  writeImageSave: (bytes: string) => boolean
  finishImageSave: (keep: boolean) => boolean
  requestRecording: () => void
  finishRecording: (keep: boolean) => boolean
  recordingLevel: () => number
  /**
   * 系统本地 TTS（免费、离线）。返回 false 表示设备没有可用的本地合成引擎，
   * 调用方应回落到官方 API 音色。播报进度通过 android-local-tts 事件回传：
   * start / end / error。
   */
  localTtsSpeak?: (text: string, rate: number) => boolean
  localTtsStop?: () => void
  /** 是否具备本地离线语音识别引擎 */
  localAsrAvailable?: () => boolean
  /**
   * 开始端侧实时识别：引擎自己采集麦克风。返回 false 表示设备没有端侧引擎。
   * 事件 android-local-asr 的 detail：
   *   state:listening  已开始采集
   *   end:文本         识别结束（文本可能为空）
   *   error:原因       denied / unavailable / engine / start / 系统错误码
   */
  localAsrStart?: () => boolean
  /** 结束采集并等待最终文本（收到 end 事件后回 idle） */
  localAsrStop?: () => void
  /** 放弃本次识别，不派发结果 */
  localAsrCancel?: () => void
  /** 最近一次录音的 WAV 字节数（鸿蒙版）；Android 版为 undefined */
  recordingSize?: () => number
  /** 分块读取录音文件，返回 base64；Android 版为 undefined */
  readRecordingChunk?: (offset: number, length: number) => string
  setSelectionExclusion?: (
    startLeft: number,
    startTop: number,
    startRight: number,
    startBottom: number,
    endLeft: number,
    endTop: number,
    endRight: number,
    endBottom: number,
    active: boolean
  ) => void
}

export const android = (window as Window & { DeepSeekAndroid?: AndroidBridge }).DeepSeekAndroid

/** 写入本机历史镜像。没有原生桥或写入失败返回 false，不抛异常。 */
export const writeHistoryMirror = (data: string): boolean => {
  const device = android
  if (!device?.writeHistoryMirror) {
    return false
  }
  try {
    return device.writeHistoryMirror(data) === true
  } catch {
    // 镜像只是兜底，失败不影响正常对话
    return false
  }
}

/** 读取本机历史镜像 JSON。没有原生桥、文件不存在或读取失败返回 null。 */
export const readHistoryMirror = (): string | null => {
  const device = android
  if (!device?.readHistoryMirror) {
    return null
  }
  try {
    const data = device.readHistoryMirror()
    return typeof data === 'string' && data.length > 0 ? data : null
  } catch {
    return null
  }
}

const writeAndroidBlob = async (
  blob: Blob,
  append: (base64: string) => boolean,
  onProgress?: (written: number, total: number) => void
) => {
  // 16 KB → base64 约 21.8 KB，安全低于桥接层 64 KB 的单次上限。
  // 不用 String.fromCharCode(...bytes)：展开三万个参数在部分 WebView 上会
  // 直接抛 RangeError（Maximum call stack size exceeded），表现为「点保存
  // 立刻失败」，与文件大小相关的偶发问题都源于此。
  const chunkSize = 16384
  let written = 0
  for await (const chunk of readBlobChunks(blob)) {
    for (let offset = 0; offset < chunk.length; offset += chunkSize) {
      const end = Math.min(offset + chunkSize, chunk.length)
      let binary = ''
      for (let i = offset; i < end; i++) {
        binary += String.fromCharCode(chunk[i])
      }
      const base64 = btoa(binary)
      if (!append(base64)) {
        throw new Error('Unable to write the file')
      }
      written += end - offset
      onProgress?.(written, blob.size)
    }
  }
}

export const saveAndroidHistory = async (
  name: string,
  blob: Blob,
  onProgress?: (written: number, total: number) => void
): Promise<boolean> => {
  const device = android
  if (!device) {
    return false
  }
  const status = await new Promise<string>((resolve) => {
    window.addEventListener(
      'android-export',
      (event) => resolve((event as CustomEvent<string>).detail),
      { once: true }
    )
    device.requestHistoryExport(name)
  })
  if (status === 'cancelled') {
    return false
  }
  if (status !== 'ready') {
    throw new Error('Unable to open the export document')
  }
  let closed = false
  try {
    await writeAndroidBlob(blob, (base64) => device.writeHistoryExport(base64), onProgress)
    closed = device.finishHistoryExport()
    if (!closed) {
      throw new Error('Unable to close the export document')
    }
    return true
  } finally {
    if (!closed) {
      device.finishHistoryExport()
    }
  }
}

/** 分享刚保存的导出文件；原生不支持或失败时返回 false（文件仍已保存） */
export const shareExportedHtml = (name: string): boolean => {
  const device = android
  if (!device?.shareExportedHtml) {
    return false
  }
  try {
    return device.shareExportedHtml(name)
  } catch {
    return false
  }
}

/**
 * 保存图片。返回 'saved' | 'cancelled'。
 *
 * 原生侧的通道顺序（picker 保存页 → 相册确认框 → 免弹窗直写）意味着用户
 * 可能要在系统界面里操作，因此超时给到 3 分钟；15 秒会在保存页还开着的时候
 * 就误判失败，用户回到应用看到的就是「无法保存图片」。
 */
export const saveAndroidImage = async (name: string, blob: Blob): Promise<'saved' | 'cancelled'> => {
  const device = android
  if (!device?.beginImageSave(name, blob.type)) {
    throw new Error('Unable to create the image')
  }
  // 原生在系统界面出结果后才派发该事件：ok / cancel / error[:原因]。
  // 必须等它，否则会在弹窗未确认时就提示「已保存到相册」（历史 bug）。
  const result = new Promise<string>((resolve) => {
    let settled = false
    const finish = (value: string) => {
      if (settled) {
        return
      }
      settled = true
      window.removeEventListener('android-image-saved', onChange)
      window.clearTimeout(timer)
      resolve(value)
    }
    const onChange = (event: Event) => finish((event as CustomEvent<string>).detail)
    const timer = window.setTimeout(() => finish('timeout'), 180000)
    window.addEventListener('android-image-saved', onChange)
  })
  try {
    await writeAndroidBlob(blob, (base64) => device.writeImageSave(base64))
  } catch (error) {
    device.finishImageSave(false)
    throw error
  }
  if (!device.finishImageSave(true)) {
    throw new Error('Unable to save the image')
  }
  const status = await result
  if (status === 'ok') {
    return 'saved'
  }
  if (status === 'cancel') {
    return 'cancelled'
  }
  // timeout / error:xxx 都归为失败，但把原因带出去便于定位
  throw new Error(`Unable to save the image (${status})`)
}
