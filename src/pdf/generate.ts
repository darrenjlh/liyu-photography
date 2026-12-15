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
} from './render'
import { PDF_VARIANT } from './variant'
import {
  MIN_SHORT_MM,
  planBook,
  type LayoutItem,
  type PlannedPage,
  type ProjectPlan,
} from './layout'
import { prepareImage, TIERS, type ImageSource, type PreparedImage, type Quality } from './images'

export type Orientation = 'p' | 'l'

const A4: Record<Orientation, { w: number; h: number }> = {
  p: { w: 210, h: 297 },
  l: { w: 297, h: 210 },
}

const MARGIN = 15
const GUTTER = 8
const CAPTION_H = 6
/** 项目名称/介绍条的高度：竖版能放两行介绍，横版只放一行 */
const BAND_H: Record<Orientation, number> = { p: 34, l: 28 }

/** 每页最多几张（用户定的：≤4 张/页；一个项目页数不限） */
const MAX_PER_PAGE = 4

/** 不放大下限：低于这个 DPI 就是在拉伸原图，宁可留白 */
const MIN_DPI = 120

/** 短边保护随密度放宽的梯度（用户定）：4/6→42mm、8→36mm、10→30mm */
const MIN_SHORT_BY_DENSITY: Record<number, number> = { 4: 42, 6: 42, 8: 36, 10: 30 }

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
  designer?: string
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
  designer?: string
  items: PdfItem[]
}

export interface DocTexts {
  name: string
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
  /** 密度上限（4/6/8/10）：每页张数在 4 张与该上限之间按版面自动择优 */
  density?: number
  /** 排版起始游标（同一个值永远得到同一份版面）；密度选择器替代了手动换排版，一般保持 0 */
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
  // 底对齐：名字、副标题、日期贴着下边距站，横竖版都成立
  const layerH = 101
  const y0 = box.h - layerH
  const nameBase = box.h - 57
  const labelBase = box.h - 46
  const dateBase = box.h - 31

