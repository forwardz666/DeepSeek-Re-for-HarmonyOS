import type { ChatApiFormat, ChatModelConfig, ExternalToolProtocol } from '../../../services/api/chatConfig.js'

/** DeepSeek 自定义模型的可编辑字段（能力 + 名称 + 启用） */
export type DeepSeekModelPatch = Partial<ChatModelConfig['capabilities']> &
  Partial<Pick<ChatModelConfig, 'apiModelId' | 'displayName' | 'enabled'>>

/** 「服务商与模型」页里可编辑的模型草稿 */
export type EditableModel = {
  key: string
  id: string
  apiModelId: string
  displayName: string
  enabled: boolean
  supportsThinking: boolean
  vision: boolean
  /** 目录给出的上下文窗口与最大输出（tokens）；手动添加的模型可以没有 */
  contextWindow?: number
  maxOutputTokens?: number
}

/** 「服务商与模型」页里可编辑的服务商草稿 */
export type EditableProvider = {
  key: string
  id: string
  name: string
  endpoint: string
  format: ChatApiFormat
  apiKey: string
  toolProtocol: ExternalToolProtocol
  models: EditableModel[]
}

/** 单个服务商的连接/工具调用测试状态 */
export type ProviderTestState = {
  busy: boolean
  status?: { error: boolean; text: string }
  candidates: string[]
  toolBusy?: boolean
  toolStatus?: { error: boolean; text: string }
}
