import { createContext, useContext } from 'react'
import type { SiteSettings } from '@/types'
import { defaultSettings } from '@/lib/config'

/** 首页文案上下文：App 顶层加载一次，各区块读取；默认值为本地回退 */
export const SiteSettingsContext = createContext<SiteSettings>(defaultSettings())

export function useSettings(): SiteSettings {
  return useContext(SiteSettingsContext)
}
