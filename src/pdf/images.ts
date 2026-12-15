/**
 * 图片预处理 —— 决定"原样嵌入"还是"解码一次"。
 *
 * 规则（用户定的）：
 * - 源图是 JPEG、EXIF 方向正常、且长边 ≤ 目标 → **原字节直接进 PDF，零重编码**；
 * - 其余情况（PNG / HEIC / 超大图 / 带 EXIF 旋转）→ 解码 → 缩放 → 编码**一次**。
 *
 * 质量档只描述照片，跟页面 DPI 无关：
 *   微信版 长边 1300 / q80  ；高清版 长边 2400 / q88
 */

export type Quality = 'wechat' | 'high'

export const TIERS: Record<Quality, { long: number; q: number; label: string }> = {
  wechat: { long: 1300, q: 0.8, label: '微信版' },
  high: { long: 2400, q: 0.88, label: '高清版' },
}

export interface PreparedImage {
  dataUrl: string
  fmt: 'JPEG' | 'PNG'
  /** 像素宽高（已应用 EXIF 方向） */
  w: number
  h: number
  /** 嵌入体积（字节，base64 前的原始大小估算） */
  bytes: number
  /** 是否做过解码/重编码 */
  reencoded: boolean
}

export interface ImageSource {
  url?: string
  /** 多档地址（"地址 400w, 地址 1600w, …"）：下载时按质量档选合适尺寸，
   *  避免为了微信版 1300px 去下载 3000px 原图（几 MB × 几十张会卡死） */
  srcset?: string
  file?: File
  /** 出错时用于提示的标题 */
  title: string
}

/**
 * 从 srcset 里挑出「不小于 needW 的最小一档」，没有就返回最大的一档。
 * 微信版 needW=1600、高清版 needW=2400；都取不到时回退原图 url。
 */
export function pickFromSrcset(srcset: string | undefined, needW: number): string | undefined {
  if (!srcset) return undefined
  const entries = srcset.split(',').map((seg) => {
    const parts = seg.trim().split(/\s+/)
    return { url: parts[0], w: parseInt(parts[1] ?? '0', 10) }
  }).filter((e) => e.url && Number.isFinite(e.w) && e.w > 0)
  if (!entries.length) return undefined
  const enough = entries.filter((e) => e.w >= needW).sort((a, b) => a.w - b.w)
  if (enough.length) return enough[0].url
  return entries.sort((a, b) => b.w - a.w)[0].url
}

/* ------------------------------------------------------------------ */
/* JPEG 结构解析（判断能否零重编码）                                    */
/* ------------------------------------------------------------------ */

/** 读 EXIF 方向标签（1 = 正常）。不是 JPEG / 无 EXIF 一律返回 1 */
function exifOrientation(buf: ArrayBuffer): number {
  const v = new DataView(buf)
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return 1
  let off = 2
  while (off + 4 < v.byteLength) {
    if (v.getUint8(off) !== 0xff) break
    const marker = v.getUint8(off + 1)
    if (marker === 0xda) break // 到图像数据了，后面不会再有 EXIF
    const size = v.getUint16(off + 2)
    if (size < 2) break
    if (marker === 0xe1 && off + 10 < v.byteLength) {
      const start = off + 4
      // "Exif\0\0"
      if (v.getUint32(start) === 0x45786966) {
        const tiff = start + 6
        if (tiff + 8 < v.byteLength) {
          const little = v.getUint16(tiff) === 0x4949
          const rel = little ? v.getUint32(tiff + 4, true) : v.getUint32(tiff + 4)
          const ifd = tiff + rel
          if (ifd + 2 < v.byteLength) {
            const count = little ? v.getUint16(ifd, true) : v.getUint16(ifd)
            for (let i = 0; i < count; i++) {
              const e = ifd + 2 + i * 12
              if (e + 12 > v.byteLength) break
              const tag = little ? v.getUint16(e, true) : v.getUint16(e)
              if (tag === 0x0112) {
                const val = little ? v.getUint16(e + 8, true) : v.getUint16(e + 8)
                return val >= 1 && val <= 8 ? val : 1
              }
            }
          }
        }
      }
    }
    off += 2 + size
  }
  return 1
}

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */

