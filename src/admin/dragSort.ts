/**
 * 指针拖拽排序控制器（列表纵轴 / 胶片横轴通用）。
 *
 * 为什么不用原生 HTML5 drag：它自带"幽灵幻影跟随鼠标 + 原位置半透明淡出"，
 * 手感差且松手后残留。这里用 Pointer Events 自己实现：
 * · 被拖项 1:1 跟随手指/鼠标（transform，无幻影、无淡出）
 * · 靠近容器边缘自动滚动（列表滚窗口、胶卷滚条自身）
 * · 松手瞬间落位，插入位置实时用指示线标出
 * · 拖动期间不重排 DOM，落位时一次性 move —— 无跳动
 */

export interface DragFrame {
  /** 被拖项相对静止位置的位移（px） */
  offset: number
  /** 落位槽序（把被拖项从原位摘出后，其余项形成的顺序里的插入点，0..n-1） */
  insertion: number
  /** 插入指示线的文档坐标（y 轴拖动 = top；x 轴拖动 = left） */
  indicatorDoc: number
}

interface DragConfig {
  axis: 'x' | 'y'
  /** 自动滚动目标：null = 窗口（window） */
  scrollEl: HTMLElement | null
  /** 当前视觉顺序的所有项元素（含被拖项）。拖动期间顺序不变 */
  items: HTMLElement[]
  dragIndex: number
  /** 按下时的 clientX（axis x）或 clientY（axis y） */
  pointer: number
  onFrame: (f: DragFrame) => void
  onEnd: (insertion: number | null) => void
}

const EDGE = 90
const MAX_SPEED = 22

/**
 * 边缘自动滚动速度（纯函数，便于回归测试）。
 * rel = 指针相对滚动容器可视区起点的偏移，必须是【视口坐标】差值；
 * 靠近起点(上/左边界) → 负速（向上/左滚）；靠近末端(下/右边界) → 正速；中间为 0。
 */
export function edgeScrollVelocity(rel: number, scrollSize: number, edge = EDGE, maxSpeed = MAX_SPEED): number {
  if (rel < edge) return -Math.round(maxSpeed * (1 - Math.max(rel, 0) / edge))
  if (rel > scrollSize - edge) return Math.round(maxSpeed * (1 - Math.min(scrollSize - rel, edge) / edge))
  return 0
}

export function startPointerDrag(cfg: DragConfig): void {
  const { axis, scrollEl, items, dragIndex, pointer: startPointer, onFrame, onEnd } = cfg
  if (items.length < 2 || dragIndex < 0 || dragIndex >= items.length) {
    onEnd(null)
    return
  }

  const horizontal = axis === 'x'
  const winScroll = horizontal ? window.scrollX : window.scrollY
  const elScroll = scrollEl ? (horizontal ? scrollEl.scrollLeft : scrollEl.scrollTop) : 0
  const scrollTotal = winScroll + elScroll

  // 起始测量：文档坐标（滚动不影响），拖动期间布局不变，测一次即可
  const docStarts: number[] = []
  const sizes: number[] = []
  for (const el of items) {
    const r = el.getBoundingClientRect()
    docStarts.push((horizontal ? r.left : r.top) + scrollTotal)
    sizes.push(horizontal ? r.width : r.height)
  }
  const startCenter = docStarts[dragIndex] + sizes[dragIndex] / 2

  // 插槽序（不含被拖项）：用于算指示线位置
  const slotItems = items.map((_, i) => i).filter((i) => i !== dragIndex)

  let curPointer = startPointer
  let raf = 0
  let ended = false

  /** 由当前指针位置计算位移与落位（每帧与松手时共用，避免快速松手用到过期值） */
  const computeState = (): DragFrame => {
    const curWinScroll = horizontal ? window.scrollX : window.scrollY
    const curElScroll = scrollEl ? (horizontal ? scrollEl.scrollLeft : scrollEl.scrollTop) : 0
    const scrollDelta = curWinScroll + curElScroll - scrollTotal
    const offset = curPointer - startPointer + scrollDelta
    const center = startCenter + offset

    const ins = slotItems.filter((i) => docStarts[i] + sizes[i] / 2 < center).length

    let indicatorDoc: number
    if (ins === 0) {
      indicatorDoc = docStarts[slotItems[0]] - 6
    } else {
      const j = slotItems[ins - 1]
      indicatorDoc = docStarts[j] + sizes[j] + 6
    }
    return { offset, insertion: ins, indicatorDoc }
  }

  const tick = () => {
    if (ended) return

    // —— 自动滚动：拖到边缘时朝边缘方向滚，速度随深入程度加大 ——
    // 关键：curPointer 来自 e.clientY / e.clientX，是【视口坐标】；不能再减 window.scrollY/X，
    // 否则页面滚过一段后 rel 被算成巨大负值，中间位置也被误判成贴上边界而自动滚动。
    // scrollStart / scrollSize 同样取视口坐标（getBoundingClientRect + innerWidth/Height），两者同系。
    const pointerClient = curPointer
    const viewSize = horizontal ? window.innerWidth : window.innerHeight
    const scrollStart = horizontal
      ? (scrollEl ? scrollEl.getBoundingClientRect().left : 0)
      : (scrollEl ? scrollEl.getBoundingClientRect().top : 0)
    const scrollSize = scrollEl
      ? (horizontal ? scrollEl.getBoundingClientRect().width : scrollEl.getBoundingClientRect().height)
      : viewSize
    const rel = pointerClient - scrollStart
    const v = edgeScrollVelocity(rel, scrollSize)
    if (v !== 0) {
      if (scrollEl) {
        if (horizontal) scrollEl.scrollLeft += v
        else scrollEl.scrollTop += v
      } else {
        window.scrollBy(0, v)
      }
    }

    onFrame(computeState())
    raf = requestAnimationFrame(tick)
  }

  const onMove = (e: PointerEvent) => {
    curPointer = horizontal ? e.clientX : e.clientY
  }
  const finish = (e: Event) => {
    if (ended) return
    ended = true
    cancelAnimationFrame(raf)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', finish)
    window.removeEventListener('pointercancel', finish)
    document.body.style.userSelect = prevUserSelect
    // 松手瞬间同步重算落位：快速拖放时不依赖 rAF 是否来得及跑
    if (e.type === 'pointercancel') {
      onEnd(null)
      return
    }
    onEnd(computeState().insertion)
  }

  const prevUserSelect = document.body.style.userSelect
  document.body.style.userSelect = 'none'
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', finish)
  window.addEventListener('pointercancel', finish)
  raf = requestAnimationFrame(tick)
}