  return textLayer(0, y0, box.w, layerH, (ctx) => {
    const white = '#ffffff'
    const sub = 'rgba(255,255,255,0.78)'
    const dim = 'rgba(255,255,255,0.55)'

    // 横版页面更宽，名字可以更大一点
    const nameSize = box.w > box.h ? 18 : 16
    fitFont(ctx, t.name, nameSize, box.w - 30, 500)
    ctx.fillStyle = white
    ctx.fillText(t.name, px(box.margin), px(nameBase))

    setFont(ctx, 2.5, 500)
    ctx.fillStyle = sub
    drawTracked(ctx, 'SELECTED WORKS · 作品集', box.margin, labelBase, 0.17)

    const d = new Date()
    const date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}`
    setFont(ctx, 2.5, 400)
    ctx.fillStyle = dim
    // 变体开关：PDF_VARIANT.cover.showDate 关闭时封面不画年月小字
    if (PDF_VARIANT.cover.showDate) ctx.fillText(date, px(box.margin), px(dateBase))

    const client = (t.client || '').trim()
    if (client) {
      const label = `FOR ${client}`.toUpperCase()
      setFont(ctx, 2.3, 400)
      ctx.fillStyle = dim
      ctx.fillText(label, px(alignRight(ctx, label, box.w - box.margin)), px(dateBase))
    }

    if (!hasImage) {
      hLine(ctx, box.margin, labelBase - 5, 44, 'rgba(255,255,255,0.22)', 0.3)
    }
  })
}

function drawIntroPage(t: DocTexts, box: PageBox): string {
  const { canvas, ctx } = createPage(box.w, box.h, '#ffffff')

  setFont(ctx, 2.3, 500)
  ctx.fillStyle = '#a5a5a5'
  drawTracked(ctx, 'ABOUT', box.margin, 34, 0.3)

  fitFont(ctx, t.name, 9.5, box.contentW, 500)
  ctx.fillStyle = '#111111'
  ctx.fillText(t.name, px(box.margin), px(56))

  if (t.credential) {
    setFont(ctx, 2.9, 400)
    ctx.fillStyle = '#9a9a9a'
    ctx.fillText(t.credential, px(box.margin), px(64))
  }

  // 简介：两端对齐（中文逐字、英文按词撑满行宽），标点不落行首/行尾；
  // 超出可用高度就截断，保证不压到底部联系方式。
  let y = 74
  const maxY = box.h - 65
  const width = Math.min(box.contentW, 150)
  setFont(ctx, 3.6, 400)
  ctx.fillStyle = '#333333'
  for (const p of t.paragraphs) {
    if (!p.trim()) continue
    const lines = wrapText(ctx, p.trim(), width).filter(() => {
      // 预估哪些行放得下：整段按行高逐个判断，超出的行不画
      if (y + 6.3 > maxY) return false
      y += 6.3
      return true
    })
    if (lines.length) {
      const drawnY = y - lines.length * 6.3
      drawJustifiedLines(ctx, lines, box.margin, drawnY, width, 6.3)
    }
    y += 2.6
  }

  hLine(ctx, box.margin, box.h - 54, box.contentW, 'rgba(0,0,0,0.1)', 0.2)
  setFont(ctx, 2.3, 500)
  ctx.fillStyle = '#a5a5a5'
  drawTracked(ctx, 'CONTACT', box.margin, box.h - 46, 0.28)

  const lines = [t.email, t.wechat ? `微信 ${t.wechat}` : ''].filter(Boolean)
  setFont(ctx, 3.1, 400)
  ctx.fillStyle = '#444444'
  lines.forEach((ln, i) => ctx.fillText(ln, px(box.margin), px(box.h - 38 + i * 7.5)))

  return toPng(canvas)
}

function drawBackPage(t: DocTexts, box: PageBox): string {
  const { canvas, ctx } = createPage(box.w, box.h, '#ffffff')

  // 整块按页面高度定位，横版不会跑出页面
  const y0 = Math.round(box.h * 0.38)

  setFont(ctx, 2.3, 500)
  ctx.fillStyle = '#a5a5a5'
  drawTracked(ctx, 'CONTACT', box.margin, y0, 0.3)

  const titleSize = box.w > box.h ? 10 : 11
  fitFont(ctx, 'Create something together', titleSize, box.contentW, 500)
  ctx.fillStyle = '#111111'
  ctx.fillText('Create something together', px(box.margin), px(y0 + 24))

  hLine(ctx, box.margin, y0 + 40, 40, 'rgba(0,0,0,0.15)', 0.25)

  const lines = [t.email, t.wechat ? `微信 ${t.wechat}` : ''].filter(Boolean)
  setFont(ctx, 3.4, 400)
  ctx.fillStyle = '#333333'
  lines.forEach((ln, i) => ctx.fillText(ln, px(box.margin), px(y0 + 60 + i * 8)))

  setFont(ctx, 2.4, 400)
  ctx.fillStyle = '#bbbbbb'
  ctx.fillText(`${t.name} · ${new Date().getFullYear()}`, px(box.margin), px(box.h - 21))

  return toPng(canvas)
}

/**
 * 项目名称/介绍条。放四个角之一：
 * 角标决定它贴哪边（左/右对齐）、在页面上方还是下方（由 layout 的 band 位置决定）。
 */
function drawProjectBand(
  project: PdfProject,
  page: PlannedPage,
  seq: number,
  totalProjects: number,
  box: PageBox
): { png: string; x: number; y: number; w: number; h: number } {
  const isRight = page.corner === 'br' || page.corner === 'tr'
  const blockW = Math.min(box.contentW, box.w > box.h ? 150 : 116)
  const x0 = isRight ? box.contentW - blockW : 0
  const bandY = page.band.y
  const bandH = page.band.h
  const meta = [project.designer && `by ${project.designer}`, project.location, project.year].filter(Boolean).join(' · ')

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

    // 编号 + 地点年份：同一行贴着角，不分散到两侧
    const head = `${String(seq).padStart(2, '0')} / ${String(totalProjects).padStart(2, '0')}`
    setFont(ctx, 2.1, 400)
    ctx.fillStyle = '#b5b5b5'
    put(meta ? `${head}   ·   ${meta}` : head, bandY + 7, 'start')

    // 横版文案条只有 28mm，全套字号与基线整体收紧，否则介绍会被挤出去
    const tight = bandH < 32
    const titleY = bandY + (tight ? 14.2 : 15.8)
    const enY = bandY + (tight ? 18.8 : 21.2)

    // 项目名
    fitFont(ctx, project.title, tight ? 4.2 : 4.6, blockW, 500)
    ctx.fillStyle = '#141414'
    put(project.title, titleY, 'start')

    // 英文名
    let descStart: number
    if (project.titleEn) {
      setFont(ctx, 2.1, 400)
      ctx.fillStyle = '#9c9c9c'
      const en = project.titleEn.toUpperCase()
      if (isRight) {
        ctx.fillText(en, px(alignRight(ctx, en, startX)), px(enY))
      } else {
        drawTracked(ctx, en, startX, enY, 0.16)
      }
      descStart = bandY + (tight ? 23.2 : 26.8)
    } else {
      descStart = bandY + (tight ? 22.4 : 23.6)
    }

    // 介绍：竖版最多两行，横版一行
    const desc = (project.description || '').trim()
    if (desc) {
      const maxLines = bandH >= 32 ? 2 : 1
      setFont(ctx, 2.85, 400)
      ctx.fillStyle = '#4a4a4a'
      wrapText(ctx, desc, blockW)
        .slice(0, maxLines)
        .forEach((ln, i) => {
          const y = descStart + i * 4.7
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

  // 有限并发加载：串行下载几十张图太慢（用户遇到"卡在准备中"），
  // 4 路并发能把等待时间压到约 1/4，又不至于把浏览器/内存打满。
  const queue: PdfItem[] = [...usedProjects.flatMap((p) => p.items)]
  if (coverItem) {
    // 封面用自带 key（PdfApp 里是 '__hero' 或手动设封面的 item key），
    // 必须与下面 prepByKey.get(coverItem.key) 一致，否则取不到 → 封面变纯黑。
    // 若封面 key 恰好与某项目图相同，加后缀隔离，避免被同键覆盖。
    const key = coverItem.key || '__cover__'
    queue.unshift({ ...coverItem, key: `__cover::${key}` })
  }
  const poolLimit = 4
  const preps = await Promise.all(
    Array.from({ length: poolLimit }, async () => {
      const out: { item: PdfItem; prep: PreparedImage }[] = []
      for (;;) {
        const it = queue.shift()
        if (!it) break
        const prep = await load(it)
        if (prep) out.push({ item: it, prep })
      }
      return out
    })
  )
  // 并发会发生先后乱序，这里按"项目→项目内图片"的原始顺序重排，保证版面稳定
  const prepByKey = new Map<string, PreparedImage>()
  for (const batch of preps) for (const e of batch) prepByKey.set(e.item.key ?? '', e.prep)

  const coverPrep = coverItem ? prepByKey.get(`__cover::${coverItem.key || '__cover__'}`) ?? null : null
  const loaded: LoadedProject[] = []
  for (const p of usedProjects) {
    const entries: { item: PdfItem; prep: PreparedImage }[] = []
    for (const it of p.items) {
      const prep = prepByKey.get(it.key ?? '')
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
    /** 页脚已并入文案带（页码贴左侧同一行），footerH 归零把高度还给图片区 */
    footerH: 0,
    bandH: box.bandH,
    gutter: GUTTER,
    captionH,
    maxPerPage: MAX_PER_PAGE,
    /** 密度上限（用户选 4/6/8/10）：每页张数在 4 张与上限之间按版面自动择优 */
    density: Math.max(4, Math.min(10, opts.density ?? 6)),
    /**
     * 短边保护（用户定的梯度）：密度 4/6 → 42mm、8 → 36mm、10 → 30mm。
     * 选高密度 = 明确接受"图更小、塞更多"，下限随之放宽；低于下限仍先换版式、
     * 换不出就提示，不硬塞。
     */
    minShort: MIN_SHORT_BY_DENSITY[Math.max(4, Math.min(10, opts.density ?? 6))] ?? MIN_SHORT_MM,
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
    doc.addImage(drawIntroPage(texts, box), 'PNG', 0, 0, box.w, box.h)
  }

  // ---- 作品页 ----
  const footerName = (texts.client || texts.project || '').trim()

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
    const seq = page.project + 1
    const band = drawProjectBand(lp.project, page, seq, loaded.length, box)
    doc.addImage(band.png, 'PNG', box.margin + band.x, box.margin + band.y, band.w, band.h)

    // 页码（+客户名）：与文案带顶行同一基线、贴左侧，不再单独占一条页脚
    const pageNo = doc.getNumberOfPages()
    const num = `${String(pageNo).padStart(2, '0')} / ${String(totalPages).padStart(2, '0')}`
    const leftText = footerName ? `${footerName}   ·   ${num}` : num
    const pageNoLayer = textLayer(0, page.band.y, box.contentW, 10, (ctx) => {
      setFont(ctx, 2.1, 400)
      ctx.fillStyle = '#b5b5b5'
      ctx.fillText(leftText, px(0), px(page.band.y + 7))
    })
    doc.addImage(
      pageNoLayer.png,
      'PNG',
      box.margin + pageNoLayer.x,
      box.margin + pageNoLayer.y,
      pageNoLayer.w,
      pageNoLayer.h
    )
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