/** 读 JPEG 的实际像素宽高（SOF 段）。读不到就不允许走原始字节嵌入。 */
function jpegSize(buf: ArrayBuffer): { w: number; h: number } | null {
  const v = new DataView(buf)
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null
  let off = 2
  while (off + 9 < v.byteLength) {
    if (v.getUint8(off) !== 0xff) {
      off += 1
      continue
    }
    const marker = v.getUint8(off + 1)
    if (marker === 0xda || marker === 0xd9) break
    // 无长度的标记：TEM / RST
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      off += 2
      continue
    }
    const size = v.getUint16(off + 2)
    if (size < 2) break
    // SOF0–SOF15（排除 DHT/JPG/DAC）
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const h = v.getUint16(off + 5)
      const w = v.getUint16(off + 7)
      if (!w || !h) return null
      return { w, h }
    }
    off += 2 + size
  }
  return null
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result))
    fr.onerror = () => reject(new Error('图片读取失败'))
    fr.readAsDataURL(blob)
  })
}

async function bitmapOf(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' })
  } catch {
    try {
      return await createImageBitmap(blob)
    } catch {
      throw new Error('浏览器无法解码这张图（可能是 HEIC，请先转成 JPG / PNG）')
    }
  }
}

/** base64 dataURL 的实际字节数 */
function dataUrlBytes(dataUrl: string): number {
  const i = dataUrl.indexOf(',')
  if (i < 0) return 0
  const b64 = dataUrl.slice(i + 1)
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
  return Math.floor((b64.length * 3) / 4) - pad
}

/* ------------------------------------------------------------------ */
/* 主流程                                                              */
/* ------------------------------------------------------------------ */

export async function prepareImage(
  src: ImageSource,
  quality: Quality
): Promise<PreparedImage> {
  const tier = TIERS[quality]

  // 微信版按 1600w、高清版按 2400w 取档：既够目标长边，又不下载 3000px 原图
  const wantW = tier.long <= 1300 ? 1600 : 2400
  const fetchUrl = pickFromSrcset(src.srcset, wantW) ?? src.url

  let blob: Blob
  if (src.file) {
    blob = src.file
  } else if (fetchUrl) {
    const res = await fetch(fetchUrl)
    if (!res.ok) throw new Error(`《${src.title}》图片下载失败（${res.status}）`)
    blob = await res.blob()
  } else {
    throw new Error(`《${src.title}》没有图片地址`)
  }

  const type = (blob.type || '').toLowerCase()
  if (type.includes('heic') || type.includes('heif')) {
    throw new Error(`《${src.title}》是 HEIC 格式，浏览器不支持，请先转成 JPG / PNG`)
  }

  const buf = await blob.arrayBuffer()
  const bmp = await bitmapOf(new Blob([buf], { type }))
  const w = bmp.width
  const h = bmp.height
  const longEdge = Math.max(w, h)

  // 能不能原样嵌入：JPEG + EXIF 方向正常 + JPEG 头像素宽高与解码结果一致 + 长边不超目标
  const orient = type.includes('jpeg') || type.includes('jpg') ? exifOrientation(buf) : 1
  const rawSize = type.includes('jpeg') && orient === 1 ? jpegSize(buf) : null
  const canRawEmbed =
    !!rawSize && rawSize.w === w && rawSize.h === h && longEdge <= tier.long

  if (canRawEmbed) {
    const dataUrl = await blobToDataUrl(new Blob([buf], { type }))
    bmp.close()
    return { dataUrl, fmt: 'JPEG', w, h, bytes: blob.size, reencoded: false }
  }

  // 需要重编码：等比缩到目标长边（只缩不放）
  const scale = Math.min(1, tier.long / longEdge)
  const tw = Math.max(1, Math.round(w * scale))
  const th = Math.max(1, Math.round(h * scale))
  const canvas = document.createElement('canvas')
  canvas.width = tw
  canvas.height = th
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前浏览器不支持 Canvas')
  // PNG 透明区铺白，否则会在 PDF 里变成黑块
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, tw, th)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bmp, 0, 0, tw, th)
  bmp.close()

  const dataUrl = canvas.toDataURL('image/jpeg', tier.q)
  canvas.width = 0
  canvas.height = 0
  return {
    dataUrl,
    fmt: 'JPEG',
    w: tw,
    h: th,
    bytes: dataUrlBytes(dataUrl),
    reencoded: true,
  }
}
