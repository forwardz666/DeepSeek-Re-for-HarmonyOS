import type { TranslationMessage } from '../../i18n/index.js'
import type { ApiErrorKind } from '../api/client.js'
import type {
  ChatModel,
  MessageUsage,
  ServerToolBlock,
  StopDetails,
  StopReason,
  TextCitation,
  WebSearchApiResult,
} from '../api/types.js'
import type { UploadedImage } from '../imageUpload.js'

/**
 * 消息附件。id 是本地标识（IndexedDB files 表的主键，原件按它存储，所有引用同一 id 的消息共用一份），
 * 导入的附件沿用导出产物里的文件 ID；本地没有原件的附件只展示文件名，不进入请求。
 * serverId 是 Files API 返回的 file_id，导入的数据或尚未上传成功的文件为 null，发送前补传。
 */
export type FileAttachment = {
  id: string
  serverId: string | null
  /** 当前 file_id 对应的上传尺寸和转码状态，旧记录可能没有。 */
  serverImage?: UploadedImage
  /** 当前 serverId 对应的上传图片已确认符合长边限制。旧记录缺少此字段。 */
  imageSizeChecked?: boolean
  name: string
  size: number
  /** 附件类别；导入时沿用归档的 is_image，不由 MIME 识别结果决定。 */
  isImage: boolean
  /** 具体 MIME；导入时没有原件或无法识别的为空字符串，不影响图片身份。 */
  mimeType: string
  /** 外部接口 PDF 经 DeepSeek Files API 解析后的 file_id；仅 PDF 使用。 */
  deepseekDocumentFileId?: string
}

/** 本地消息的分支关系；字段缺省时按线性消息列表处理。 */
type MessageBranch = {
  parentId?: string | null
  /** 当前选中的下一条消息；切换版本时保留每条分支原有的选择。 */
  selectedChildId?: string
}

export type UserMessage = MessageBranch & {
  id: string
  role: 'user'
  content: string
  files: FileAttachment[]
  createdAt: number
}

/** 思考块：thinking_delta 累积，签名随 signature_delta 到达；历史轮次的思考服务端会丢弃，不回传 */
export type ThinkingPart = {
  type: 'thinking'
  thinking: string
  signature?: string
  /** content_block_start 的时间；没有事件时间的历史块缺省 */
  startedAt?: number
  /** content_block_stop（或回复结束）的时间 */
  endedAt?: number
  /** 仅有耗时、没有事件时间时保存秒数。 */
  elapsedSeconds?: number
}

/** 文本块：text_delta 累积，citations_delta 追加引用 */
export type TextPart = {
  type: 'text'
  text: string
  citations?: TextCitation[]
  /** 服务端提示文案，仅用于展示，不作为模型回答参与上下文或续写。 */
  isTemplate?: boolean
}

/** 服务端工具调用与结果块按协议原样保存；历史请求只回传 read_link 调用与结果 */
export type ReplyBlock = ThinkingPart | TextPart | ServerToolBlock

/**
 * pending：已发出请求，还没收到事件；streaming：正在接收；
 * done：收到 message_stop；stopped：用户停止或页面关闭；error：请求或流出错
 */
export type ReplyStatus = 'pending' | 'streaming' | 'done' | 'stopped' | 'error'

/** 外部聊天接口中 PDF 的解析状态；第一版只支持文字型 PDF。 */
export type PdfDocumentState = {
  status: 'validating' | 'parsing' | 'extracting' | 'ready' | 'error'
  fileName: string
  pageCount?: number
  error?: string
}

/** 外部聊天接口由 App 侧调用 DeepSeek Search API 时的搜索快照。 */
export type ExternalSearchState = {
  status: 'searching' | 'done' | 'error'
  query: string
  results: WebSearchApiResult[]
  error?: string
}

