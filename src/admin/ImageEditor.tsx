import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Eye, EyeOff, Star } from 'lucide-react'
import type { ProjectMeta, Work } from '@/types'
import { startPointerDrag, type DragFrame } from './dragSort'

/**
 * 项目内图片排序编辑器（Lightroom 式）：
 * · 上方大图预览当前选中的图
 * · 下方胶卷窗格横向拖拽排序，挪到第一张 = 封面（网站与 PDF 的第一张）
 * · 每张可隐藏/显示（隐藏后网站、灯箱、PDF 都不出现）
 * 修改实时回写父级清单（点主界面的「保存 SAVE」后才真正生效）。
 */

interface ImageEditorProps {
  folder: string
  title: string
  meta: ProjectMeta
  baked: Work | undefined
  onPatch: (fields: Partial<ProjectMeta>) => void
  onBack: () => void
}

interface Pair {
  file: string
  url: string
  srcset?: string
}

/** 从 srcset 里挑出不小于 minW 的最小档地址（预取/大图用） */
function pickFromSrcset(srcset: string | undefined, minW: number): string | undefined {
  if (!srcset) return undefined
  let best: { url: string; w: number } | undefined
  for (const seg of srcset.split(',')) {
    const [url, w] = seg.trim().split(/\s+/)
    const width = parseInt(w, 10)
    if (url && Number.isFinite(width) && width >= minW && (!best || width < best.w)) {
      best = { url, w: width }
    }
  }
  return best?.url
}

