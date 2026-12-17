import { create } from 'zustand'
import type { ChatCatalog } from '../../../services/api/chatConfig.js'
import { providerToEditable } from './helpers.js'
import type { EditableProvider } from './types.js'

/**
 * 「服务商与模型」的编辑草稿（跨列表页与服务商详情页共享）。
 *
 * 一次设置会话内所有改动都先留在草稿里，回到列表页点「保存全部服务商与模型」
 * 才写回 chatCatalog；删除服务商/模型仍是立即写回（与之前一致）。
 */
type ProviderDraftState = {
  providers: EditableProvider[]
  /** 每次打开设置时按当前 chatCatalog 重建草稿 */
  reset: (catalog: ChatCatalog) => void
  setProviders: (updater: (previous: EditableProvider[]) => EditableProvider[]) => void
}

export const useProviderDraft = create<ProviderDraftState>((set) => ({
  providers: [],
  reset: (catalog) =>
    set({
      providers: catalog.providers.map((provider) => providerToEditable(provider, catalog.models)),
    }),
  setProviders: (updater) => set((state) => ({ providers: updater(state.providers) })),
}))