/** 单条回答的任务耗时与用量统计（回答结束后显示在消息底部） */
export type ReplyMetrics = {
  /** 本轮任务开始（发送/重新生成/续写开始）时间 */
  startedAt: number
  /** 首次收到模型输出的时间 */
  firstTokenAt?: number
  /** 本轮任务结束时间 */
  finishedAt?: number
  /** 本轮累计输入（含缓存）+ 输出 tokens；多轮工具/自动续写会累加 */
  totalTokens?: number
  /** 本轮累计输出 tokens（用于估算生成速度） */
  outputTokens?: number
  /** tokens 为按字符数估算（服务商未报告用量） */
  estimated?: boolean
}

export type AssistantMessage = MessageBranch & {
  id: string
  role: 'assistant'
  createdAt: number
  /** 本条回答实际使用的服务商 ID；旧消息没有该字段时按 DeepSeek 处理。 */
  providerId?: string
  /** 服务商类型；新增外部 Provider 后不能再用 `external` 这个字符串判断。 */
  providerKind?: 'deepseek' | 'external'
  /** 发送时的服务商显示名快照，避免之后改名污染历史。 */
  providerName?: string
  /** 稳定的模型目录 ID；旧消息可能没有。 */
  modelId?: string
  /** 未记录模型时为 null，续写使用当前默认模型。 */
  model: ChatModel | null
  /** 发送时的模型显示名快照。 */
  modelName?: string
  /** 请求时是否开启深度思考 */
  thinking?: boolean
  /** 请求时是否开启联网搜索；外部接口下表示由 App 调用 DeepSeek Search API。 */
  search?: boolean
  /** 外部接口的联网搜索状态与结果；DeepSeek 官方接口继续使用 ServerToolBlock。 */
  externalSearch?: ExternalSearchState
  /** 外部接口 PDF 的本地校验/DeepSeek 解析/证据提取状态。 */
  pdfDocument?: PdfDocumentState
  /** 本轮请求的系统信息快照；各回答版本独立保存，续写沿用。历史消息中缺省的快照保持为空。 */
  latestReminder?: string
  /** 是否允许作为续写前缀；仍需满足回复状态与内容限制。 */
  prefix: boolean
  status: ReplyStatus
  /** 可识别的内容块按接收顺序排列；续写产生的块追加在已有块之后 */
  blocks: ReplyBlock[]
  stopReason?: StopReason
  stopDetails?: StopDetails
  /** 流在没有结束标记时断开：保留已收到的内容，但回答可能不完整 */
  incomplete?: boolean
  /** 本轮任务耗时与 token 统计；旧消息可能没有 */
  metrics?: ReplyMetrics
  /** 最近一次请求的用量，续写后更新 */
  usage?: MessageUsage
  error?: {
    /** upload：发送前补传附件失败，请求没有发出 */
    kind: ApiErrorKind | 'upload'
    message: string
    status?: number
    localMessage?: TranslationMessage
    /** 仅 upload：重新上传是否可能成功（网络、限流、服务端繁忙）；过大、格式不支持为 false */
    retryable?: boolean
  }
}

export type Message = UserMessage | AssistantMessage

export type ContextCheckpoint = {
  replyId: string
  summary: string
  /** 该轮原文未压完时，记录下一段在摘要材料中的字符位置。 */
  offset?: number
}

export type Session = {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  /** 包含所有分支的消息，按创建顺序存储。 */
  messages: Message[]
  /** undefined 表示线性消息列表；null 表示空会话。 */
  rootMessageId?: string | null
  contextCheckpoints?: ContextCheckpoint[]
  /**
   * 本会话使用的服务商与模型稳定 ID。两者都缺省时按 DeepSeek 处理。
   * 只存 id，不存完整配置：改了 Provider 的名称或 Key 不影响已有会话。
   */
  providerId?: string
  modelId?: string
}

/** 会话列表元数据；消息只在打开会话时加载。 */
export type SessionSummary = Pick<Session, 'id' | 'title' | 'createdAt' | 'updatedAt'>

/** 显式提取字段，避免将完整会话的消息带进列表。 */
export const toSessionSummary = (session: SessionSummary): SessionSummary => ({
  id: session.id,
  title: session.title,
  createdAt: session.createdAt,
  updatedAt: session.updatedAt,
})
