/**
 * 作品集版面计算：**按项目分页**，不是一条图流。
 *
 * 规则（用户定的）：
 * - 一个项目按张数自动拆页（每页最多 4 张），页数不设上限，项目之间绝不共用一页；
 * - 4 张项目默认 1 页；只有"短边 < 42mm"保护触发时才降成 3+1 两页（例外，不是默认）；
 * - 5–8 张平衡拆成 2 页；9 张以上按页数均分，不留只有一张的废页；
 * - 每页换一种排布，连续两页不用同一种；同一项目内同一种排布最多 2 次；
 * - **不用随机**：同样的输入永远得到同样的版面（预览＝最终），
 *   「换一种排版」只是换起始游标（seed），不是一个随机数。
 *
 * 纯逻辑、不碰 DOM：可以用 esbuild 编译后在 node 里离线推演版面。
 */

export interface LayoutItem {
  /** 宽高比 w/h */
  aspect: number
  /** 不放大上限：按 120DPI 算这张图最多能有多高（mm） */
  maxHmm: number
  /** 不放大上限：最多能有多宽（mm） */
  maxWmm: number
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface Placed extends Rect {
  /** 对应项目内的图片下标 */
  index: number
}

export type Corner = 'bl' | 'br' | 'tl' | 'tr'

export interface ProjectPlan {
  id: string
  /** 用于提示文案（"XX 项目的第 2 页…"），可缺省 */
  title?: string
  items: LayoutItem[]
}

export interface LayoutOpts {
  /** 版心宽 */
  contentW: number
  /** 版心高 */
  contentH: number
  /** 页脚（客户名 + 页码）高度 */
  footerH: number
  /** 项目文案区高度 */
  bandH: number
  /** 行/列间距 */
  gutter: number
  /** 每张图下方的说明高度，0 = 不显示 */
  captionH: number
  /** 每页最多几张（小项目默认值） */
  maxPerPage: number
  /**
   * 密度上限（用户在 4/6/8/10 里选）：所有项目的每页张数都在
   * 4 张与该上限之间（候选 4/5/6/8/10 中 ≤density 的档位）按版面质量自动择优。
   */
  density?: number
  /** 每个项目最多几页（默认不限） */
  maxPagesPerProject?: number
  /**
   * 单张照片短边下限（mm）。低于它就认为"排得太小"：
   * 先换版式；换完仍不达标就把这个情况报出来，不硬塞。
   */
  minShort?: number
  /** 起始游标。同一个 seed 永远得到同一份版面；换个 seed = 换一种排版 */
  seed?: number
}

export interface PlannedPage {
  /** 项目下标（对应传入的 projects 顺序） */
  project: number
  pageInProject: number
  pagesInProject: number
  /** 项目文案放在哪个角 */
  corner: Corner
  /** 本页使用的排布模板名（用于避免连续同构） */
  shape: string
  /** 图片区（相对版心左上角） */
  area: Rect
  /** 项目文案区（相对版心左上角） */
  band: Rect
  /** 本页图片，坐标已换算到版心坐标系 */
  images: Placed[]
  /** 本页第一张图在项目内的下标（图注用） */
  itemOffset: number
  /** 本页最短边（mm），42mm 保护的实际值 */
  minShort: number
  /** 图片占图片区面积的比例（0–1），调试与"版面是否发空"判断用 */
  fill: number
  /** 需要站主知道的情况（降级、偏小），没有就是 undefined */
  notice?: string
}

/** 短边保护默认值（用户定的 42mm） */
export const MIN_SHORT_MM = 42

/* ------------------------------------------------------------------ */
/* 基础排布：一行等高拼满、一列等宽堆叠                                  */
/* ------------------------------------------------------------------ */

/** 一行（可 1–3 张）：等高、贴边、拼满宽度；被"不放大"限制时居中 */
function rowOf(
  items: LayoutItem[],
  idx: number[],
  x: number,
  y: number,
  w: number,
  cap: number,
  gap = 0
): { rects: Placed[]; h: number } {
  let sum = 0
  for (const k of idx) sum += items[k].aspect
  if (sum <= 0) sum = 1

  // 横向并排也要留同等的间距；先扣掉间距再算行高，比例不变
  const gaps = gap * Math.max(0, idx.length - 1)
  let h = Math.max(1, w - gaps) / sum
  h = Math.min(h, cap)
  for (const k of idx) h = Math.min(h, items[k].maxHmm, items[k].maxWmm / items[k].aspect)

  const totalW = h * sum + gaps
  let cx = x + Math.max(0, (w - totalW) / 2)
  const rects = idx.map((k) => {
    const ww = h * items[k].aspect
    const r: Placed = { index: k, x: cx, y, w: ww, h }
    cx += ww + gap
    return r
  })
  return { rects, h }
}

/** 一列（可 1–3 张）：等宽堆叠，整体在可用高度内垂直居中 */
function colOf(
  items: LayoutItem[],
  idx: number[],
  x: number,
  y: number,
  w: number,
  h: number,
  gap: number
): { rects: Placed[] } {
  let sumInv = 0
  for (const k of idx) sumInv += 1 / items[k].aspect
  if (sumInv <= 0) sumInv = 1

  let ww = (h - gap * (idx.length - 1)) / sumInv
  ww = Math.min(ww, w)
  for (const k of idx) ww = Math.min(ww, items[k].maxWmm, items[k].maxHmm * items[k].aspect)

  const heights = idx.map((k) => ww / items[k].aspect)
  const total = heights.reduce((a, b) => a + b, 0) + gap * (idx.length - 1)
  let cy = y + Math.max(0, (h - total) / 2)
  const rects = idx.map((k, i) => {
    const r: Placed = { index: k, x: x + (w - ww) / 2, y: cy, w: ww, h: heights[i] }
    cy += heights[i] + gap
    return r
  })
  return { rects }
}

/** 把一张图放进一个格子：等比、居中、不放大 */
function fitInCell(it: LayoutItem, index: number, cell: Rect): Placed {
  let w = cell.w
  let h = w / it.aspect
  if (h > cell.h) {
    h = cell.h
    w = h * it.aspect
  }
  if (w > it.maxWmm) {
    w = it.maxWmm
    h = w / it.aspect
  }
  if (h > it.maxHmm) {
    h = it.maxHmm
    w = h * it.aspect
  }
  // 最后再收一次：任何分支都不能把图撑出单元格，比例保持不变
  const fit = Math.min(1, cell.w / w, cell.h / h)
  w *= fit
  h *= fit
  return { index, x: cell.x + (cell.w - w) / 2, y: cell.y + (cell.h - h) / 2, w, h }
}

/** 把一组矩形整体在高度 H 内垂直居中 */
function centerV(rects: Placed[], H: number): Placed[] {
  if (!rects.length) return rects
  const top = Math.min(...rects.map((r) => r.y))
  const bottom = Math.max(...rects.map((r) => r.y + r.h))
  const dy = (H - (bottom - top)) / 2 - top
  return rects.map((r) => ({ ...r, y: r.y + dy }))
}

/** 把一组矩形整体在宽度 W 内水平居中 */
function centerH(rects: Placed[], W: number): Placed[] {
  if (!rects.length) return rects
  const left = Math.min(...rects.map((r) => r.x))
  const right = Math.max(...rects.map((r) => r.x + r.w))
  const dx = (W - (right - left)) / 2 - left
  return rects.map((r) => ({ ...r, x: r.x + dx }))
}

type ShapeFn = (items: LayoutItem[], W: number, H: number, gap: number) => Placed[]

/* ---------------------------- 1 张 ---------------------------- */

const single: ShapeFn = (items, W, H) => {
  const { rects } = rowOf(items, [0], 0, 0, W, H)
  return centerV(rects, H)
}

/* ---------------------------- 2 张 ---------------------------- */

/** 左右并排 */
const twoSide: ShapeFn = (items, W, H, gap) => {
  const { rects } = rowOf(items, [0, 1], 0, 0, W, H, gap)
  return centerV(rects, H)
}

/** 上下叠放 */
const twoStack: ShapeFn = (items, W, H, gap) => {
  const cap = (H - gap) / 2
  const a = rowOf(items, [0], 0, 0, W, cap)
  const b = rowOf(items, [1], 0, 0, W, cap)
  const total = a.h + gap + b.h
  const y0 = (H - total) / 2
  return [{ ...a.rects[0], y: y0 }, { ...b.rects[0], y: y0 + a.h + gap }]
}

/**
 * 上下叠放·偏：不是 50/50 对半分，而是 62/38。
 * 2 张的页面只有三种基本排法，若两页连着都是"对半分"就会显得一路平推；
 * 这个偏分版填充率几乎不掉，但视觉重心明显不同，翻页就有节奏。
 */
const twoStackWeighed: ShapeFn = (items, W, H, gap) => {
  const usable = H - gap
  const a = rowOf(items, [0], 0, 0, W, usable * 0.62)
  const b = rowOf(items, [1], 0, 0, W, usable * 0.38)
  const total = a.h + gap + b.h
  const y0 = (H - total) / 2
  return [{ ...a.rects[0], y: y0 }, { ...b.rects[0], y: y0 + a.h + gap }]
}

/** 一大一小：左边大图撑满高度，右边小图居中（竖构图放 2 张时更透气） */
const twoBigSmall: ShapeFn = (items, W, H, gap) => {
  const bigW = (W - gap) * 0.7
  const smallW = W - gap - bigW
  const a = rowOf(items, [0], 0, 0, bigW, H)
  const b = rowOf(items, [1], bigW + gap, 0, smallW, H)
  return [...centerV(a.rects, H), ...centerV(b.rects, H)]
}

/* --------------------- 应急：整行叠放（全景专用） --------------------- */

/**
 * 全景（3:1 这种）塞进左右分栏会被压成窄条，短边掉到 20–30mm。
 * 这种图唯一正确的排法是**整行叠放**：每张都占满宽度，上下依次排。
 * 但它不适合普通比例（四张 3:2 会变成长条胶片），所以标为 emergency：
 * 只有常规版式全都过不了 42mm 时才启用。
 */
function rowStack(items: LayoutItem[], W: number, H: number, gap: number, n: number): Placed[] {
  const ch = (H - gap * (n - 1)) / n
  return items.slice(0, n).map((it, i) => fitInCell(it, i, { x: 0, y: i * (ch + gap), w: W, h: ch }))
}

const threeRows: ShapeFn = (items, W, H, gap) => rowStack(items, W, H, gap, 3)
const fourRows: ShapeFn = (items, W, H, gap) => rowStack(items, W, H, gap, 4)

/* ---------------------------- 3 张 ---------------------------- */

/** 上 1 下 2 */
const threeTop1: ShapeFn = (items, W, H, gap) => {
  const a = rowOf(items, [0], 0, 0, W, H * 0.56)
  const b = rowOf(items, [1, 2], 0, 0, W, H - a.h - gap, gap)
  const total = a.h + gap + b.h
  const y0 = (H - total) / 2
  return [
    ...a.rects.map((r) => ({ ...r, y: y0 })),
    ...b.rects.map((r) => ({ ...r, y: y0 + a.h + gap })),
  ]
}

/** 上 2 下 1 */
const threeTop2: ShapeFn = (items, W, H, gap) => {
  const a = rowOf(items, [0, 1], 0, 0, W, H * 0.5, gap)
  const b = rowOf(items, [2], 0, 0, W, H - a.h - gap)
  const total = a.h + gap + b.h
  const y0 = (H - total) / 2
  return [
    ...a.rects.map((r) => ({ ...r, y: y0 })),
    ...b.rects.map((r) => ({ ...r, y: y0 + a.h + gap })),
  ]
}

/** 左 1 大 + 右 2 */
const threeLeft1: ShapeFn = (items, W, H, gap) => {
  const lw = W * 0.58
  const left = colOf(items, [0], 0, 0, lw, H, gap)
  const right = colOf(items, [1, 2], lw + gap, 0, W - lw - gap, H, gap)
  return [...left.rects, ...right.rects]
}

/** 左 2 + 右 1 大 */
const threeLeft2: ShapeFn = (items, W, H, gap) => {
  const lw = W * 0.5
  const left = colOf(items, [0, 1], 0, 0, lw, H, gap)
  const right = colOf(items, [2], lw + gap, 0, W - lw - gap, H, gap)
  return [...left.rects, ...right.rects]
}

/** 横版里的三张竖图：左中右三列，严格对称 */
const threeCols: ShapeFn = (items, W, H, gap) => {
  const cw = (W - gap * 2) / 3
  return items.map((it, i) =>
    fitInCell(it, i, { x: i * (cw + gap), y: 0, w: cw, h: H })
  )
}

/* ---------------------------- 4 张 ---------------------------- */

/** 2×2（上排略高，避免呆板） */
const fourGrid: ShapeFn = (items, W, H, gap) => {
  const a = rowOf(items, [0, 1], 0, 0, W, H * 0.54, gap)
  const b = rowOf(items, [2, 3], 0, 0, W, H - a.h - gap, gap)
  const total = a.h + gap + b.h
  const y0 = (H - total) / 2
  return [
    ...a.rects.map((r) => ({ ...r, y: y0 })),
    ...b.rects.map((r) => ({ ...r, y: y0 + a.h + gap })),
  ]
}

/** 上 1 大 + 下 3（一大三小） */
const fourTop1: ShapeFn = (items, W, H, gap) => {
  const a = rowOf(items, [0], 0, 0, W, H * 0.5)
  const b = rowOf(items, [1, 2, 3], 0, 0, W, H - a.h - gap, gap)
  const total = a.h + gap + b.h
  const y0 = (H - total) / 2
  return [
    ...a.rects.map((r) => ({ ...r, y: y0 })),
    ...b.rects.map((r) => ({ ...r, y: y0 + a.h + gap })),
  ]
}

/** 上 3 + 下 1 大（三上一下） */
const fourTop3: ShapeFn = (items, W, H, gap) => {
  const b = rowOf(items, [3], 0, 0, W, H * 0.5)
  const a = rowOf(items, [0, 1, 2], 0, 0, W, H - b.h - gap, gap)
  const total = a.h + gap + b.h
  const y0 = (H - total) / 2
  return [
    ...a.rects.map((r) => ({ ...r, y: y0 })),
    ...b.rects.map((r) => ({ ...r, y: y0 + a.h + gap })),
  ]
}

/** 左 1 大 + 右 3 */
const fourLeft1: ShapeFn = (items, W, H, gap) => {
  const lw = W * 0.56
  const left = colOf(items, [0], 0, 0, lw, H, gap)
  const right = colOf(items, [1, 2, 3], lw + gap, 0, W - lw - gap, H, gap)
  return [...left.rects, ...right.rects]
}

/**
 * 左二右二 · 不等宽两列。
 * 和 2×2 的区别是**两列不同宽**：一边是大图、一边是配图，
 * 视觉重心偏一侧，翻页时才不会一页页都是"格子"。
 */
function unevenCols(items: LayoutItem[], W: number, H: number, gap: number, leftRatio: number): Placed[] {
  const lw = (W - gap) * leftRatio
  const rw = W - gap - lw
  const ch = (H - gap) / 2
  return [
    fitInCell(items[0], 0, { x: 0, y: 0, w: lw, h: ch }),
    fitInCell(items[1], 1, { x: 0, y: ch + gap, w: lw, h: ch }),
    fitInCell(items[2], 2, { x: lw + gap, y: 0, w: rw, h: ch }),
    fitInCell(items[3], 3, { x: lw + gap, y: ch + gap, w: rw, h: ch }),
  ]
}

/** 左窄右宽 */
const fourNarrowLeft: ShapeFn = (items, W, H, gap) => unevenCols(items, W, H, gap, 0.38)

/** 左宽右窄 */
const fourNarrowRight: ShapeFn = (items, W, H, gap) => unevenCols(items, W, H, gap, 0.62)

/**
 * 横版混排（横图 + 竖图混在一页）：竖图左右并排占满高度、横图在另一侧上下叠。
 *
 * 横版图片区很扁（约 267×142mm），2×2 会把竖图压成短边 35mm 的窄条；
 * 竖图本就该占满高度，横图则上下叠。搜索竖图区宽度占比（20%–80%），
 * 让四张图的最小短边最大。只在横版（扁页面）且横竖都有时启用，
 * 纯横/纯竖或竖版退回 2×2，不影响其它页面。
 */
const fourMixedOrient: ShapeFn = (items, W, H, gap) => {
  const tall = items.map((it, i) => ({ it, i })).filter((x) => x.it.aspect < 0.95)
  const wide = items.map((it, i) => ({ it, i })).filter((x) => x.it.aspect >= 0.95)
  // 只在横版（扁页面）且横竖混排时启用；纯横/纯竖/竖版退回 2×2
  if (W <= H || !tall.length || !wide.length) return fourGrid(items, W, H, gap)

  // 竖图左右并排（各占满一整列高度），横图在另一侧上下叠；
  // 搜索竖图区总宽占比，让四张图的最小短边最大。
  const build = (tallLeft: boolean): { rects: Placed[]; minShort: number } => {
    let best: Placed[] = []
    let bestMin = -1
    for (let p = 0.2; p <= 0.8; p += 0.01) {
      const tallW = (W - gap) * p
      const wideW = W - gap - tallW
      const tallCellW = (tallW - gap * (tall.length - 1)) / tall.length
      const wideCellH = (H - gap * (wide.length - 1)) / wide.length
      const rects: Placed[] = []
      tall.forEach((x, k) =>
        rects.push(
          fitInCell(x.it, x.i, { x: k * (tallCellW + gap), y: 0, w: tallCellW, h: H })
        )
      )
      wide.forEach((x, k) =>
        rects.push(
          fitInCell(x.it, x.i, {
            x: (tallLeft ? tallW + gap : 0),
            y: k * (wideCellH + gap),
            w: wideW,
            h: wideCellH,
          })
        )
      )
      // 竖图在左时上面已按左摆放；竖图在右需要把横图放左、竖图平移到右侧
      if (!tallLeft) {
        for (const r of rects) {
          if (tall.some((t) => t.i === r.index)) r.x += wideW + gap
        }
      }
      const m = Math.min(...rects.map((r) => Math.min(r.w, r.h)))
      if (m > bestMin) {
        bestMin = m
        best = rects
      }
    }
    return { rects: best, minShort: bestMin }
  }
  const a = build(true)
  const b = build(false)
  return (b.minShort > a.minShort ? b : a).rects
}

/* --------------------- 5 / 6 张（大项目每页 6 张） --------------------- */

/** 按 rows×cols 均分格子，每张等比居中放进格子（不裁切、不放大） */
function gridCells(items: LayoutItem[], W: number, H: number, gap: number, rows: number, cols: number): Placed[] {
  const cw = (W - gap * (cols - 1)) / cols
  const ch = (H - gap * (rows - 1)) / rows
  return items.slice(0, rows * cols).map((it, i) => {
    const r = Math.floor(i / cols)
    const c = i % cols
    return fitInCell(it, i, { x: c * (cw + gap), y: r * (ch + gap), w: cw, h: ch })
  })
}

/** 6 张：2 行 3 列 / 3 行 2 列 */
const sixGrid23: ShapeFn = (items, W, H, gap) => gridCells(items, W, H, gap, 2, 3)
const sixGrid32: ShapeFn = (items, W, H, gap) => gridCells(items, W, H, gap, 3, 2)
/** 6 张：左 1 大 + 右 5 竖叠 / 镜像 */
const sixLeft1: ShapeFn = (items, W, H, gap) => {
  const lw = W * 0.34
  const left = colOf(items, [0], 0, 0, lw, H, gap)
  const right = colOf(items, [1, 2, 3, 4, 5], lw + gap, 0, W - lw - gap, H, gap)
  return [...left.rects, ...right.rects]
}
const sixRight1: ShapeFn = (items, W, H, gap) => {
  const rw = W * 0.34
  const right = colOf(items, [5], W - rw, 0, rw, H, gap)
  const left = colOf(items, [0, 1, 2, 3, 4], 0, 0, W - rw - gap, H, gap)
  return [...left.rects, ...right.rects]
}

/* --------------------- 7–10 张（密度 8 / 10 档位） --------------------- */

/** N 张：上下两行（上行 top 张 + 下行其余），上行高度占 42%，整体垂直居中 */
function twoRowsN(items: LayoutItem[], W: number, H: number, gap: number, top: number): Placed[] {
  const n = items.length
  const a = rowOf(items, Array.from({ length: top }, (_, i) => i), 0, 0, W, H * 0.42, gap)
  const b = rowOf(items, Array.from({ length: n - top }, (_, i) => top + i), 0, 0, W, H - a.h - gap, gap)
  const total = a.h + gap + b.h
  const y0 = (H - total) / 2
  return [
    ...a.rects.map((r) => ({ ...r, y: y0 })),
    ...b.rects.map((r) => ({ ...r, y: y0 + a.h + gap })),
  ]
}

/** N 张：左右两列（左列 left 张 + 右列其余），等宽两列 */
function twoColsN(items: LayoutItem[], W: number, H: number, gap: number, left: number): Placed[] {
  const n = items.length
  const lw = (W - gap) / 2
  const a = colOf(items, Array.from({ length: left }, (_, i) => i), 0, 0, lw, H, gap)
  const b = colOf(items, Array.from({ length: n - left }, (_, i) => left + i), lw + gap, 0, lw, H, gap)
  return [...a.rects, ...b.rects]
}

/** 7 张：上 3 下 4 / 左 3 右 4 */
const sevenTop34: ShapeFn = (items, W, H, gap) => twoRowsN(items, W, H, gap, 3)
const sevenLeft34: ShapeFn = (items, W, H, gap) => twoColsN(items, W, H, gap, 3)
/** 8 张：2×4 / 4×2 / 左四右四 */
const eightGrid24: ShapeFn = (items, W, H, gap) => gridCells(items, W, H, gap, 2, 4)
const eightGrid42: ShapeFn = (items, W, H, gap) => gridCells(items, W, H, gap, 4, 2)
const eightLeft44: ShapeFn = (items, W, H, gap) => twoColsN(items, W, H, gap, 4)
/** 9 张：3×3 / 上 4 下 5 */
const nineGrid33: ShapeFn = (items, W, H, gap) => gridCells(items, W, H, gap, 3, 3)
const nineTop45: ShapeFn = (items, W, H, gap) => twoRowsN(items, W, H, gap, 4)
/** 10 张：2×5 / 5×2 / 左四右六 */
const tenGrid25: ShapeFn = (items, W, H, gap) => gridCells(items, W, H, gap, 2, 5)
const tenGrid52: ShapeFn = (items, W, H, gap) => gridCells(items, W, H, gap, 5, 2)
const tenLeft46: ShapeFn = (items, W, H, gap) => twoColsN(items, W, H, gap, 4)


/** 5 张：上 2 下 3 / 上 3 下 2（不等行高，避免空一行） */
function fiveTop(items: LayoutItem[], W: number, H: number, gap: number, top: number): Placed[] {
  const topH = H * 0.42
  const a = rowOf(items, Array.from({ length: top }, (_, i) => i), 0, 0, W, topH, gap)
  const b = rowOf(items, Array.from({ length: 5 - top }, (_, i) => top + i), 0, 0, W, H - a.h - gap, gap)
  const total = a.h + gap + b.h
  const y0 = (H - total) / 2
  return [
    ...a.rects.map((r) => ({ ...r, y: y0 })),
    ...b.rects.map((r) => ({ ...r, y: y0 + a.h + gap })),
  ]
}
const fiveTop23: ShapeFn = (items, W, H, gap) => fiveTop(items, W, H, gap, 2)
const fiveTop32: ShapeFn = (items, W, H, gap) => fiveTop(items, W, H, gap, 3)
/** 5 张：左 1 大 + 右 4 竖叠 */
const fiveLeft1: ShapeFn = (items, W, H, gap) => {
  const lw = W * 0.4
  const left = colOf(items, [0], 0, 0, lw, H, gap)
  const right = colOf(items, [1, 2, 3, 4], lw + gap, 0, W - lw - gap, H, gap)
  return [...left.rects, ...right.rects]
}

/* ------------------------------------------------------------------ */
/* 新增：满宽流式（justified 杂志式排版）                                */
/* ------------------------------------------------------------------ */

/**
 * 按给定的行切分（保持照片原始顺序）解算一个"满宽流式"布局：
 * 每行高度由该行图片的真实比例解出（尽量恰好拼满宽度），
 * 总高超出页面时整体等比收缩并垂直居中。
 *
 * 与固定比例版式（2×2 固定 0.54/0.46 等）的区别：行高跟着图片比例走，
 * 消除了"图片缩在格子正中间、四周留白"的散漫感，是杂志/画册的经典排法。
 */
function flowByPartition(
  items: LayoutItem[],
  W: number,
  H: number,
  gap: number,
  parts: number[]
): Placed[] {
  // 顺序切成若干行
  const rows: number[][] = []
  let idx = 0
  for (const n of parts) {
    rows.push(items.slice(idx, idx + n).map((_, k) => idx + k))
    idx += n
  }

  // 每行解算自然高度：宽度拼满 W，受"不放大"上限约束
  const rowHs = rows.map((row) => {
    const gaps = gap * (row.length - 1)
    const sum = row.reduce((s, k) => s + items[k].aspect, 0) || 1
    let h = Math.max(1, W - gaps) / sum
    for (const k of row) h = Math.min(h, items[k].maxHmm, items[k].maxWmm / items[k].aspect)
    return h
  })

  const total = rowHs.reduce((a, b) => a + b, 0) + gap * (rows.length - 1)
  const s = Math.min(1, H / Math.max(1, total))

  const rects: Placed[] = []
  let y = Math.max(0, (H - total * s) / 2)
  rows.forEach((row, ri) => {
    const h = rowHs[ri] * s
    const gaps = gap * (row.length - 1)
    const totalW = row.reduce((acc, k) => acc + h * items[k].aspect, 0) + gaps
    let cx = Math.max(0, (W - totalW) / 2)
    for (const k of row) {
      const w = h * items[k].aspect
      rects.push({ index: k, x: cx, y, w, h })
      cx += w + gap
    }
    y += h + gap
  })
  return rects
}

/** 各张数下的候选行切分：靠前的行数更少（图更大更整），平手时优先采用 */
const FLOW_PARTITIONS: Record<number, number[][]> = {
  2: [[2], [1, 1]],
  3: [
    [3],
    [1, 2],
    [2, 1],
    [1, 1, 1],
  ],
  4: [
    [4],
    [2, 2],
    [1, 3],
    [3, 1],
    [1, 2, 1],
    [2, 1, 1],
    [1, 1, 2],
    [1, 1, 1, 1],
  ],
  // 5 / 6 张（大项目每页）：靠前仍优先行数少
  5: [
    [2, 3],
    [3, 2],
    [5],
    [1, 4],
    [4, 1],
    [1, 1, 1, 1, 1],
  ],
  6: [
    [3, 3],
    [2, 2, 2],
    [6],
    [2, 4],
    [4, 2],
    [3, 2, 1],
    [1, 2, 3],
    [1, 1, 1, 1, 1, 1],
  ],
  // 7–10 张（密度 8/10 档位）：行数少优先，[N] 供横版竖图单行、[1×N] 供竖版横图单列
  7: [
    [3, 4],
    [4, 3],
    [7],
    [2, 3, 2],
    [1, 6],
    [1, 1, 1, 1, 1, 1, 1],
  ],
  8: [
    [4, 4],
    [3, 5],
    [5, 3],
    [8],
    [2, 4, 2],
    [1, 3, 4],
    [1, 1, 1, 1, 1, 1, 1, 1],
  ],
  9: [
    [3, 3, 3],
    [4, 5],
    [5, 4],
    [9],
    [2, 3, 4],
    [1, 8],
    [1, 1, 1, 1, 1, 1, 1, 1, 1],
  ],
  10: [
    [5, 5],
    [4, 6],
    [6, 4],
    [10],
    [3, 4, 3],
    [1, 9],
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  ],
}

/**
 * 满宽流式：枚举所有行切分，选填充率最高的一种（平手取行数更少、页更整的）。
 * 自成一组（相邻页不同款按组检查）。
 */
type FlowMode = 'normal' | 'noGrid' | 'onlyRow' | 'onlyCol'

/**
 * 满宽流式切分。parts 里每个数 = 那一行放几张：
 * - [4] = 一行 4 张（左右并排）
 * - [1,1,1,1] = 四行各 1 张（上下叠）
 * mode 用来限制"顺着图片方向"：
 * - onlyRow：只许一行并排（横版配竖图时用，竖图该左右排）
 * - onlyCol：只许每行一张地叠（竖版配横图时用，横图该上下叠）
 * - noGrid：只砍 [2,2] 田字（旧规则，保留兼容）
 */
function flowShapeImpl(items: LayoutItem[], W: number, H: number, gap: number, mode: FlowMode): Placed[] {
  let best: Placed[] = []
  let bestFill = -1
  let legalBest: Placed[] | null = null
  let legalFill = -1
  for (const parts of FLOW_PARTITIONS[items.length] ?? [[items.length]]) {
    if (mode === 'onlyRow' && parts.length !== 1) continue
    if (mode === 'onlyCol' && !parts.every((p) => p === 1)) continue
    if (mode === 'noGrid' && parts.length === 2 && parts[0] === 2 && parts[1] === 2) continue
    const rects = flowByPartition(items, W, H, gap, parts)
    const used = rects.reduce((s2, r) => s2 + r.w * r.h, 0)
    const f = used / Math.max(1, W * H)
    // 方向堆叠规则优先于填充率：有合规切分就绝不选违规切分（哪怕更满）
    if (!violatesStackRule(rects, items, W, H) && f > legalFill + 0.001) {
      legalFill = f
      legalBest = rects
    }
    if (f > bestFill + 0.001) {
      bestFill = f
      best = rects
    }
  }
  return legalBest ?? best
}

const flowShape: ShapeFn = (items, W, H, gap) => flowShapeImpl(items, W, H, gap, 'normal')
const flowShapeOnlyRow: ShapeFn = (items, W, H, gap) => flowShapeImpl(items, W, H, gap, 'onlyRow')
const flowShapeOnlyCol: ShapeFn = (items, W, H, gap) => flowShapeImpl(items, W, H, gap, 'onlyCol')

/* ------------------------------------------------------------------ */
/* 模板表                                                              */
/* ------------------------------------------------------------------ */

interface Template {
  name: string
  build: ShapeFn
  /** 应急版式：只在常规版式全都达不到 42mm 时才用 */
  emergency?: boolean
  /**
   * 同构组：镜像/近似同款的版式共用一个组名（如「左二右二·窄/宽」只是宽窄互换，
   * 视觉上是同一款）。相邻页不同款、同版 ≤2 次都按组检查，防止镜像对连排。
   * 不填则该版式自成一组（键为版式名）。
   */
  group?: string
}

const TEMPLATES: Record<number, Template[]> = {
  1: [{ name: '单张', build: single }],
  2: [
    { name: '左右并排', build: twoSide },
    { name: '上下叠放', build: twoStack, group: '上下叠放系' },
    { name: '上下叠放·偏', build: twoStackWeighed, group: '上下叠放系' },
    { name: '一大一小', build: twoBigSmall },
    { name: '满宽流式', build: flowShape, group: '满宽流式' },
  ],
  3: [
    { name: '上一下二', build: threeTop1, group: '上大下二' },
    { name: '上二下一', build: threeTop2, group: '上大下二' },
    { name: '左一右二', build: threeLeft1, group: '左大右二' },
    { name: '左二右一', build: threeLeft2, group: '左大右二' },
    { name: '满宽流式', build: flowShape, group: '满宽流式' },
    { name: '三行叠放', build: threeRows, emergency: true },
  ],
  4: [
    { name: '2×2', build: fourGrid },
    { name: '横竖混排', build: fourMixedOrient },
    { name: '一大三小', build: fourTop1, group: '一大三小' },
    { name: '三上一下', build: fourTop3, group: '一大三小' },
    { name: '左一右三', build: fourLeft1 },
    { name: '左二右二·窄', build: fourNarrowLeft, group: '左二右二' },
    { name: '左二右二·宽', build: fourNarrowRight, group: '左二右二' },
    { name: '满宽流式', build: flowShape, group: '满宽流式' },
    { name: '四行叠放', build: fourRows, emergency: true },
  ],
  5: [
    { name: '上二下三', build: fiveTop23, group: '五行格' },
    { name: '上三下二', build: fiveTop32, group: '五行格' },
    { name: '左一右四', build: fiveLeft1 },
    { name: '满宽流式', build: flowShape, group: '满宽流式' },
  ],
  6: [
    { name: '二行三列', build: sixGrid23, group: '六行格' },
    { name: '三行二列', build: sixGrid32, group: '六行格' },
    { name: '左一右五', build: sixLeft1, group: '左大右五' },
    { name: '右一左五', build: sixRight1, group: '左大右五' },
    { name: '满宽流式', build: flowShape, group: '满宽流式' },
  ],
  7: [
    { name: '上三下四', build: sevenTop34, group: '上三下四' },
    { name: '左三右四', build: sevenLeft34, group: '左三右四' },
    { name: '满宽流式', build: flowShape, group: '满宽流式' },
    { name: '七行叠放', build: (i, W, H, g) => rowStack(i, W, H, g, 7), emergency: true },
  ],
  8: [
    { name: '二行四列', build: eightGrid24, group: '二行四列' },
    { name: '四行二列', build: eightGrid42, group: '四行二列' },
    { name: '左四右四', build: eightLeft44, group: '左四右四' },
    { name: '满宽流式', build: flowShape, group: '满宽流式' },
    { name: '八行叠放', build: (i, W, H, g) => rowStack(i, W, H, g, 8), emergency: true },
  ],
  9: [
    { name: '三行三列', build: nineGrid33, group: '三行三列' },
    { name: '上四下五', build: nineTop45, group: '上四下五' },
    { name: '满宽流式', build: flowShape, group: '满宽流式' },
    { name: '九行叠放', build: (i, W, H, g) => rowStack(i, W, H, g, 9), emergency: true },
  ],
  10: [
    { name: '二行五列', build: tenGrid25, group: '二行五列' },
    { name: '五行二列', build: tenGrid52, group: '五行二列' },
    { name: '左四右六', build: tenLeft46, group: '左四右六' },
    { name: '满宽流式', build: flowShape, group: '满宽流式' },
    { name: '十行叠放', build: (i, W, H, g) => rowStack(i, W, H, g, 10), emergency: true },
  ],
}

type DirectionRule = 'portraitOnLandscape' | 'landscapeOnPortrait' | null

/**
 * 方向禁令（用户定的硬规则）：
 * - 横版页面 + 全是竖图 → 不许上下叠（竖图该左右并排，占满高度）
 * - 竖版页面 + 全是横图 → 不许左右排（横图该上下叠，铺满宽度）
 *
 * 只在"方向一边倒且与页面相反"时触发。混排（横竖都有）不禁：
 * 那种情况有专门的「横竖混排」版式，占比本来就高。
 * 同样张数、同样方向的判定用于板式和满宽流式的切分，保持一致。
 */
function directionRule(items: LayoutItem[], area: { w: number; h: number }): DirectionRule {
  if (!items.length) return null
  const landscape = area.w > area.h
  const allPortrait = items.every((it) => it.aspect < 0.95)
  const allLandscape = items.every((it) => it.aspect > 1.05)
  if (landscape && allPortrait) return 'portraitOnLandscape'
  if (!landscape && allLandscape) return 'landscapeOnPortrait'
  return null
}

/**
 * 各方向禁令下要剔除的固定模板（按几何主轴，不靠名字猜）：
 * - 横版全竖：剔除一切"多行叠放"结构 —— 竖图被横向切成条，画面很小。
 * - 竖版全横：剔除一切"多列并排"结构 —— 横图被纵向切成条，画面很小。
 * 2×2 / 横竖混排 / 满宽流式 在两种情况下都要特殊处理，单列在下面。
 */
const DROP_ON_PORTRAIT_IN_LANDSCAPE = new Set([
  '上下叠放', '上下叠放·偏',       // 2 张上下叠
  '上一下二', '上二下一',           // 3 张上下列
  '三行叠放',                       // 3 行
  '一大三小', '三上一下',           // 4 张上下列
  '四行叠放',                       // 4 行
  '上二下三', '上三下二',           // 5 张上下列
  '二行三列', '三行二列',           // 6 张多行格
  '左一右四', '左一右五', '右一左五', // 大图+多张竖叠（右/左列太挤，短边过小）
  '上三下四', '左三右四', '左四右四', '左四右六', // 7–10 张两行/两列结构（竖图会多行叠）
  '二行四列', '四行二列', '三行三列', '上四下五', '二行五列', '五行二列',
])
const DROP_ON_LANDSCAPE_IN_PORTRAIT = new Set([
  '左右并排', '一大一小',           // 2 张左右
  '左一右二', '左二右一',           // 3 张左右列
  '左一右三',                       // 4 张左大右三
  '左二右二·窄', '左二右二·宽',     // 4 张两列
  '二行三列', '三行二列',           // 6 张多行格（每行多张横图并排）
  '左一右四', '左一右五', '右一左五', // 多列结构
  '上三下四', '左三右四', '左四右四', '左四右六', // 7–10 张两行/两列结构（横图会多列排）
  '二行四列', '四行二列', '三行三列', '上四下五', '二行五列', '五行二列',
])
/** 两种禁令都要砍的田字系：2×2 本身、横竖混排（纯色时退回 2×2）、满宽流式[2,2] */
const GRID_TEMPLATES = new Set(['2×2', '横竖混排'])

/** 当前图组/页面下可用的模板（应用方向禁令） */
function templatesFor(items: LayoutItem[], area: { w: number; h: number }): Template[] {
  const base = TEMPLATES[items.length] ?? []
  const rule = directionRule(items, area)
  if (!rule) return base
  const drop = rule === 'portraitOnLandscape'
    ? DROP_ON_PORTRAIT_IN_LANDSCAPE
    : DROP_ON_LANDSCAPE_IN_PORTRAIT
  return base
    .filter((t) => !GRID_TEMPLATES.has(t.name) && !drop.has(t.name))
    .map((t) => {
      if (t.name !== '满宽流式') return t
      // 满宽流式也要顺方向：横版全竖只许左右并排，竖版全横只许上下叠
      const build = rule === 'portraitOnLandscape' ? flowShapeOnlyRow : flowShapeOnlyCol
      return { ...t, build }
    })
}

/**
 * 把一个项目的 N 张照片拆成若干页，每页最多 maxPerPage 张。
 *
 * - 5–8 张沿用原来的平衡拆法（3+2 / 3+3 / 4+3 / 4+4）；
 * - 9 张以上按页数均分，避免最后只剩一张的"废页"：
 *   9→3+3+3，13→4+3+3+3，24→4+4+4+4+4+4。
 *
 * maxPages 仍可选（兼容旧调用），默认不限页数。
 */
export function splitCounts(n: number, maxPerPage: number, maxPages = Infinity): number[] {
  if (n <= 0) return []
  if (n <= maxPerPage) return [Math.min(n, maxPerPage)]
  if (n <= 8 && maxPerPage === 4) {
    return [[3, 2], [3, 3], [4, 3], [4, 4]][n - 5]
  }

  const wanted = Math.ceil(n / maxPerPage)
  const pages = Math.min(maxPages, wanted)
  // 均分：base 页 + remainder 页各多一张，全部 ≤ maxPerPage
  const base = Math.floor(n / pages)
  const rest = n % pages
  const counts: number[] = []
  for (let i = 0; i < pages; i++) {
    const c = Math.min(maxPerPage, base + (i < rest ? 1 : 0))
    if (c > 0) counts.push(c)
  }
  return counts
}

/* ------------------------------------------------------------------ */
/* 单一版式的评估                                                      */
/* ------------------------------------------------------------------ */

interface Candidate {
  name: string
  /** 同构组键：镜像同款共用，防重复检查按组进行 */
  group: string
  rects: Placed[]
  /** 图片占图片区的面积比 */
  fill: number
  /** 本页最短边（mm） */
  minShort: number
  /** 是否被"不放大"上限卡住过（那种情况短边小是原图小，不是版面问题） */
  cappedBySource: boolean
  /** 模板在游标顺序里的位次，用于"平手时听游标" */
  order: number
  /** 应急版式（整行叠放）：只在常规版式全都不达标时启用 */
  emergency: boolean
  /** 违反"横版横图≤2行 / 竖版竖图≤2列"的新规则（所有页面都判，含混排） */
  illegalStack: boolean
}

/**
 * 区间聚类：把互相重叠的 [lo,hi] 合成一簇，返回簇数。
 * 用于数"横图占了几行 / 竖图占了几列"——重叠同一水平/垂直带算同一行/列。
 */
function bandCount(spans: Array<[number, number]>, eps = 0.5): number {
  if (!spans.length) return 0
  const sorted = [...spans].sort((a, b) => a[0] - b[0])
  let n = 1
  let hi = sorted[0][1]
  for (let i = 1; i < sorted.length; i++) {
    const [lo, h] = sorted[i]
    if (lo < hi - eps) hi = Math.max(hi, h)
    else {
      n++
      hi = h
    }
  }
  return n
}

/**
 * 一组矩形在某个轴上是否共用同一段公共区间（重叠才算"同一行/列带"）。
 * 用于逆势规则：横版里所有竖图必须左右并排（共享同一 y 带），
 * 竖版里所有横图必须上下叠放（共享同一 x 带）。
 */
function shareBand(spans: Array<[number, number]>, eps = 0.5): boolean {
  if (spans.length <= 1) return true
  let lo = -Infinity
  let hi = Infinity
  for (const [a, b] of spans) {
    lo = Math.max(lo, a)
    hi = Math.min(hi, b)
  }
  return hi - lo > eps
}

/**
 * 方向堆叠规则（用户定的硬规则，**所有页面都判，包括混排**）：
 * 1. 顺势：横版页面横图（aspect>1.05）上下 ≤2 行；竖版页面竖图（aspect<0.95）左右 ≤2 列；
 * 2. 逆势：横版页面竖图不能上下叠（必须左右并排）；竖版页面横图不能左右排（必须上下叠放）。
 * 判定基于实际排出的矩形几何，不靠模板名——混排、满宽流式、对称版式一视同仁。
 */
function violatesStackRule(rects: Placed[], items: LayoutItem[], W: number, H: number): boolean {
  const landscape = W > H
  const same: Array<[number, number]> = []
  const cross: Array<[number, number]> = []
  for (const r of rects) {
    const a = items[r.index]?.aspect ?? 1
    const isPortrait = a < 0.95
    const isLandscape = a > 1.05
    if (!isPortrait && !isLandscape) continue
    if (landscape) {
      const span: [number, number] = [r.y, r.y + r.h]
      if (isLandscape) same.push(span)
      else cross.push(span)
    } else {
      const span: [number, number] = [r.x, r.x + r.w]
      if (isPortrait) same.push(span)
      else cross.push(span)
    }
  }
  // 1) 顺势行列上限
  if (bandCount(same) > 2) return true
  // 2) 逆势必须同带（横版竖图不能上下叠 / 竖版横图不能左右排）
  if (!shareBand(cross)) return true
  return false
}

function evaluate(
  t: Template,
  items: LayoutItem[],
  W: number,
  H: number,
  gap: number,
  order: number
): Candidate {
  const rects = t.build(items, W, H, gap)
  // 版式解算失败（返回的矩形数对不上图数）一律视为不合法，绝不参与择优
  const complete = rects.length === items.length && items.length > 0
  const used = rects.reduce((sum, r) => sum + r.w * r.h, 0)
  let minShort = Infinity
  let cappedBySource = false
  for (const r of rects) {
    const it = items[r.index]
    // 宽或高顶到了"不放大"上限：这张图本来就小，短边小不算版面问题
    const capped = r.w >= it.maxWmm - 0.02 || r.h >= it.maxHmm - 0.02
    if (capped) cappedBySource = true
    else minShort = Math.min(minShort, Math.min(r.w, r.h))
  }
  return {
    name: t.name,
    group: t.group ?? t.name,
    rects,
    fill: used / Math.max(1, W * H),
    minShort: complete && Number.isFinite(minShort) ? minShort : 0,
    cappedBySource,
    order,
    emergency: Boolean(t.emergency),
    illegalStack: !complete || violatesStackRule(rects, items, W, H),
  }
}

/**
 * 这一组图能不能在同一个图片区里排下（短边不低于 minShort）。
 * 用于 4 张项目的"能不能挤一页"预判。
 */
export function fitsInOnePage(
  items: LayoutItem[],
  area: { w: number; h: number },
  gap: number,
  minShort: number
): boolean {
  const list = templatesFor(items, area)
  return list.some((t) => {
    const c = evaluate(t, items, area.w, area.h, gap, 0)
    return !c.illegalStack && c.minShort >= minShort - 0.01
  })
}

/* ------------------------------------------------------------------ */
/* 全部页面的规划                                                      */
/* ------------------------------------------------------------------ */

export function planBook(projects: ProjectPlan[], o: LayoutOpts): PlannedPage[] {
  const pages: PlannedPage[] = []
  const minShort = o.minShort ?? MIN_SHORT_MM

  const H = o.contentH - o.footerH
  const W = o.contentW
  /** 图片区高度：扣掉文案带和可能的两行图注 */
  const imgH = H - o.bandH - o.captionH * 2

  const seed = Math.abs(Math.floor(o.seed ?? 0))
  let shapeCursor = seed
  let prevShape = ''
  /** 最近两页用过的模板：同构扣分，让翻页有节奏 */
  const recentShapes: string[] = []

  /**
   * 选版式（确定性，无随机数）：
   *
   * 1. 常规版式全都不达标（短边 < 42mm）时，才放出"整行叠放"这种应急版式；
   * 2. 同一项目内同构组最多 2 次（镜像同款合计）；
   * 3. 42mm 优先：有达标的就不选不达标的；
   * 4. 填充率为主：只在"最好的一档（相差 ≤6%）"里挑，不为了换花样接受明显更空的版面；
   *    点了「换一种排版」（seed ≠ 0）时放宽到 15%，让按钮真的有效果；
   * 5. 这一档里若包含上一页用过的同构组，且档内还有别的组，就换掉它（相邻页不同款，
   *    按组比对：镜像对「窄/宽」「上/下互换」视觉同款，不许连排）；
   * 6. 前瞻一步：下一页若只剩一个组能达到 42mm（其余全不达标），而本页还有别的组可选，
   *    本页就避开它——否则下一页会被迫连排同款（42mm 硬底线 > 相邻不同款 > 填充率）；
   * 7. 档内按 seed 轮转起点 —— 这就是"换起始游标"。
   */
  /** 选款时的可变游标状态：试排各拆法要相互隔离，所以显式传进来 */
  interface PickState {
    prev: string
    recent: string[]
  }

  const pickTemplate = (
    count: number,
    items: LayoutItem[],
    area: Rect,
    usage: Map<string, number>,
    nextItems: LayoutItem[] | null,
    st: PickState
  ): Candidate => {
    const list = templatesFor(items, area)

    // 指定的对称版式：
    // 横版 + 恰好三张竖图 → 左中右三列；
    // 竖版 + 恰好三张横图 → 上中下三行。
    // 唯一例外：上一页刚用过同款时落回常规选款，避免连续两页完全一样。
    // 42mm 提示不在这里做：planBook 统一用 tpl.minShort 生成 notice，对称版式同样覆盖。
    const landscapePage = area.w > area.h
    const allPortrait = count === 3 && items.every((it) => it.aspect < 0.95)
    const allLandscape = count === 3 && items.every((it) => it.aspect > 1.05)
    if ((landscapePage && allPortrait) || (!landscapePage && allLandscape)) {
      const name = landscapePage ? '左中右·对称' : '上中下·对称'
      if (name !== st.prev) {
        const tpl: Template = { name, build: landscapePage ? threeCols : threeRows }
        const c = evaluate(tpl, items, area.w, area.h, o.gutter, 0)
        // 对称版式同样要过"横图≤2行 / 竖图≤2列"的新规则
        if (!c.illegalStack) {
          usage.set(c.group, (usage.get(c.group) ?? 0) + 1)
          return c
        }
      }
    }

    // 先剔除违反方向堆叠规则的版式；若有合规的就只用合规的，
    // 只有所有版式都违规（极端混排）才退回全集，避免排版崩掉。
    const evaluated: Candidate[] = list.map((t, k) =>
      evaluate(t, items, area.w, area.h, o.gutter, k)
    )
    // 解算失败（矩形少于图数）的版式直接丢弃，避免择优时丢图
    const complete = evaluated.filter((c) => c.rects.length === items.length)
    const legal = complete.filter((c) => !c.illegalStack)
    const all: Candidate[] = legal.length ? legal : complete

    // 1) 常规版式够不够 42mm？不够才允许应急的整行叠放
    const normal = all.filter((c) => !c.emergency)
    const normalFits = normal.some((c) => c.minShort >= minShort - 0.01)
    let pool = all.filter((c) => !c.emergency || !normalFits)

    // 2) 同一项目内同版式最多 2 次（按同构组计：镜像同款合计，不分开算）
    const fresh = pool.filter((c) => (usage.get(c.group) ?? 0) < 2)
    if (fresh.length) pool = fresh

    // 3) 短边 42mm 优先
    const bigEnough = pool.filter((c) => c.minShort >= minShort - 0.01)
    if (bigEnough.length) pool = bigEnough

    // 4) 相邻页不同款：**硬规则**，只要还有别的版式就换掉上一页那一款。
    //    按同构组比对——「左二右二·窄/宽」这类镜像对视觉上是同一款，不许连排。
    //    版式池里每种张数都至少有 3 个组，且都有"填充率接近"的替代
    //    （2 张有 上下叠放系 / 一大一小 / 左右并排），所以换款不必牺牲版面。
    const offPrev = pool.filter((c) => c.group !== st.prev)
    let finalTier = offPrev.length ? offPrev : pool

    // 5.5) 前瞻一步：下一页只剩一个组能达到 42mm 时，本页避开它（若本页还有别的组）。
    //      不看这一步，就会出现"本页占了下一页唯一的路，两页连排同款"。
    if (nextItems && nextItems.length) {
      const forcedNext = new Set<string>()
      const landscapeNext = area.w > area.h
      const allPortraitNext =
        nextItems.length === 3 && nextItems.every((it) => it.aspect < 0.95)
      const allLandscapeNext =
        nextItems.length === 3 && nextItems.every((it) => it.aspect > 1.05)
      if ((landscapeNext && allPortraitNext) || (!landscapeNext && allLandscapeNext)) {
        // 下一页会走对称版式的指定通道，组是确定的
        forcedNext.add(landscapeNext ? '左中右·对称' : '上中下·对称')
      } else {
        const nl = templatesFor(nextItems, area)
        const nextEvals = nl
          .map((t) => evaluate(t, nextItems, area.w, area.h, o.gutter, 0))
          .filter((c) => c.rects.length === nextItems.length)
        const nextLegal = nextEvals.filter((c) => !c.illegalStack)
        const evals = nextLegal.length ? nextLegal : nextEvals
        const normalNext = evals.filter((c) => !c.emergency)
        const normalNextFits = normalNext.some((c) => c.minShort >= minShort - 0.01)
        for (const c of evals) {
          if (c.emergency && normalNextFits) continue
          if (c.minShort >= minShort - 0.01) forcedNext.add(c.group)
        }
      }
      if (forcedNext.size === 1) {
        const blocked = [...forcedNext][0]
        // 组已被本页用到 2 次上限时，下一页本来就用不了它，无需避开
        const avoid =
          (usage.get(blocked) ?? 0) < 2 ? finalTier.filter((c) => c.group !== blocked) : finalTier
        if (avoid.length) finalTier = avoid
      }
    }

    // 6) 档内按 seed 轮转
    const len = list.length
    const rotate = (k: number) => ((k - seed) % len + len) % len
    // 默认几乎只看填充率（差 2% 以上就按填充率）；
    // 点了「换一种排版」（seed > 0）时放宽到 10%，让按钮真的能换出不同的版面，
    // 代价是可能比最优版空 8–9 个百分点，用户再点几下就能换回来。
    const tie = seed > 0 ? 0.1 : 0.02
    const ranked = [...finalTier].sort((a, b) => {
      const diff = b.fill - a.fill
      if (Math.abs(diff) > tie) return diff
      return rotate(a.order) - rotate(b.order)
    })
    const best = ranked[0]

    shapeCursor += 1
    usage.set(best.group, (usage.get(best.group) ?? 0) + 1)
    st.recent.unshift(best.group)
    st.recent.length = Math.min(st.recent.length, 2)
    return best
  }

  /**
   * 用给定拆法把一个项目排完。返回页面 + 这次排版产生的提示，
   * 不改外部共享状态（usage 与 st 都是调用方传进来的副本）。
   */
  const layoutWithCounts = (
    p: ProjectPlan,
    pi: number,
    counts: number[],
    usage: Map<string, number>,
    st: PickState
  ): { pages: PlannedPage[]; notices: number; illegalPages: number; minShortest: number; avgFill: number } => {
    const out: PlannedPage[] = []
    let notices = 0
    /** 被迫使用违规版式的页数（该张数下所有模板都违规时的兜底） */
    let illegalPages = 0
    let minShortest = Infinity
    let fillSum = 0
    let offset = 0
    counts.forEach((count, pj) => {
      const corner: Corner = 'br'
      const isTop = false
      const area: Rect = isTop ? { x: 0, y: o.bandH, w: W, h: imgH } : { x: 0, y: 0, w: W, h: imgH }
      const band: Rect = isTop
        ? { x: 0, y: 0, w: W, h: o.bandH }
        : { x: 0, y: H - o.bandH, w: W, h: o.bandH }

      const items = p.items.slice(offset, offset + count)
      // 下一页的图（同项目内）：供选款前瞻，避免本页把下一页唯一可行的组占掉
      const nextCount = pj + 1 < counts.length ? counts[pj + 1] : 0
      const nextItems =
        nextCount > 0 && offset + count + nextCount <= p.items.length
          ? p.items.slice(offset + count, offset + count + nextCount)
          : null
      const tpl = pickTemplate(count, items, area, usage, nextItems, st)
      st.prev = tpl.group
      if (tpl.illegalStack) illegalPages++

      const rects = tpl.rects.map((r) => ({ ...r, x: r.x + area.x, y: r.y + area.y }))

      let notice: string | undefined
      const short = Number.isFinite(tpl.minShort) ? Math.round(tpl.minShort) : null
      const name = p.title ? `「${p.title}」` : ''
      if (short !== null && short < minShort - 0.5) {
        let worst = { short: Infinity, aspect: 0 }
        for (const r of rects) {
          const m = Math.min(r.w, r.h)
          if (m < worst.short) worst = { short: m, aspect: items[r.index].aspect }
        }
        const ratio = worst.aspect >= 1 ? `${worst.aspect.toFixed(1)}:1` : `1:${(1 / worst.aspect).toFixed(1)}`
        if (rects.length === 1) {
          notice = `${name}这张图比例极端（${ratio}），单独一页也只有 ${short}mm 高：建议裁到 3:1 以内，或改横版`
        } else {
          const where = counts.length > 1 ? `第 ${pj + 1} 页` : ''
          notice = `${name}${where}有一张（${ratio}）短边只有 ${short}mm（低于 ${minShort}mm）：这一页张数已满，可减图或换版式`
        }
        notices++
      }
      if (Number.isFinite(tpl.minShort)) minShortest = Math.min(minShortest, tpl.minShort)
      fillSum += tpl.fill

      out.push({
        project: pi,
        pageInProject: pj,
        pagesInProject: counts.length,
        corner,
        shape: tpl.name,
        area,
        band,
        images: rects,
        itemOffset: offset,
        minShort: short ?? 0,
        fill: tpl.fill,
        notice,
      })

      offset += count
    })
    return {
      pages: out,
      notices,
      illegalPages,
      minShortest,
      avgFill: out.length ? fillSum / out.length : 0,
    }
  }

  /**
   * 拆法的评分：违规页最重 → 0 提示次之 → 短边大 → 填充率高 → 页数少。
   * 违规页 = 该张数下所有版式都违反方向堆叠规则、被迫兜底的页面；
   * 换一种拆法（每页少排几张）通常就能全合规，所以重罚让它自动降档。
   */
  const scoreOf = (r: {
    notices: number
    illegalPages: number
    minShortest: number
    avgFill: number
    pages: PlannedPage[]
  }) =>
    r.illegalPages * 100000 +
    r.notices * 10000 +
    (minShort - Math.min(r.minShortest, minShort)) * 100 +
    (1 - r.avgFill) * 1000 +
    r.pages.length

  projects.forEach((p, pi) => {
    if (!p.items.length) return
    const n = p.items.length
    const probe: Rect = { x: 0, y: 0, w: W, h: imgH }

    // 候选拆法（用户定的密度规则）：所有项目统一在 4 张与密度上限之间按版面质量
    // 自动择优——候选 = 4/5/6/8/10 中 ≤density 的档位。density=4 退化为固定每页 4 张。
    const density = o.density ?? 6
    const perCandidates = Array.from(
      new Set([4, 5, 6, 8, 10].filter((v) => v <= Math.max(4, Math.min(10, density))))
    )
    const candidates: { counts: number[]; splitFrom4: boolean }[] = []
    for (const per of perCandidates) {
      let counts = splitCounts(n, per, o.maxPagesPerProject)
      let splitFrom4 = false
      // 42mm 保护对"4 张挤一页"的唯一例外：拆成 3+1（只在真的能变大时拆）
      if (counts.length === 1 && n === 4 && !fitsInOnePage(p.items, probe, o.gutter, minShort)) {
        if (fitsInOnePage(p.items.slice(0, 3), probe, o.gutter, minShort)) {
          counts = [3, 1]
          splitFrom4 = true
        }
      }
      if (!candidates.some((c) => c.counts.join(',') === counts.join(','))) {
        candidates.push({ counts, splitFrom4 })
      }
    }

    // 试排：每种拆法用独立的 usage / 游标，互不污染；选评分最优的一种正式采用。
    let best: { pages: PlannedPage[]; usage: Map<string, number>; st: PickState; splitFrom4: boolean; score: number } | null = null
    for (const cand of candidates) {
      const trialUsage = new Map<string, number>()
      const trialState: PickState = { prev: prevShape, recent: [...recentShapes] }
      const trial = layoutWithCounts(p, pi, cand.counts, trialUsage, trialState)
      const score = scoreOf(trial)
      if (!best || score < best.score) {
        best = { pages: trial.pages, usage: trialUsage, st: trialState, splitFrom4: cand.splitFrom4, score }
      }
    }
    if (!best) return

    // 采用最优拆法：把它的提示文案补齐（4→3+1 例外专属提示），并同步游标状态
    if (best.splitFrom4 && best.pages.length > 0) {
      best.pages[0] = {
        ...best.pages[0],
        notice: `${p.title ? `「${p.title}」` : ''}4 张排一页时最小短边不足 ${minShort}mm，已改用 3+1 两页（预览里可核对）`,
      }
    }
    pages.push(...best.pages)
    prevShape = best.st.prev
    recentShapes.length = 0
    recentShapes.push(...best.st.recent)
  })

  return pages
}

/** 一页图片区实际占多高（调试/校验用） */
export function usedHeight(page: PlannedPage): number {
  if (!page.images.length) return 0
  const top = Math.min(...page.images.map((r) => r.y))
  const bottom = Math.max(...page.images.map((r) => r.y + r.h))
  return bottom - top
}

/** 水平居中用的占宽（调试/校验用） */
export function usedWidth(page: PlannedPage): number {
  if (!page.images.length) return 0
  const left = Math.min(...page.images.map((r) => r.x))
  const right = Math.max(...page.images.map((r) => r.x + r.w))
  return right - left
}

export { centerH, centerV }
