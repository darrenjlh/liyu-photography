import type { Crop } from '@/types'

/**
 * 图片地址工具 —— 现在所有作品图都是本地文件（构建时带指纹的地址）。
 * 保留这几个函数是为了让页面组件不用关心图片从哪来，
 * 里面已经没有任何 CDN / 外链逻辑。
 */

/** 本地图原样返回（参数保留是为了兼容现有调用，不再做缩放/裁切） */
export function optimizeImage(url: string | undefined, _width?: number, _crop?: Crop): string {
  return url ?? ''
}

/** 本地图由构建工具处理，不需要 srcset */
export function srcSet(_url?: string, _crop?: Crop): undefined {
  return undefined
}

/** 是否设置了有效裁切框 */
export function hasCrop(crop?: Crop): boolean {
  if (!crop) return false
  return !!(crop.top || crop.bottom || crop.left || crop.right)
}

/** 焦点坐标转 CSS object-position；有裁切框时交给居中 */
export function focalPosition(hotspot?: { x: number; y: number }, crop?: Crop): string | undefined {
  if (!hotspot || hasCrop(crop)) return undefined
  return `${Math.round(hotspot.x * 100)}% ${Math.round(hotspot.y * 100)}%`
}
