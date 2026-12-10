export type Category = 'architecture' | 'food' | 'tourism' | 'event'

/**
 * 后台可编辑的项目元数据（存 Cloudflare KV，运行时覆盖构建期数据）。
 * 只有这些字段可以在 /admin 里改；图片仍由导入脚本管理。
 */
export interface ProjectMeta {
  /** src/works/ 下的文件夹名，作为唯一标识 */
  folder: string
  title?: string
  titleEn?: string
  category?: Category
  location?: string
  year?: string
  designer?: string
  client?: string
  /** true = 网站与 PDF 里都不显示（不删数据，随时可恢复） */
  hidden?: boolean
}
/** GET /api/works 的返回结构 */
export interface WorksMetaPayload {
  /** null = 后台还没保存过任何修改，直接用构建期数据 */
  projects: ProjectMeta[] | null
  /** 存储未绑定等异常提示（正常为空） */
  error?: string
}

/** Sanity 图片焦点（0–1 的相对坐标） */
export interface Hotspot { x: number; y: number }
/** Sanity 图片裁切（0–1 的相对边距） */
export interface Crop { top: number; bottom: number; left: number; right: number }

export interface Work {
  _id: string
  title: string
  titleEn?: string
  category: Category
  /** 一组图片（第一张为封面） */
  images: string[]
  description?: string
  location?: string
  year?: string
  /** 设计师（文件夹名带 "by xxx" 的照搬进来，显示为 "by xxx"） */
  designer?: string
  /** 合作方/客户（文件夹名带 "for xxx" 的照搬进来，显示为 "for xxx"） */
  client?: string
  featured?: boolean
  /** 封面焦点与裁切，用于 object-position 与裁切 */
  coverHotspot?: Hotspot
  coverCrop?: Crop
}

export interface SiteConfig {
  brand: string
  brandEn: string
  /** 首屏大字名字 */
  heroName: string
  /** 首屏顶部小标签 */
  heroEyebrow: string
  heroSubtitle: string
  aboutParagraphs: string[]
  /** 签约身份/资质 */
  credential?: string
  services: { title: string; titleEn: string; desc: string }[]
  /** 只放邮箱和微信，不放手机号 */
  email: string
  wechat?: string
  location: string
}

/**
 * 首页文案设置 —— 接上 Sanity 后台后，这些字段可在后台改，不用动代码。
 * 未接后台或读取失败时回退到 siteConfig（见 lib/config.ts 的 defaultSettings）。
 */
export interface SiteSettings {
  brand: string
  brandEn: string
  /** 首屏背景图 URL（Sanity CDN 或本地路径） */
  heroImage?: string
  /** PDF 作品集封面图 URL：不填时回退到 heroImage（只影响 PDF，不影响网站首页） */
  pdfCoverImage?: string
  /** 首屏焦点与裁切 */
  heroHotspot?: Hotspot
  heroCrop?: Crop
  heroTitle: string
  heroEyebrow: string
  heroSubtitle: string
  aboutParagraphs: string[]
  credential?: string
  services: { title: string; titleEn: string; desc: string }[]
  email: string
  wechat?: string
  location: string
}
