import { useEffect } from 'react'
import type { Work } from '@/types'
import { works as localWorks, workWarnings } from '@/data/works'

/**
 * 作品数据来自 src/works/ 图片 + src/data/works.json（本地清单），
 * 不再请求任何外部接口：打开就有、断网也有、没有跨域问题。
 */

export type WorksStatus = 'ready' | 'empty'

interface UseWorksResult {
  works: Work[]
  status: WorksStatus
  /** 清单问题（文件夹名写错、缺条目），开发时在控制台提示，不挡住页面 */
  warnings: string[]
}

export function useWorks(): UseWorksResult {
  useEffect(() => {
    if (!workWarnings.length) return
    // eslint-disable-next-line no-console
    console.warn('[works] 作品清单有问题：\n' + workWarnings.map((w) => ' · ' + w).join('\n'))
  }, [])

  return {
    works: localWorks,
    status: localWorks.length ? 'ready' : 'empty',
    warnings: workWarnings,
  }
}
