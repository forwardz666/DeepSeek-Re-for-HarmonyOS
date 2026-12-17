import { CHAT_API_PATHS, type ChatApiFormat } from '../api/chatConfig.js'
import type { CatalogProvider } from './catalog.js'

/**
 * models.dev 供应商导入规则（参考 kimi-code 的 resolveModelsDevImport）：
 * - 用 npm 包名 / id / 名称推断协议；Bedrock、Cohere 是专有 SDK，直接拒绝
 * - 目录没提供端点（或端点带 ${...} 占位）时需要用户填 base URL
 * - 只支持本 App 实现的三种协议：OpenAI Chat / OpenAI Responses / Anthropic Messages
 */

export type ProviderImportInference =
  | { ok: true; format: ChatApiFormat; guessed: boolean }
  | { ok: false; reason: 'proprietary-sdk' | 'unsupported-protocol' }

export const inferProviderImport = (provider: CatalogProvider): ProviderImportInference => {
  const hint = `${provider.npm} ${provider.id} ${provider.name}`.toLowerCase()
  if (hint.includes('bedrock') || hint.includes('cohere')) {
    return { ok: false, reason: 'proprietary-sdk' }
  }
  if (hint.includes('vertex') || hint.includes('google') || hint.includes('gemini')) {
    return { ok: false, reason: 'unsupported-protocol' }
  }
  if (hint.includes('anthropic') || hint.includes('claude')) {
    return { ok: true, format: 'messages', guessed: false }
  }
  if (hint.includes('openai')) {
    return { ok: true, format: 'chat', guessed: false }
  }
  return { ok: true, format: 'chat', guessed: true }
}

/** 目录给的默认 base URL；空串或带 ${ 占位符时视为没有端点，需要用户填 */
export const catalogBaseUrl = (provider: CatalogProvider): string => {
  const api = provider.api.trim()
  if (!api || api.includes('${')) {
    return ''
  }
  return api
}

/**
 * 把 base URL 补成完整的接口地址（与 chatConfig.resolveChatEndpoint 的规则一致）：
 * - 已带 /chat/completions、/responses、/messages 的地址原样保留
 * - 以 /v1、/v4 这类版本段结尾的 base，追加对应协议路径
 * - Anthropic Messages 的 base（没有版本段时）追加 /v1/messages
 */
export const buildEndpointFromBase = (base: string, format: ChatApiFormat): string => {
  const trimmed = base.trim()
  if (!trimmed) {
    return ''
  }
  try {
    const url = new URL(trimmed)
    const path = url.pathname.replace(/\/+$/, '')
    if (/\/(?:chat\/completions|responses|messages)$/i.test(path)) {
      return url.toString()
    }
    if (/\/v\d+$/i.test(path)) {
      url.pathname = `${path}${CHAT_API_PATHS[format]}`
      return url.toString()
    }
    url.pathname = format === 'messages' ? `${path}/v1/messages` : `${path}${CHAT_API_PATHS[format]}`
    return url.toString()
  } catch {
    return trimmed
  }
}
