import type { Category, Work } from '@/types'
import manifest from './works.json'

/**
 * 作品清单 —— 全站唯一的数据源。
 * 网站首页/作品区、PDF 生成器都从这里读，改一次两边同时生效。
 *
 * 项目元数据（中文名、分类、地点…）在同目录的 works.json 里，
 * 这里是纯 TS 胶水：把 JSON 和 src/works/ 里的照片对起来。
 * JSON 是纯数据，本地管理页和导入脚本都能安全地写它，不用改源码。
 */

export interface WorkMeta {
  /** src/works/ 下的文件夹名，必须完全一致（区分大小写） */
  folder: string
  /** 中文项目名 */
  title: string
  titleEn?: string
  /** architecture 建筑空间 / food 美食静物 / landscape 风光 / event 活动 */
  category: Category
  description?: string
  location?: string
  year?: string
  /** 设计师（by）/ 合作方（for） */
  designer?: string
  client?: string
  featured?: boolean
}

/** 兼容旧调用名（文档里可能还写着 workFolders） */
export type WorkFolderMeta = WorkMeta

const projects = (manifest as { projects: WorkMeta[] }).projects ?? []

export const workFolders: WorkMeta[] = projects

/**
 * 图片由构建工具自动登记：文件夹一放图就出现在网站和 PDF 里，不用手写路径。
 * eager + ?url：只拿地址、不打包图片内容；上线后带文件指纹，换图不会被旧缓存挡住。
 */
const IMAGE_FILES = import.meta.glob(
  '/src/works/*/*.{jpg,jpeg,png,webp,avif,JPG,JPEG,PNG,WEBP,AVIF}',
  { eager: true, query: '?url', import: 'default' }
) as Record<string, string>

/** 文件名按“数字优先”排序：1.jpg → 2.jpg → 10.jpg */
function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' })
}

interface Built {
  works: Work[]
  warnings: string[]
}

/** 构建期脚本（gen-webp.mjs）按 `<名>-{400,640,960,1600,2400}.webp` 生成变体 */
const VARIANT_RE = /-(400|640|960|1600|2400)\.webp$/i

function build(): Built {
  const warnings: string[] = []
  const byFolder = new Map<string, { file: string; url: string }[]>()

  for (const [path, url] of Object.entries(IMAGE_FILES)) {
    const m = /^\/src\/works\/([^/]+)\/([^/]+)$/.exec(path)
    if (!m) continue
    const [, folder, file] = m
    const list = byFolder.get(folder) ?? []
    list.push({ file, url })
    byFolder.set(folder, list)
  }

  const works: Work[] = []
  const claimed = new Set<string>()

  // JSON 里的顺序即网站/PDF 里的项目顺序
  for (const meta of projects) {
    const list = byFolder.get(meta.folder)
    if (!list?.length) {
      warnings.push(`「${meta.folder}」在清单里，但 src/works/${meta.folder}/ 里没有图片（文件夹名可能写错）`)
      continue
    }
    claimed.add(meta.folder)
    const all = [...list].sort((a, b) => naturalCompare(a.file, b.file))
    // 主图 = 非 WebP 变体文件（WebP 只作为 srcset 档位，不当独立图片）
    const primaries = all.filter((e) => !/\.webp$/i.test(e.file))
    const variantByFile = new Map(all.filter((e) => VARIANT_RE.test(e.file)).map((e) => [e.file, e.url] as const))
    const images: string[] = []
    const srcsets: (string | undefined)[] = []
    for (const p of primaries) {
      images.push(p.url)
      const stem = p.file.replace(/\.(jpe?g|png|avif)$/i, '')
      // 有任一 webp 档就用 srcset；不再挂 3000w 原图尾档（浏览器最多取 2400w webp，省流量）
      const variants = [
        [400, variantByFile.get(`${stem}-400.webp`)],
        [640, variantByFile.get(`${stem}-640.webp`)],
        [960, variantByFile.get(`${stem}-960.webp`)],
        [1600, variantByFile.get(`${stem}-1600.webp`)],
        [2400, variantByFile.get(`${stem}-2400.webp`)],
      ] as const
      const hasVariant = variants.some(([, url]) => url)
      srcsets.push(
        hasVariant
          ? variants.filter(([, url]) => url).map(([w, url]) => `${url} ${w}w`).join(', ')
          : undefined
      )
    }
    works.push({
      _id: meta.folder,
      title: meta.title?.trim() || meta.folder,
      titleEn: meta.titleEn?.trim() || undefined,
      category: meta.category,
      images,
      srcsets,
      _files: primaries.map((p) => p.file),
      description: meta.description?.trim() || undefined,
      location: meta.location?.trim() || undefined,
      year: meta.year?.trim() || undefined,
      designer: meta.designer?.trim() || undefined,
      client: meta.client?.trim() || undefined,
      featured: meta.featured,
    })
  }

  // 有图但没写进 JSON：照样显示，不让照片静默消失
  for (const [folder, list] of byFolder) {
    if (claimed.has(folder)) continue
    const primaries = list.filter((e) => !/\.webp$/i.test(e.file))
    if (!primaries.length) continue
    warnings.push(
      `「${folder}」有 ${primaries.length} 张图，但 works.json 里没有条目：已临时用文件夹名显示（缺分类，会归到建筑空间），建议补上`
    )
    works.push({
      _id: folder,
      title: folder,
      category: 'architecture',
      images: primaries.map((p) => p.url),
      _files: primaries.map((p) => p.file),
    })
  }

  return { works, warnings }
}

const built = build()

export const works: Work[] = built.works

/** 清单问题（文件夹名写错、缺条目、没图）。不挡住网站，只在控制台和校验脚本里报。 */
export const workWarnings: string[] = built.warnings
