/**
 * 作品集 PDF —— 全部在浏览器本地生成，图片不上传任何服务器。
 *
 * 结构：封面 →（可选）简介页 → 按项目分页的作品页 → 封底
 *
 * 关键取舍：
 * - 照片独立嵌入（原始 JPEG 字节，DCTDecode 零重压缩），**不做整页栅格**，
 *   所以照片清晰度不受页面 DPI 限制，放大看依然锐利；
 * - 文字固定 300DPI 透明 PNG 叠在上面（中文才画得出来）；
 * - **按项目分页**：一个项目按张数拆页（页数不限）、每页最多 4 张，项目之间不共用页面；
 * - 每页模板轮换（上一下二 / 左一右二 / 四宫格…），连续两页不重复；
 * - 项目名称与介绍固定放右下角。
 */

import { jsPDF } from 'jspdf'
import {
  alignRight,
  createPage,
  drawJustifiedLines,
  drawTracked,
  fitFont,
  hLine,
  px,
  readyFonts,
  scrimPng,
  setFont,
  toPng,
  wrapText,
} from './render2'
import {
  MIN_SHORT_MM,
  planBook,
  type LayoutItem,
  type PlannedPage,
  type ProjectPlan,
} from './layout2'
import { prepareImage, TIERS, type ImageSource, type PreparedImage, type Quality } from '../pdf/images'

export type Orientation = 'p' | 'l'

const A4: Record<Orientation, { w: number; h: number }> = {
  p: { w: 210, h: 297 },
  l: { w: 297, h: 210 },
}

const MARGIN = 15
const GUTTER = 8
const CAPTION_H = 6
const FOOTER_H = 10
/** 项目名称/介绍条的高度：竖版能放两行介绍，横版只放一行 */
const BAND_H: Record<Orientation, number> = { p: 36, l: 34 }

/** 每页最多几张（用户定的：≤4 张/页；一个项目页数不限） */
const MAX_PER_PAGE = 4

/** 不放大下限：低于这个 DPI 就是在拉伸原图，宁可留白 */
const MIN_DPI = 120

export interface PageBox {
  w: number
  h: number
  margin: number
  /** 版心宽 */
  contentW: number
  /** 版心高 */
  contentH: number
  bandH: number
}

export function pageBox(o: Orientation): PageBox {
  const s = A4[o]
  return {
    w: s.w,
    h: s.h,
    margin: MARGIN,
    contentW: s.w - MARGIN * 2,
    contentH: s.h - MARGIN * 2,
    bandH: BAND_H[o],
  }
}

export interface PdfItem extends ImageSource {
  /** 稳定键：workId~index 或 local~xxx（封面定位用） */
  key?: string
  title: string
  titleEn?: string
  location?: string
  year?: string
  thumb?: string
}

/** 一个项目 = 一组照片 + 自己的名称/介绍 */
export interface PdfProject {
  id: string
  title: string
  titleEn?: string
  description?: string
  location?: string
  year?: string
  items: PdfItem[]
}

export interface DocTexts {
  name: string
  /** 工作室品牌名（封面/封底用） */
  brand?: string
  credential?: string
  paragraphs: string[]
  email: string
  wechat?: string
  /** 客户名（进页脚与文件名） */
  client?: string
  project?: string
}

export interface PdfOptions {
  quality: Quality
  captions: boolean
  /** 是否插入个人简介页 */
  intro: boolean
  /** 竖版 / 横版 */
  orientation: Orientation
  /** 「换一种排版」用的起始游标：同一个值永远得到同一份版面 */
  layoutSeed?: number
}

export interface ProgressInfo {
  phase: 'load' | 'layout'
  done: number
  total: number
  label: string
}

export interface GenerateResult {
  blob: Blob
  bytes: number
  pages: number
  images: number
  /** 照片部分占用（估算） */
  photoBytes: number
  /** 零重编码直接嵌入的张数 */
  reused: number
  /** 读取失败被跳过的图片说明 */
  failures: string[]
  /** 需要告知用户但不影响生成的情况（短边偏小、4 张降级成两页等） */
  notices: string[]
}

