import { useMemo } from 'react'
import type { SiteSettings } from '@/types'
import { defaultSettings } from '@/lib/config'

/**
 * 首页文案：现在只有一份来源 —— src/lib/config.ts（siteConfig）。
 * 想改名字、简介、服务项、邮箱微信，直接改那个文件。
 *
 * 保留这个 hook（而不是让组件直接读 siteConfig）是为了以后换数据源时
 * 只改这里一处，页面组件不用动。
 */
export function useSiteSettings(): SiteSettings {
  return useMemo(() => defaultSettings(), [])
}
