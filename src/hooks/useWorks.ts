import { useEffect, useState } from 'react'
import type { ProjectMeta, Work, WorksMetaPayload } from '@/types'
import { works as localWorks, workWarnings } from '@/data/works'

/**
 * 作品数据的唯一出口：构建期数据（立即渲染，无白屏）+ 后台运行时覆盖。
 *
 * 大白话：页面先用"出厂设置"渲染；随后悄悄请求 /api/works，
 * 如果 /admin 后台保存过修改（改名、换分类、调顺序、隐藏），
 * 就把出厂设置按后台的清单重新排一遍——两个页面（网站、PDF）共用。
 */

export type WorksStatus = 'ready' | 'empty'

interface UseWorksResult {
  works: Work[]
  status: WorksStatus
  /** 清单问题（文件夹名写错、缺条目），开发时在控制台提示，不挡住页面 */
  warnings: string[]
}

const VALID_CATEGORIES = new Set(['architecture', 'food', 'tourism', 'event'])

/**
 * 按后台清单（ProjectMeta[]）重排构建期数据：
 * · 顺序以后台为准；title/location/year/client/category 有值就覆盖
 * · hidden = true 的项目不显示
 * · 后台清单里没有、但构建里有的新项目（如刚导入的），追加到末尾兜底，不让照片静默消失
 */
export function applyMetaOverride(baked: Work[], meta: ProjectMeta[] | null | undefined): Work[] {
  if (!meta?.length) return baked
  const byFolder = new Map(baked.map((w) => [w._id, w]))
  const out: Work[] = []
  const seen = new Set<string>()
  for (const p of meta) {
    const w = byFolder.get(p.folder)
    if (!w) continue // 后台清单比构建新（含已删项目）：跳过
    seen.add(p.folder)
    if (p.hidden) continue

    /** 项目内图片顺序/隐藏：以源文件名为稳定键，跨重新构建也有效（srcset 跟着图片走） */
    let images = w.images
    let srcsets = w.srcsets
    const files = w._files ?? []
    if ((p.imageOrder?.length || p.hiddenImages?.length) && files.length === w.images.length) {
      let pairs = w.images.map((url, i) => ({ url, file: files[i], srcset: w.srcsets?.[i] }))
      if (p.imageOrder?.length) {
        const byFile = new Map(pairs.map((pair) => [pair.file, pair]))
        const ordered = p.imageOrder.map((f) => byFile.get(f)).filter(Boolean) as typeof pairs
        const orderSet = new Set(p.imageOrder)
        const rest = pairs.filter((pair) => !orderSet.has(pair.file)) // 新增图兜底：排到末尾
        pairs = [...ordered, ...rest]
      }
      if (p.hiddenImages?.length) {
        const hiddenSet = new Set(p.hiddenImages)
        pairs = pairs.filter((pair) => !hiddenSet.has(pair.file))
      }
      if (pairs.length) {
        images = pairs.map((pair) => pair.url)
        srcsets = w.srcsets ? pairs.map((pair) => pair.srcset) : undefined
      }
    }

    out.push({
      ...w,
      images,
      srcsets,
      title: p.title?.trim() || w.title,
      titleEn: p.titleEn?.trim() || w.titleEn,
      category: p.category && VALID_CATEGORIES.has(p.category) ? p.category : w.category,
      location: p.location?.trim() || undefined,
      year: p.year?.trim() || undefined,
      designer: p.designer?.trim() || undefined,
      client: p.client?.trim() || undefined,
      description: p.description?.trim() || w.description,
    })
  }
  for (const w of baked) if (!seen.has(w._id)) out.push(w)
  return out
}

export function useWorks(): UseWorksResult {
  const [override, setOverride] = useState<ProjectMeta[] | null>(null)

  useEffect(() => {
    if (!workWarnings.length) return
    // eslint-disable-next-line no-console
    console.warn('[works] 作品清单有问题：\n' + workWarnings.map((w) => ' · ' + w).join('\n'))
  }, [])

  useEffect(() => {
    let alive = true
    fetch('/api/works', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: WorksMetaPayload | null) => {
        if (alive && data?.projects) setOverride(data.projects)
      })
      .catch(() => {
        /* 网络异常时保持构建期数据，不打扰访客 */
      })
    return () => {
      alive = false
    }
  }, [])

  const works = applyMetaOverride(localWorks, override)

  return {
    works,
    status: works.length ? 'ready' : 'empty',
    warnings: workWarnings,
  }
}
