import { create } from 'zustand'

/** 移动端侧边栏抽屉：顶栏菜单按钮打开，点遮罩、切换会话或开启新对话后关闭 */
export const useMobileSider = create<{
  open: boolean
  /** 侧边栏内容搜索页是否处于打开状态；从搜索结果跳转会话后保留，再开抽屉直接回到搜索结果 */
  searchOpen: boolean
}>(() => ({ open: false, searchOpen: false }))

export const openMobileSider = () => useMobileSider.setState({ open: true })

export const closeMobileSider = () => useMobileSider.setState({ open: false })

export const openDrawerSearch = () => useMobileSider.setState({ open: true, searchOpen: true })

export const closeDrawerSearch = () => useMobileSider.setState({ searchOpen: false })
