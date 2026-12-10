/**
 * Canvas 文字渲染工具 —— PDF 里所有文字都靠它。
 *
 * 为什么不用 jsPDF 写文字：jsPDF 内置字体只有 Latin，画中文会乱码；
 * 要中文就得往包里塞几 MB 字体文件。这里的做法是**把文字画在透明 canvas 上再当图贴进 PDF**，
 * 中文完美、字体随意、字距行高完全可控。代价：PDF 里文字不可选中。
 *
 * 关键设计（经实测确认）：
 * - **文字层固定 300 DPI**。照片是独立嵌入的，页面没有"整页栅格"这回事，
 *   所以照片清晰度和文字清晰度是两件独立的事，不会互相拖累。
 * - 照片本身**不经过 canvas**，直接把原始 JPEG 字节塞进 PDF（DCTDecode 零重压缩）。
 */

/** 文字/线条渲染精度：300 DPI（A4 = 2480×3508），保证手机上放大也不糊 */
const DPI = 300
const PX_PER_MM = DPI / 25.4

/** mm → 画布像素 */
export const px = (mm: number) => mm * PX_PER_MM

/** 西文用 Inter（已本地托管），中文自动回退系统苹方 */
export const SANS = '"Inter Local", "PingFang SC", "Hiragino Sans GB", sans-serif'

export interface CanvasPage {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
}

/** 新建一张以 mm 为逻辑尺寸的画布；所有绘制坐标都用 mm 传入 */
export function createPage(widthMm: number, heightMm: number, bg = '#ffffff'): CanvasPage {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(px(widthMm)))
  canvas.height = Math.max(1, Math.round(px(heightMm)))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前浏览器不支持 Canvas，无法生成 PDF')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.textBaseline = 'alphabetic'
  return { canvas, ctx }
}

/** 设置字体：字号以 mm 传入 */
export function setFont(
  ctx: CanvasRenderingContext2D,
  sizeMm: number,
  weight: 400 | 500 | 600 | 700 = 400,
  family = SANS
) {
  ctx.font = `${weight} ${px(sizeMm).toFixed(2)}px ${family}`
}

/** 取当前字号的 1em 对应多少 mm（给字距用） */
function emMm(ctx: CanvasRenderingContext2D): number {
  return Number(ctx.font.match(/([\d.]+)px/)?.[1] ?? 0) / PX_PER_MM
}

/** 居右对齐时返回起始 x（mm） */
export function alignRight(ctx: CanvasRenderingContext2D, text: string, rightMm: number) {
  return rightMm - ctx.measureText(text).width / PX_PER_MM
}

/** 居中时返回起始 x（mm） */
export function alignCenter(ctx: CanvasRenderingContext2D, text: string, centerMm: number) {
  return centerMm - ctx.measureText(text).width / PX_PER_MM / 2
}

/**
 * 带字距的文字。canvas 的 letterSpacing 兼容性不稳，这里逐字绘制。
 * tracking 单位是 em。
 */
export function drawTracked(
  ctx: CanvasRenderingContext2D,
  text: string,
  xMm: number,
  yMm: number,
  trackingEm = 0.2
) {
  const em = emMm(ctx)
  let x = xMm
  for (const ch of Array.from(text)) {
    ctx.fillText(ch, px(x), px(yMm))
    x += ctx.measureText(ch).width / PX_PER_MM + em * trackingEm
  }
}

/** 缩字号直到塞进指定宽度，返回最终字号（mm） */
export function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  startMm: number,
  maxWidthMm: number,
  weight: 400 | 500 | 600 | 700 = 500
) {
  let size = startMm
  setFont(ctx, size, weight)
  while (ctx.measureText(text).width > px(maxWidthMm) && size > 4) {
    size -= 0.5
    setFont(ctx, size, weight)
  }
  return size
}