/* ------------------------------------------------------------------ */
/* 文字层（300DPI 透明 PNG）                                           */
/* ------------------------------------------------------------------ */

/**
 * 在页面坐标系里画一块透明文字层，返回 PNG。
 * 用 ctx.translate 把画布原点挪到 (x0,y0)，内部可直接用整页绝对坐标。
 */
function textLayer(
  x0: number,
  y0: number,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void
): { png: string; x: number; y: number; w: number; h: number } {
  const { canvas, ctx } = createPage(w, h, 'rgba(0,0,0,0)')
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.translate(-px(x0), -px(y0))
  draw(ctx)
  return { png: toPng(canvas), x: x0, y: y0, w, h }
}

function drawCoverText(t: DocTexts, hasImage: boolean, box: PageBox) {
  // 整页透明文字层：品牌在上、名字在左下，不再需要日期
  const nameBase = box.h - 57
  const labelBase = box.h - 44
  const clientBase = box.h - 30

  return textLayer(0, 0, box.w, box.h, (ctx) => {
    const white = '#ffffff'
    const sub = 'rgba(255,255,255,0.92)'
    const dim = 'rgba(255,255,255,0.62)'

    // 名字压在浅色家具上时，局部再压一层柔和暗角，保证白字有对比
    const g = ctx.createLinearGradient(0, px(box.h - 92), px(box.w * 0.7), px(box.h))
    g.addColorStop(0, 'rgba(0,0,0,0)')
    g.addColorStop(1, 'rgba(0,0,0,0.5)')
    ctx.fillStyle = g
    ctx.fillRect(0, px(box.h - 112), px(box.w * 0.72), px(112))

    const brand = (t.brand || '').trim()
    if (brand) {
      setFont(ctx, 2.6, 500)
      ctx.fillStyle = 'rgba(255,255,255,0.78)'
      drawTracked(ctx, brand, box.margin, 30, 0.2)
    }

    // 横版页面更宽，名字可以更大一点
    const nameSize = box.w > box.h ? 18 : 16
    fitFont(ctx, t.name, nameSize, box.w - 30, 500)
    ctx.fillStyle = white
    ctx.fillText(t.name, px(box.margin), px(nameBase))

    setFont(ctx, 3.4, 500)
    ctx.fillStyle = sub
    drawTracked(ctx, 'SELECTED WORKS · 作品集', box.margin, labelBase, 0.18)

    const client = (t.client || '').trim()
    if (client) {
      const label = `FOR ${client}`.toUpperCase()
      setFont(ctx, 2.4, 400)
      ctx.fillStyle = dim
      ctx.fillText(label, px(alignRight(ctx, label, box.w - box.margin)), px(clientBase))
    }

    if (!hasImage) {
      hLine(ctx, box.margin, labelBase - 6, 44, 'rgba(255,255,255,0.28)', 0.3)
    }
  })
}

