import type { ChatModelConfig, ChatProviderConfig } from '../../../services/api/chatConfig.js'
import type { EditableModel, EditableProvider } from './types.js'

let draftSequence = 0
/** 草稿行的 React key：同一次打开设置内唯一即可 */
export const draftKey = (prefix: string) => `${prefix}-${Date.now()}-${++draftSequence}`

export const emptyModel = (): EditableModel => ({
  key: draftKey('new-model'),
  id: '',
  apiModelId: '',
  displayName: '',
  enabled: true,
  supportsThinking: false,
  vision: false,
})

export const modelToEditable = (model: ChatModelConfig): EditableModel => ({
  key: `stored-${model.id}`,
  id: model.id,
  apiModelId: model.apiModelId,
  displayName: model.displayName,
  enabled: model.enabled,
  supportsThinking: model.capabilities.thinking,
  vision: model.capabilities.vision,
  ...(model.contextWindow ? { contextWindow: model.contextWindow } : {}),
  ...(model.maxOutputTokens ? { maxOutputTokens: model.maxOutputTokens } : {}),
})

export const providerToEditable = (
  provider: ChatProviderConfig,
  models: ChatModelConfig[]
): EditableProvider => ({
  key: `stored-${provider.id}`,
  id: provider.id,
  name: provider.name,
  endpoint: provider.endpoint,
  format: provider.format,
  apiKey: provider.apiKey,
  toolProtocol: provider.toolProtocol,
  models: models
    .filter((model) => model.providerId === provider.id)
    .map(modelToEditable),
})

export const emptyProvider = (): EditableProvider => ({
  key: draftKey('new-provider'),
  id: '',
  name: '',
  endpoint: '',
  format: 'chat',
  apiKey: '',
  toolProtocol: 'none',
  models: [emptyModel()],
})
