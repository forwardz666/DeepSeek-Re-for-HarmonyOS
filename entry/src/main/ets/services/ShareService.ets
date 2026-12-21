import { common } from '@kit.AbilityKit'
import { BusinessError } from '@kit.BasicServicesKit'
import { fileUri, fileIo as fs } from '@kit.CoreFileKit'
import { systemShare } from '@kit.ShareKit'
import { uniformTypeDescriptor as utd } from '@kit.ArkData'
import { BridgeHost } from './BridgeHost'
import { HistoryExportService } from './HistoryExportService'

/**
 * 把刚导出的文件（分享 HTML / 诊断日志等）交给系统分享面板。
 *
 * 导出时文件已经写入公共 Download/DeepSeek Re（用户可见）；这里把同一份文件
 * 复制到应用沙箱 share 目录，用沙箱文件 URI 调 ShareKit：
 * - 沙箱 URI 会由系统临时授权给用户选中的目标应用，微信 / QQ / 华为分享等可直接读取；
 * - 公共下载目录的副本继续保留，方便用户事后在文件管理里找到。
 */
export class ShareService {
  private readonly host: BridgeHost

  constructor(host: BridgeHost) {
    this.host = host
  }

  /** 分享刚保存的导出文件；返回是否已请求系统分享面板 */
  shareExportedFile(rawName: string): boolean {
    const dir = this.host.pickDownloadDir()
    const name = this.host.sanitizeFileName(rawName)
    if (dir === null || name === null) {
      return false
    }
    const source = `${dir}/${HistoryExportService.EXPORT_SUBDIR}/${name}`
    try {
      if (!fs.accessSync(source)) {
        console.warn(`share source missing: ${source}`)
        return false
      }
      const shareDir = `${this.host.context.filesDir}/share`
      if (!this.host.ensureDir(shareDir)) {
        return false
      }
      const target = `${shareDir}/${name}`
      try {
        if (fs.accessSync(target)) {
          fs.unlinkSync(target)
        }
      } catch (err) {
        // 旧文件不存在或删除失败时继续尝试覆盖复制
      }
      fs.copyFileSync(source, target)
      const uri = fileUri.getUriFromPath(target)
      this.showSharePanel(uri, name)
      return true
    } catch (err) {
      console.error(`share exported file failed: ${JSON.stringify(err)}`)
      return false
    }
  }

  private showSharePanel(uri: string, name: string): void {
    const context = this.host.context as common.UIAbilityContext
    const lower = name.toLowerCase()
    const isHtml = lower.endsWith('.html')
    const title = isHtml ? name.substring(0, name.length - 5) : name.replace(/\.[^.]+$/, '')
    const description = isHtml ? 'DeepSeek 对话分享' : 'DeepSeek 开发者诊断日志'
    const show = (typeId: string): Promise<void> => {
      const data = new systemShare.SharedData({
        utd: typeId,
        uri: uri,
        title: title,
        description: description
      })
      const controller = new systemShare.ShareController(data)
      return controller.show(context, {
        previewMode: systemShare.SharePreviewMode.DEFAULT,
        selectionMode: systemShare.SelectionMode.SINGLE
      })
    }
    const primary = isHtml ? utd.UniformDataType.HTML : utd.UniformDataType.PLAIN_TEXT
    show(primary).catch((err: BusinessError) => {
      console.error(`share panel failed: ${JSON.stringify(err)}`)
      // 部分设备或系统版本只认通用文件类型；首选类型被拒时用 FILE 兜底再拉一次
      if (err !== undefined && err !== null && err.code === 1003702001) {
        show(utd.UniformDataType.FILE).catch((fallbackErr: BusinessError) => {
          console.error(`share panel fallback failed: ${JSON.stringify(fallbackErr)}`)
        })
      }
    })
  }
}