function drawIntroPage(t: DocTexts, box: PageBox, projects: PdfProject[]): string {
  const { canvas, ctx } = createPage(box.w, box.h, '#ffffff')

  const landscape = box.w > box.h
  const rightW = landscape ? 72 : 58
  const rightX = box.margin + box.contentW - rightW
  const bodyW = Math.min(landscape ? 116 : 104, box.contentW - rightW - 20)

  setFont(ctx, 2.3, 500)
  ctx.fillStyle = '#a5a5a5'
  drawTracked(ctx, 'ABOUT', box.margin, 34, 0.3)

  if (t.brand) {
    setFont(ctx, 2.4, 500)
    ctx.fillStyle = '#b0b0b0'
    ctx.textAlign = 'right'
    ctx.fillText(t.brand, px(box.margin + box.contentW), px(34))
    ctx.textAlign = 'left'
  }

  fitFont(ctx, t.name, 9.5, bodyW, 500)
  ctx.fillStyle = '#111111'
  ctx.fillText(t.name, px(box.margin), px(56))

  if (t.credential) {
    setFont(ctx, 2.9, 400)
    ctx.fillStyle = '#9a9a9a'
    ctx.fillText(t.credential, px(box.margin), px(64))
  }

  // 有些段落以逗号开头，先并回上一段，避免“逗号单独起行”
  const NO_START = /^[，。、；：？！）》」』】〉,.!?;:)\]}]/
  const merged: string[] = []
  for (const p of t.paragraphs.map((s) => s.trim()).filter(Boolean)) {
    if (merged.length && NO_START.test(p)) merged[merged.length - 1] += p
    else merged.push(p)
  }

  // 简介：收窄行宽，提升可读性；中文逐字、英文按词，标点不落行首/行尾
  let y = 74
  const maxY = box.h - 58
  setFont(ctx, 3.6, 400)
  ctx.fillStyle = '#333333'
  for (const p of merged) {
    const lines = wrapText(ctx, p, bodyW).filter(() => {
      if (y + 6.4 > maxY) return false
      y += 6.4
      return true
    })
    if (lines.length) {
      const drawnY = y - lines.length * 6.4
      drawJustifiedLines(ctx, lines, box.margin, drawnY, bodyW, 6.4)
    }
    y += 2.8
  }

  // 右栏：项目索引 + 联系方式，和左侧简介形成两栏重心
  ctx.fillStyle = 'rgba(0,0,0,0.08)'
  ctx.fillRect(px(rightX - 10), px(34), Math.max(1, px(0.2)), px(box.h - 78))

  setFont(ctx, 2.3, 500)
  ctx.fillStyle = '#a5a5a5'
  drawTracked(ctx, 'INDEX', rightX, 34, 0.28)

  projects.forEach((p, i) => {
    const yy = 44 + i * 8.4
    setFont(ctx, 2.3, 400)
    ctx.fillStyle = '#b5b5b5'
    ctx.fillText(String(i + 1).padStart(2, '0'), px(rightX), px(yy))
    fitFont(ctx, p.title, 3.2, rightW - 9, 500)
    ctx.fillStyle = '#333333'
    ctx.fillText(p.title, px(rightX + 8), px(yy))
  })

  setFont(ctx, 2.3, 500)
  ctx.fillStyle = '#a5a5a5'
  drawTracked(ctx, 'CONTACT', rightX, box.h - 44, 0.28)

  const contact = [t.email, t.wechat ? `微信 ${t.wechat}` : ''].filter(Boolean)
  setFont(ctx, 3.1, 400)
  ctx.fillStyle = '#444444'
  contact.forEach((ln, i) => ctx.fillText(ln, px(rightX), px(box.h - 36 + i * 7.5)))

  return toPng(canvas)
}

function drawBackPage(t: DocTexts, box: PageBox): string {
  const { canvas, ctx } = createPage(box.w, box.h, '#141414')

  // 整块按页面高度定位，横版不会跑出页面；深色页作为整本的收束
  const y0 = Math.round(box.h * 0.34)

  if (t.brand) {
    setFont(ctx, 2.6, 500)
    ctx.fillStyle = 'rgba(255,255,255,0.62)'
    drawTracked(ctx, t.brand, box.margin, 30, 0.2)
  }

  setFont(ctx, 2.3, 500)
  ctx.fillStyle = 'rgba(255,255,255,0.45)'
  drawTracked(ctx, 'CONTACT', box.margin, y0, 0.3)

  const titleSize = box.w > box.h ? 15 : 13
  fitFont(ctx, "Let's work together", titleSize, box.contentW, 500)
  ctx.fillStyle = '#ffffff'
  ctx.fillText("Let's work together", px(box.margin), px(y0 + 26))

  setFont(ctx, 3.2, 400)
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.fillText('期待与你合作。', px(box.margin), px(y0 + 37))

  hLine(ctx, box.margin, y0 + 49, 44, 'rgba(255,255,255,0.22)', 0.25)

  const lines = [t.email, t.wechat ? `微信 ${t.wechat}` : ''].filter(Boolean)
  setFont(ctx, 3.4, 400)
  ctx.fillStyle = 'rgba(255,255,255,0.82)'
  lines.forEach((ln, i) => ctx.fillText(ln, px(box.margin), px(y0 + 63 + i * 8)))

  setFont(ctx, 2.4, 400)
  ctx.fillStyle = 'rgba(255,255,255,0.35)'
  const mark = [t.brand, t.name].filter(Boolean).join(' / ')
  ctx.fillText(mark, px(box.margin), px(box.h - 21))

  return toPng(canvas)
}