/** 行首禁则：这些标点不能出现在行首（避头） */
const NO_LINE_START = /^[，。、；：？！）》」』】〉〉,.!?;:)\]}]/
/** 行尾禁则：这些标点不能出现在行尾（避尾） */
const NO_LINE_END = /[（《「『【〈(\[{]$/

/**
 * 中英混排断行：中文逐字可断，英文按单词断，超长英文串再退化为逐字硬切。
 * 断完再做一遍"禁则修正"：避头标点不落行首（借上一行末字），避尾标点不落行尾。
 */
export function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidthMm: number
): string[] {
  const max = px(maxWidthMm)
  const tokens = text.match(/[A-Za-z0-9@._%+\-/&'’"()]+|\s+|[\s\S]/g) ?? []
  const lines: string[] = []
  let line = ''

  for (const tk of tokens) {
    if (!line && /^\s+$/.test(tk)) continue
    const test = line + tk
    if (ctx.measureText(test).width <= max) {
      line = test
      continue
    }
    if (!line) {
      let chunk = ''
      for (const ch of tk) {
        if (chunk && ctx.measureText(chunk + ch).width > max) {
          lines.push(chunk)
          chunk = ch
        } else {
          chunk += ch
        }
      }
      line = chunk
      continue
    }
    lines.push(line.replace(/\s+$/, ''))
    line = /^\s+$/.test(tk) ? '' : tk
  }
  if (line.trim()) lines.push(line.replace(/\s+$/, ''))

  // 禁则修正：逐行检查，避头/避尾标点各借一个字，保证标点不落在行首/行尾。
  for (let i = 1; i < lines.length; i++) {
    if (NO_LINE_START.test(lines[i])) {
      const prev = Array.from(lines[i - 1])
      if (prev.length) lines[i] = prev.pop()! + lines[i]
      lines[i - 1] = prev.join('')
    }
  }
  for (let i = 0; i < lines.length - 1; i++) {
    if (NO_LINE_END.test(lines[i])) {
      const next = Array.from(lines[i + 1])
      if (next.length) {
        lines[i] += next.shift()!
        lines[i + 1] = next.join('')
      }
    }
  }
  return lines.filter((l) => l.length > 0)
}

/**
 * 逐行两端对齐绘制：中文按字、英文按词分配字间距，把一行撑满 maxWidthMm；
 * 最后一行不撑（按惯例左对齐）。
 */
export function drawJustifiedLines(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  xMm: number,
  yMm: number,
  maxWidthMm: number,
  lineHeightMm: number
): number {
  const max = px(maxWidthMm)
  let y = yMm
  lines.forEach((ln, li) => {
    const last = li === lines.length - 1
    const tokens = ln.match(/[A-Za-z0-9@._%+\-/&'’"()]+|\s+|[\s\S]/g) ?? []
    const natural = ctx.measureText(ln).width
    const gaps = Math.max(1, tokens.length - 1)
    const extra = last ? 0 : Math.max(0, max - natural) / gaps
    let x = px(xMm)
    for (const tk of tokens) {
      ctx.fillText(tk, x, px(y))
      x += ctx.measureText(tk).width + extra
    }
    y += lineHeightMm
  })
  return y
}

export interface ParagraphStyle {
  widthMm: number
  sizeMm: number
  lineHeightMm: number
  color?: string
  weight?: 400 | 500 | 600 | 700
}

/** 画多段正文（自动断行 + 段间距），返回结束时的 y（mm） */
export function drawParagraphs(
  ctx: CanvasRenderingContext2D,
  paragraphs: string[],
  xMm: number,
  yMm: number,
  style: ParagraphStyle
): number {
  const { widthMm, sizeMm, lineHeightMm, color = '#333333', weight = 400 } = style
  setFont(ctx, sizeMm, weight)
  ctx.fillStyle = color
  let y = yMm
  paragraphs.forEach((p, pi) => {
    const lines = wrapText(ctx, p.trim(), widthMm)
    lines.forEach((ln, li) => {
      ctx.fillText(ln, px(xMm), px(y))
      y += lineHeightMm
      if (li === lines.length - 1 && pi < paragraphs.length - 1) y += lineHeightMm * 0.4
    })
  })
  return y
}

/** 画一条水平细线 */
export function hLine(
  ctx: CanvasRenderingContext2D,
  xMm: number,
  yMm: number,
  widthMm: number,
  color = 'rgba(0,0,0,0.15)',
  thicknessMm = 0.2
) {
  ctx.fillStyle = color
  ctx.fillRect(px(xMm), px(yMm), px(widthMm), Math.max(1, px(thicknessMm)))
}

/** canvas → JPEG dataURL */
export function toJpeg(canvas: HTMLCanvasElement, quality = 0.92): string {
  return canvas.toDataURL('image/jpeg', quality)
}

/** canvas → PNG dataURL（带透明的图层必须用这个：JPEG 没 alpha，透明区会变黑块） */
export function toPng(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL('image/png')
}

/**
 * 渐变遮罩（封面压字用）。
 * 只生成一张 8×512 的极窄图，贴图时拉伸到整页 —— 体积几 KB，
 * 渐变是连续色阶，拉伸后看不出接缝。
 */
export function scrimPng(): string {
  const H = 512
  const W = 8
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  if (!ctx) return ''
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, 'rgba(0,0,0,0.30)')
  g.addColorStop(0.42, 'rgba(0,0,0,0.12)')
  g.addColorStop(0.62, 'rgba(0,0,0,0.45)')
  g.addColorStop(1, 'rgba(0,0,0,0.90)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  return c.toDataURL('image/png')
}

/** 等字体就绪，否则封面大字会用系统默认字体画 */
export async function readyFonts() {
  try {
    await Promise.all([
      document.fonts.load('400 16px "Inter Local"'),
      document.fonts.load('500 16px "Inter Local"'),
      document.fonts.load('700 16px "Inter Local"'),
    ])
    await document.fonts.ready
  } catch {
    /* 字体加载失败就回退系统字体，不阻塞生成 */
  }
}
