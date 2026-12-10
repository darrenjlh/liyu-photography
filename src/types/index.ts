export type Category = 'architecture' | 'food' | 'tourism' | 'landscape' | 'event'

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
  /** 合作方 */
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