/**
 * 项目名称/介绍条。放四个角之一：
 * 角标决定它贴哪边（左/右对齐）、在页面上方还是下方（由 layout 的 band 位置决定）。
 */
function drawProjectBand(
  project: PdfProject,
  page: PlannedPage,
  box: PageBox
): { png: string; x: number; y: number; w: number; h: number } {
  const isRight = page.corner === 'br' || page.corner === 'tr'
  const blockW = Math.min(box.contentW, box.w > box.h ? 150 : 116)
  const x0 = isRight ? box.contentW - blockW : 0
  const bandY = page.band.y
  const bandH = page.band.h
  const meta = [project.location, project.year].filter(Boolean).join(' · ')

  return textLayer(x0, bandY, blockW, bandH, (ctx) => {
    /** start = 对齐起点（哪边对齐就贴哪边），end = 另一端 */
    const startX = isRight ? x0 + blockW : x0
    const endX = isRight ? x0 : x0 + blockW
    const put = (text: string, y: number, edge: 'start' | 'end') => {
      const atStart = edge === 'start'
      const rightAlign = atStart ? isRight : !isRight
      const x = atStart ? startX : endX
      ctx.fillText(text, px(rightAlign ? alignRight(ctx, text, x) : x), px(y))
    }

    // 只留地点/年份，不再用“01/03”和页码形成两套编号
    if (meta) {
      setFont(ctx, 2.3, 400)
      ctx.fillStyle = '#b0b0b0'
      put(meta, bandY + 6.5, 'start')
    }

    // 项目名：提高到 15pt 左右，成为每页的版面锚点
    const titleY = bandY + 15.6
    const enY = bandY + 21.4
    fitFont(ctx, project.title, 5.2, blockW, 500)
    ctx.fillStyle = '#141414'
    put(project.title, titleY, 'start')

    // 英文名
    let descStart: number
    if (project.titleEn) {
      setFont(ctx, 2.4, 400)
      ctx.fillStyle = '#9c9c9c'
      const en = project.titleEn.toUpperCase()
      if (isRight) {
        ctx.fillText(en, px(alignRight(ctx, en, startX)), px(enY))
      } else {
        drawTracked(ctx, en, startX, enY, 0.16)
      }
      descStart = bandY + 25.8
    } else {
      descStart = bandY + 24.6
    }

    // 介绍最多两行；34mm 带高足够容纳，不再挤成脚注
    const desc = (project.description || '').trim()
    if (desc) {
      setFont(ctx, 3.15, 400)
      ctx.fillStyle = '#444444'
      wrapText(ctx, desc, blockW)
        .slice(0, 2)
        .forEach((ln, i) => {
          const y = descStart + i * 4.9
          if (y > bandY + bandH - 1.5) return
          put(ln, y, 'start')
        })
    }
  })
}

/* ------------------------------------------------------------------ */
/* 主流程                                                              */
/* ------------------------------------------------------------------ */

interface LoadedProject {
  project: PdfProject
  entries: { item: PdfItem; prep: PreparedImage }[]
}

