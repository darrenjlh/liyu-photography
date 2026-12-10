import { createContext, useContext } from 'react'

/** 后台页内视图：案例下载（PDF 生成器）或作品管理（admin） */
export type BackstageView = 'pdf' | 'admin'

/** 由 BackstageShell 提供，PdfApp / AdminApp 头部的 ViewToggle 消费 */
export const BackstageViewContext = createContext<{
  view: BackstageView
  setView: (v: BackstageView) => void
}>({ view: 'pdf', setView: () => {} })

export function useBackstageView() {
  return useContext(BackstageViewContext)
}