export function ImageEditor({ folder, title, meta, baked, onPatch, onBack }: ImageEditorProps) {
  /** 构建期图片（文件名 + 地址），按后台已保存的顺序/隐藏初始化本地视图 */
  const pairs = useMemo<Pair[]>(() => {
    if (!baked) return []
    const base = baked.images.map((url, i) => ({
      url,
      file: baked._files?.[i] ?? `#${i + 1}`,
      srcset: baked.srcsets?.[i],
    }))
    let out: Pair[] = base
    if (meta.imageOrder?.length) {
      const byFile = new Map(base.map((p) => [p.file, p]))
      const ordered = meta.imageOrder.map((f) => byFile.get(f)).filter(Boolean) as Pair[]
      const set = new Set(meta.imageOrder)
      const rest = base.filter((p) => !set.has(p.file))
      out = [...ordered, ...rest]
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baked, folder])

  const [order, setOrder] = useState<string[]>(() => pairs.map((p) => p.file))
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(meta.hiddenImages ?? []))
  const [selected, setSelected] = useState(0)

  const orderedPairs = useMemo(() => {
    const byFile = new Map(pairs.map((p) => [p.file, p]))
    return order.map((f) => byFile.get(f)).filter(Boolean) as Pair[]
  }, [pairs, order])

  const stripRef = useRef<HTMLDivElement>(null)
  const thumbRefs = useRef<(HTMLElement | null)[]>([])
  const containerRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ index: number; offset: number; insertion: number; indicatorDoc: number; containerDoc: number } | null>(null)

  const commit = (nextOrder: string[], nextHidden: Set<string>) => {
    onPatch({
      imageOrder: nextOrder.length ? nextOrder : undefined,
      hiddenImages: nextHidden.size ? [...nextHidden] : undefined,
    })
  }

  const move = (from: number, to: number) => {
    const next = [...order]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    setOrder(next)
    // 选中态跟随被拖的图
    setSelected(to)
    commit(next, hidden)
  }

  const toggleHidden = (file: string) => {
    const next = new Set(hidden)
    if (next.has(file)) next.delete(file)
    else next.add(file)
    setHidden(next)
    commit(order, next)
  }

  const setCover = () => {
    const file = order[selected]
    if (selected === 0) return
    move(selected, 0)
    void file
  }

  const startThumbDrag = (i: number, e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    const items = thumbRefs.current.filter(Boolean) as HTMLElement[]
    if (items.length < 2) return
    const containerDoc = containerRef.current
      ? containerRef.current.getBoundingClientRect().left + window.scrollX
      : 0
    startPointerDrag({
      axis: 'x',
      scrollEl: stripRef.current,
      items,
      dragIndex: i,
      pointer: e.clientX,
      onFrame: (f: DragFrame) => setDrag({ index: i, offset: f.offset, insertion: f.insertion, indicatorDoc: f.indicatorDoc, containerDoc }),
      onEnd: (ins) => {
        setDrag(null)
        if (ins != null && ins !== i) move(i, ins)
      },
    })
  }

  const sel = orderedPairs[selected] ?? orderedPairs[0]
  const visibleCount = order.filter((f) => !hidden.has(f)).length

  /** 预取当前图左右各一张的 1600w 档：左右翻看零等待 */
  useEffect(() => {
    for (const n of [orderedPairs[selected - 1], orderedPairs[selected + 1]]) {
      if (!n) continue
      const img = new Image()
      img.src = pickFromSrcset(n.srcset, 1600) ?? n.url
    }
  }, [selected, orderedPairs])

  if (!baked || !pairs.length) {
    return (
      <div className="px-5 py-16 text-center text-sm text-muted-foreground">
        这个项目没有构建期图片（可能还没导入），无法编辑排序。
        <div className="mt-4">
          <button onClick={onBack} className="border border-border px-4 py-2 text-xs tracking-wider hover:border-foreground">
            ← 返回列表
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="pb-10">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-0 pt-1">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 border border-border px-3 py-2 text-xs tracking-wider text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> 返回项目列表
        </button>
        <h2 className="font-display text-lg tracking-wide">{title}</h2>
        <span className="text-xs text-muted-foreground">
          {visibleCount}/{order.length} 张显示 · 第一张 = 封面（网站与 PDF 首图）
        </span>
      </div>

      {/* 项目信息：介绍、年份、客户、英文名 */}
      <div className="mt-5 border border-border/70 bg-card px-4 py-4">
        <p className="text-[11px] tracking-[0.22em] text-muted-foreground">项目信息 INFO</p>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <label className="block text-xs text-muted-foreground">
            英文名 titleEn
            <input
              value={meta.titleEn ?? ''}
              onChange={(e) => onPatch({ titleEn: e.target.value })}
              placeholder="如 Sales Center"
              className="mt-1 w-full border border-border/70 bg-background px-2 py-1.5 text-sm text-foreground outline-none focus:border-foreground/40"
            />
          </label>
          <label className="block text-xs text-muted-foreground">
            年份 year
            <input
              value={meta.year ?? ''}
              onChange={(e) => onPatch({ year: e.target.value })}
              placeholder="如 2026"
              className="mt-1 w-full border border-border/70 bg-background px-2 py-1.5 text-sm text-foreground outline-none focus:border-foreground/40"
            />
          </label>
          <label className="block text-xs text-muted-foreground">
            客户 client（显示为 for xxx）
            <input
              value={meta.client ?? ''}
              onChange={(e) => onPatch({ client: e.target.value })}
              placeholder="如 大众点评"
              className="mt-1 w-full border border-border/70 bg-background px-2 py-1.5 text-sm text-foreground outline-none focus:border-foreground/40"
            />
          </label>
        </div>
        <label className="mt-3 block text-xs text-muted-foreground">
          项目介绍 description（卡片与 PDF 用）
          <textarea
            value={meta.description ?? ''}
            onChange={(e) => onPatch({ description: e.target.value })}
            rows={3}
            placeholder="留空则使用构建期默认介绍"
            className="mt-1 w-full border border-border/70 bg-background px-2 py-1.5 text-sm leading-relaxed text-foreground outline-none focus:border-foreground/40"
          />
        </label>
      </div>

      {/* 上：大图预览（1600/2400 档，不再拉原图；想看细节点"查看原图"） */}
      <div className="mt-5 flex min-h-[320px] items-center justify-center border border-border/70 bg-black/[0.03] px-4 py-6 md:px-10">
        {sel && (
          <img
            src={sel.url}
            srcSet={sel.srcset}
            sizes="(max-width: 768px) 100vw, 60vw"
            alt={sel.file}
            className={`max-h-[52vh] max-w-full object-contain transition-opacity ${hidden.has(sel.file) ? 'opacity-35' : ''}`}
          />
        )}
      </div>
      {sel && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="font-mono">{sel.file}</span>
          {selected === 0 && <span className="text-amber-600">★ 当前是封面</span>}
          {hidden.has(sel.file) && <span className="text-red-500">已隐藏（网站不显示）</span>}
          <div className="ml-auto flex gap-2">
            <a
              href={sel.url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 border border-border px-3 py-1.5 transition-colors hover:border-foreground hover:text-foreground"
              title="在新标签页打开原图（1.6-3MB，PDF 用这个质量）"
            >
              查看原图
            </a>
            <button
              onClick={setCover}
              disabled={selected === 0}
              className="flex items-center gap-1.5 border border-border px-3 py-1.5 transition-colors hover:border-foreground disabled:opacity-30"
            >
              <Star className="h-3.5 w-3.5" /> 设为封面
            </button>
            <button
              onClick={() => toggleHidden(sel.file)}
              className={`flex items-center gap-1.5 border px-3 py-1.5 transition-colors ${
                hidden.has(sel.file) ? 'border-foreground bg-foreground text-background' : 'border-border hover:border-foreground'
              }`}
            >
              {hidden.has(sel.file) ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              {hidden.has(sel.file) ? '恢复显示' : '隐藏此图'}
            </button>
          </div>
        </div>
      )}

      {/* 下：胶卷窗格 */}
      <div
        ref={stripRef}
        className="relative mt-6 flex gap-3 overflow-x-auto border border-border/70 bg-card px-3 py-3"
        style={{ scrollbarWidth: 'thin' }}
      >
        {orderedPairs.map((p, i) => {
          const isHidden = hidden.has(p.file)
          const isDrag = drag?.index === i
          return (
            <div key={p.file} className="relative shrink-0">
              <div
                ref={(el) => {
                  thumbRefs.current[i] = el
                }}
                onPointerDown={(e) => startThumbDrag(i, e)}
                onClick={() => setSelected(i)}
                style={
                  isDrag
                    ? { transform: `translateX(${drag!.offset}px)`, zIndex: 30, touchAction: 'none' }
                    : { touchAction: 'none' }
                }
                className={`relative cursor-grab select-none active:cursor-grabbing ${
                  isDrag ? 'shadow-lg ring-2 ring-foreground/60' : ''
                }`}
              >
                <img
                  src={p.url}
                  srcSet={p.srcset}
                  sizes="112px"
                  alt={p.file}
                  draggable={false}
                  decoding="async"
                  className={`h-20 w-28 border object-cover transition-opacity ${
                    isHidden ? 'border-dashed border-red-400/70 opacity-35' : 'border-transparent'
                  } ${selected === i ? 'outline outline-2 outline-offset-1 outline-foreground' : ''}`}
                />
                {i === 0 && (
                  <span className="absolute left-1 top-1 bg-amber-500 px-1 py-0.5 text-[9px] font-medium text-white">
                    封面
                  </span>
                )}
                {isHidden && (
                  <EyeOff className="absolute right-1 top-1 h-3.5 w-3.5 text-red-500" />
                )}
                <span className="block pt-0.5 text-center font-mono text-[9px] text-muted-foreground">
                  {String(i + 1).padStart(2, '0')}
                </span>
              </div>
            </div>
          )
        })}
        {drag && (
          <div
            className="pointer-events-none absolute top-2 h-[88px] w-0.5 bg-foreground"
            style={{ left: drag.indicatorDoc - drag.containerDoc }}
          />
        )}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
        拖动缩略图调顺序（靠近两端会自动滚动）· 点击选中查看大图 · 挪到第一张即为封面 ·
        隐藏的图以虚线红框显示，随时可恢复。所有修改点主界面的「保存 SAVE」后生效。
      </p>
    </div>
  )
}