export async function generatePortfolio(
  projects: PdfProject[],
  inviteCover: PdfItem | null,
  texts: DocTexts,
  opts: PdfOptions,
  onProgress?: (info: ProgressInfo) => void
): Promise<GenerateResult> {
  const coverItem = inviteCover
  if (!projects.length && !coverItem) throw new Error('请至少选择一个项目')

  await readyFonts()

  const box = pageBox(opts.orientation)
  const orient = opts.orientation
  const notices: string[] = []

  // 项目张数不设上限，全部入册；只跳过空项目
  const usedProjects = projects.filter((p) => p.items.length > 0)

  const total = usedProjects.reduce((s, p) => s + p.items.length, 0) + (coverItem ? 1 : 0)
  let done = 0
  let photoBytes = 0
  let reused = 0
  const failures: string[] = []

  const load = async (item: PdfItem): Promise<PreparedImage | null> => {
    try {
      const prep = await prepareImage(item, opts.quality)
      photoBytes += prep.bytes
      if (!prep.reencoded) reused += 1
      return prep
    } catch (e) {
      failures.push(e instanceof Error ? e.message : `${item.title} 读取失败`)
      return null
    } finally {
      done += 1
      onProgress?.({ phase: 'load', done, total, label: item.title })
    }
  }

  const coverPrep = coverItem ? await load(coverItem) : null

  const loaded: LoadedProject[] = []
  for (const p of usedProjects) {
    const entries: { item: PdfItem; prep: PreparedImage }[] = []
    for (const it of p.items) {
      const prep = await load(it)
      if (prep) entries.push({ item: it, prep })
    }
    if (entries.length) loaded.push({ project: p, entries })
  }

  if (!loaded.length && !coverPrep) {
    throw new Error(failures[0] ?? '所有图片都读取失败')
  }
  onProgress?.({ phase: 'load', done: total, total, label: '' })

  // 2) 规划版面：按项目分页
  const plans: ProjectPlan[] = loaded.map((lp) => ({
    id: lp.project.id,
    title: lp.project.title,
    items: lp.entries.map(({ prep }): LayoutItem => ({
      aspect: prep.w / prep.h,
      maxHmm: (prep.h / MIN_DPI) * 25.4,
      maxWmm: (prep.w / MIN_DPI) * 25.4,
    })),
  }))

  const captionH = opts.captions ? CAPTION_H : 0
  const pages = planBook(plans, {
    contentW: box.contentW,
    contentH: box.contentH,
    footerH: FOOTER_H,
    bandH: box.bandH,
    gutter: GUTTER,
    captionH,
    maxPerPage: MAX_PER_PAGE,
    /** 短边 42mm 保护：排不下就换版式，换不出就报提示，不硬塞 */
    minShort: MIN_SHORT_MM,
    seed: opts.layoutSeed ?? 0,
  })

  // 版面层报上来的情况（4 张降级、短边偏小）合进提示里
  for (const pg of pages) if (pg.notice) notices.push(pg.notice)

  const totalPages = 1 + (opts.intro ? 1 : 0) + pages.length + 1

  // 3) 生成
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: orient, compress: true })
  doc.setProperties({
    title: `${texts.name} 作品集`,
    author: texts.name,
    subject: texts.project || 'Selected Works',
    creator: '栗隅摄影 · 作品集生成器',
  })

  // ---- 封面（铺满整页，允许裁切：封面是设计元素）----
  if (coverPrep) {
    const ar = coverPrep.w / coverPrep.h
    const pageAr = box.w / box.h
    const w = ar > pageAr ? box.h * ar : box.w
    const h = ar > pageAr ? box.h : box.w / ar
    doc.addImage(coverPrep.dataUrl, coverPrep.fmt, (box.w - w) / 2, (box.h - h) / 2, w, h)
    const scrim = scrimPng()
    if (scrim) doc.addImage(scrim, 'PNG', 0, 0, box.w, box.h)
    const layer = drawCoverText(texts, true, box)
    doc.addImage(layer.png, 'PNG', layer.x, layer.y, layer.w, layer.h)
  } else {
    doc.setFillColor(15, 15, 15)
    doc.rect(0, 0, box.w, box.h, 'F')
    const layer = drawCoverText(texts, false, box)
    doc.addImage(layer.png, 'PNG', layer.x, layer.y, layer.w, layer.h)
  }

  // ---- 简介页 ----
  if (opts.intro) {
    doc.addPage('a4', orient)
    doc.addImage(
      drawIntroPage(texts, box, usedProjects),
      'PNG',
      0,
      0,
      box.w,
      box.h
    )
  }

  // ---- 作品页 ----
  const footerName = (texts.client || texts.project || '').trim()
  const footerY = box.margin + box.contentH - FOOTER_H

  for (let pi = 0; pi < pages.length; pi++) {
    const page = pages[pi]
    const lp = loaded[page.project]
    doc.addPage('a4', orient)
    onProgress?.({ phase: 'layout', done: pi + 1, total: pages.length, label: lp.project.title })

    // 图片
    for (const r of page.images) {
      // r.index 是"本页第几张"，必须加上本页在项目内的起始下标，否则每页都会重复画前几张
      const itemIndex = page.itemOffset + r.index
      const prep = lp.entries[itemIndex]?.prep
      if (!prep) continue
      // 硬保护：照片必须按自身宽高比绘制。即使版式算错，也只在格子里留白，绝不拉伸。
      const srcAspect = prep.w / prep.h
      let dw = r.w
      let dh = r.h
      if (Math.abs(dw / dh - srcAspect) > 0.002) {
        if (dw / dh > srcAspect) dw = dh * srcAspect
        else dh = dw / srcAspect
      }
      const dx = box.margin + r.x + (r.w - dw) / 2
      const dy = box.margin + r.y + (r.h - dh) / 2
      doc.addImage(prep.dataUrl, prep.fmt, dx, dy, dw, dh)

      if (opts.captions) {
        const item = lp.entries[itemIndex].item
        const sub = [item.title, item.location].filter(Boolean).join('  ·  ')
        const capY = box.margin + r.y + r.h + 4.3
        if (capY < box.margin + page.area.y + page.area.h) {
          const layer = textLayer(box.margin + r.x, capY - 4.3, Math.max(r.w, 40), CAPTION_H, (ctx) => {
            setFont(ctx, 2.3, 400)
            ctx.fillStyle = '#8f8f8f'
            ctx.fillText(sub, px(box.margin + r.x), px(capY))
          })
          doc.addImage(layer.png, 'PNG', layer.x, layer.y, layer.w, layer.h)
        }
      }
    }

    // 项目名称/介绍（固定右下角）
    const band = drawProjectBand(lp.project, page, box)
    doc.addImage(band.png, 'PNG', box.margin + band.x, box.margin + band.y, band.w, band.h)

    // 页脚：客户名 + 页码
    const pageNo = doc.getNumberOfPages()
    const footer = textLayer(box.margin, footerY, box.contentW, FOOTER_H, (ctx) => {
      if (footerName) {
        setFont(ctx, 2.5, 400)
        ctx.fillStyle = '#b0b0b0'
        ctx.fillText(footerName, px(box.margin), px(footerY + 7.4))
      }
      const num = `${String(pageNo).padStart(2, '0')} / ${String(totalPages).padStart(2, '0')}`
      setFont(ctx, 2.8, 400)
      ctx.fillStyle = '#a8a8a8'
      // 项目信息固定占右下角，页码改到页脚居中，避免压到项目文案
      ctx.textAlign = 'center'
      ctx.fillText(num, px(box.w / 2), px(footerY + 7.4))
      ctx.textAlign = 'left'
    })
    doc.addImage(footer.png, 'PNG', footer.x, footer.y, footer.w, footer.h)
  }

  // ---- 封底 ----
  doc.addPage('a4', orient)
  doc.addImage(drawBackPage(texts, box), 'PNG', 0, 0, box.w, box.h)

  const blob = doc.output('blob')
  return {
    blob,
    bytes: blob.size,
    pages: totalPages,
    images: loaded.reduce((s, p) => s + p.entries.length, 0) + (coverPrep ? 1 : 0),
    photoBytes,
    reused,
    failures,
    notices,
  }
}

/* ------------------------------------------------------------------ */
/* 交互辅助                                                            */
/* ------------------------------------------------------------------ */

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** 栗隅摄影_作品集_2026-12_客户名.pdf */
export function buildFilename(brand: string, client?: string): string {
  const d = new Date()
  const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  const parts = [brand, '作品集', ym, (client || '').trim()].filter(Boolean)
  return `${parts.join('_')}.pdf`.replace(/[\\/:*?"<>|]/g, '')
}

export { TIERS }
export type { Quality }
