/** 移动端设置页的页面 id（root 为设置首页） */
export type SettingsPage =
  | 'root'
  | 'account'
  | 'providers'
  | 'provider'
  | 'usage'
  | 'display'
  | 'voice'
  | 'data'
  | 'export'
  | 'diag'
  | 'agreements'

/** 返回键 / 返回按钮回到的上一级页面 */
export const parentPage: Record<SettingsPage, SettingsPage | null> = {
  root: null,
  account: 'root',
  providers: 'root',
  provider: 'providers',
  usage: 'root',
  display: 'root',
  voice: 'root',
  data: 'root',
  export: 'data',
  diag: 'root',
  agreements: 'root',
}
