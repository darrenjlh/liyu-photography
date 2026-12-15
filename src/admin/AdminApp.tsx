import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Eye, EyeOff, Images, Loader2, RotateCcw, Save } from 'lucide-react'
import type { Category, ProjectMeta, WorksMetaPayload, Work } from '@/types'
import { workFolders, works as bakedWorks } from '@/data/works'
import { ViewToggle } from '@/backstage/ViewToggle'
import { CollapseTriangle, useCollapsedCats } from '@/backstage/collapse'
import { startPointerDrag, type DragFrame } from './dragSort'
import { ImageEditor } from './ImageEditor'

/**
 * /admin —— 作品管理后台（站主专用，登录门在 functions/admin.ts）。
 *
 * 能做的事：
 * · 按分类分组展示；组内拖拽/按钮调顺序（只在本组内生效，不影响别组）
 * · 下拉改分类、行内改名称/设计师/地址、隐藏项目
 * · 图片层：点「图片」进入 Lightroom 式编辑器（拖拽排序、设封面、隐藏单张）
 * 保存 = 整份清单（仍是一维数组）写入 Cloudflare KV，网站与 PDF 刷新即生效，不用重新构建。
 */

const CATEGORIES: { value: Category; label: string; labelEn: string }[] = [
  { value: 'architecture', label: '建筑空间', labelEn: 'Architecture' },
  { value: 'food', label: '美食静物', labelEn: 'Food' },
  { value: 'tourism', label: '文旅', labelEn: 'Tourism' },
  { value: 'event', label: '活动记录', labelEn: 'Event' },
]

/** 与 Row 里一致的分类兜底：没填 category 的按建筑空间处理 */
const catOf = (p: ProjectMeta): Category => CATEGORIES.find((c) => c.value === p.category)?.value ?? 'architecture'

type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; at: string }
  | { kind: 'error'; msg: string }

/** 构建期清单（"出厂设置"）：与 works.json 同源，立即渲染无等待 */
function bakedList(): ProjectMeta[] {
  return workFolders.map((f) => ({
    folder: f.folder,
    title: f.title,
    titleEn: f.titleEn,
    category: f.category,
    location: f.location,
    year: f.year,
    designer: f.designer,
    client: f.client,
    description: f.description,
  }))
}

/** 后台已保存清单 + 构建期清单合并：后台为准，新导入的项目追加在末尾 */
function mergeList(kv: ProjectMeta[] | null): ProjectMeta[] {
  const baked = bakedList()
  if (!kv?.length) return baked
  const known = new Set(baked.map((b) => b.folder))
  const out = kv.filter((p) => known.has(p.folder))
  const seen = new Set(out.map((p) => p.folder))
  for (const b of baked) if (!seen.has(b.folder)) out.push(b)
  return out
}

/** 封面缩略图：folder → 构建期第一张图 */
const coverMap: Record<string, string | undefined> = Object.fromEntries(
  (bakedWorks as Work[]).map((w) => [w._id, w.images[0]])
)

interface DragState {
  index: number
  offset: number
  insertion: number
  indicatorDoc: number
  containerDoc: number
}

interface GroupItem {
  p: ProjectMeta
  /** 该记录在全局一维清单 list 里的下标，用于回写 */
  gi: number
}

export default function AdminApp() {
  const { isCollapsed, toggle: toggleCat } = useCollapsedCats()
  const [list, setList] = useState<ProjectMeta[] | null>(null)
  const [kvError, setKvError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [save, setSave] = useState<SaveState>({ kind: 'idle' })
  const [editing, setEditing] = useState<string | null>(null)
  const baseline = useRef<string>('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch('/api/works', { credentials: 'same-origin' })
      const data: WorksMetaPayload = await r.json()
      if (data.error === 'KV_NOT_BOUND') setKvError('存储未绑定：网站仍正常显示，但保存功能不可用。需要在 Cloudflare 后台绑定 KV 命名空间 WORKS_KV。')
      else setKvError(data.error ?? null)
      const merged = mergeList(data.projects)
      setList(merged)
      baseline.current = JSON.stringify(merged)
    } catch {
      setSave({ kind: 'error', msg: '加载失败，请刷新重试' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const dirty = useMemo(
    () => list !== null && JSON.stringify(list) !== baseline.current,
    [list]
  )

  /** 按分类把一维清单拆成四组；组内顺序 = 全局数组里的相对顺序 */
  const groups = useMemo<{ cat: (typeof CATEGORIES)[number]; items: GroupItem[] }[]>(
    () => CATEGORIES.map((cat) => ({
      cat,
      items: list ? list.map((p, gi) => ({ p, gi })).filter(({ p }) => catOf(p) === cat.value) : [],
    })),
    [list]
  )

  /**
   * 组内移动：from/to 是本组内的序号，先映射回全局下标，再在全局数组上 splice。
   * 别的组只有绝对位置变化、相对顺序不变；前台按分类独立过滤，观感只受本组顺序影响。
   */
  const moveInGroup = useCallback((category: Category, from: number, to: number) => {
    setList((prev) => {
      if (!prev) return prev
      const gIdxs = prev.map((p, i) => ({ p, i })).filter(({ p }) => catOf(p) === category).map(({ i }) => i)
      if (from < 0 || from >= gIdxs.length || to < 0 || to >= gIdxs.length || from === to) return prev
      const gFrom = gIdxs[from]
      const gTo = gIdxs[to]
      const next = [...prev]
      const [item] = next.splice(gFrom, 1)
      next.splice(gTo, 0, item)
      return next
    })
  }, [])

  const patch = useCallback((gi: number, fields: Partial<ProjectMeta>) => {
    setList((prev) => {
      if (!prev || gi < 0 || gi >= prev.length) return prev
      const next = [...prev]
      const oldCat = catOf(next[gi])
      const patched = { ...next[gi], ...fields }
      next[gi] = patched
      /**
       * 改了类别就把该项目挪到新类别组的末尾，方便在新类别里一眼找到。
       * 前台按分类过滤，组内顺序 = 一维数组里的相对顺序，所以插到
       * 新类别最后一个成员之后即可；新类别暂时没人则放数组末尾。
       */
      if (fields.category !== undefined) {
        const newCat = catOf(patched)
        if (newCat !== oldCat) {
          const [moved] = next.splice(gi, 1)
          let insertAt = next.length
          for (let i = next.length - 1; i >= 0; i--) {
            if (catOf(next[i]) === newCat) {
              insertAt = i + 1
              break
            }
          }
          next.splice(insertAt, 0, moved)
        }
      }
      return next
    })
  }, [])

  const doSave = useCallback(async (overrideList?: ProjectMeta[]) => {
    if (!list) return
    const payload = overrideList ?? list
    setSave({ kind: 'saving' })
    try {
      const r = await fetch('/api/works', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projects: payload }),
      })
      const data = await r.json().catch(() => ({}))
      if (r.ok && data.ok) {
        baseline.current = JSON.stringify(payload)
        setSave({ kind: 'saved', at: new Date().toLocaleTimeString('zh-CN', { hour12: false }) })
      } else {
        const msg = data.msg || (data.error === 'KV_NOT_BOUND' ? '存储未绑定（KV_NOT_BOUND）' : `保存失败（HTTP ${r.status}）`)
        setSave({ kind: 'error', msg })
      }
    } catch {
      setSave({ kind: 'error', msg: '网络异常，保存失败' })
    }
  }, [list])

  const resetAll = useCallback(() => {
    if (!list) return
    if (!window.confirm('还原为构建期默认（清空所有后台修改：顺序/名称/分类/隐藏/图片排序全部恢复），确定？')) return
    void doSave([])
    setList(bakedList())
    setEditing(null)
  }, [list, doSave])

  /** 导出当前清单 JSON（含图片顺序/隐藏/介绍），留档或跨设备迁移 */
  const exportJson = useCallback(() => {
    if (!list) return
    const blob = new Blob([JSON.stringify({ projects: list }, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `works-meta-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }, [list])

  const importInputRef = useRef<HTMLInputElement>(null)

  /** 导入 JSON 清单：校验结构后立即保存（上一份自动进 KV 备份，可回滚） */
  const importJson = useCallback(
    async (file: File) => {
      try {
        const text = await file.text()
        const parsed = JSON.parse(text) as { projects?: unknown }
        if (!Array.isArray(parsed.projects)) {
          setSave({ kind: 'error', msg: '导入失败：文件里没有 projects 数组' })
          return
        }
        if (!window.confirm(`导入 ${parsed.projects.length} 个项目的清单并保存？当前清单会自动备份。`)) return
        const imported = parsed.projects as ProjectMeta[]
        setList(imported)
        baseline.current = JSON.stringify(imported)
        await doSave(imported)
      } catch {
        setSave({ kind: 'error', msg: '导入失败：JSON 解析错误' })
      }
    },
    [doSave]
  )

  const editingIdx = editing ? list?.findIndex((p) => p.folder === editing) ?? -1 : -1
  const editingMeta = editingIdx >= 0 && list ? list[editingIdx] : null

  if (loading || !list) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span className="ml-3 text-sm tracking-widest">加载中 LOADING…</span>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1100px] flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
          <div>
            <h1 className="font-display text-lg tracking-widest">作品管理 WORKS ADMIN</h1>
            <p className="mt-0.5 text-[11px] tracking-wider text-muted-foreground">
              {editing ? `正在编辑图片：${editingMeta?.title ?? editing}` : `${list.length} 个项目 · 按分类分组 · 组内顺序即网站显示顺序 · 保存后刷新立即生效`}
            </p>
          </div>
          <ViewToggle />
          <div className="ml-auto flex items-center gap-3">
            <button
              onClick={exportJson}
              className="border border-border px-3 py-2 text-xs tracking-wider text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
              title="下载当前清单 JSON 留档"
            >
              导出
            </button>
            <button
              onClick={() => importInputRef.current?.click()}
              className="border border-border px-3 py-2 text-xs tracking-wider text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
              title="导入之前导出的 JSON 清单并保存"
            >
              导入
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void importJson(f)
                e.target.value = ''
              }}
            />
            <a
              href="/logout"
              className="px-2 py-2 text-xs tracking-wider text-muted-foreground transition-colors hover:text-foreground"
              title="清除通行证并回到网站"
            >
              退出
            </a>
            <button
              onClick={resetAll}
              className="flex items-center gap-1.5 border border-border px-3 py-2 text-xs tracking-wider text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
              title="清空所有后台修改，恢复构建期默认"
            >
              <RotateCcw className="h-3.5 w-3.5" /> 还原默认
            </button>
            <button
              onClick={() => void doSave()}
              disabled={!dirty || save.kind === 'saving'}
              className={`flex items-center gap-1.5 px-5 py-2 text-xs tracking-[0.2em] transition-opacity ${
                dirty && save.kind !== 'saving'
                  ? 'bg-foreground text-background hover:opacity-85'
                  : 'cursor-not-allowed bg-muted text-muted-foreground'
              }`}
            >
              {save.kind === 'saving' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              {save.kind === 'saving' ? '保存中…' : '保存 SAVE'}
            </button>
          </div>
        </div>
        <div className="mx-auto flex max-w-[1100px] flex-wrap items-center gap-x-4 gap-y-1 px-5 pb-3 text-xs">
          {save.kind === 'saved' && <span className="text-emerald-600">✓ 已保存 {save.at}（网站刷新即生效）</span>}
          {save.kind === 'error' && <span className="text-red-500">✗ {save.msg}</span>}
          {!dirty && save.kind !== 'saved' && <span className="text-muted-foreground">无未保存修改</span>}
          {dirty && save.kind !== 'saving' && <span className="text-amber-600">● 有未保存修改（不会自动生效，点「保存」后生效）</span>}
        </div>
        {kvError && (
          <div className="border-t border-amber-500/30 bg-amber-500/10 px-5 py-2.5 text-xs text-amber-700 dark:text-amber-400">
            <div className="mx-auto max-w-[1100px]">⚠ {kvError}</div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-[1100px] px-5 py-6">
        {editing && editingMeta ? (
          <ImageEditor
            folder={editing}
            title={editingMeta.title ?? editing}
            meta={editingMeta}
            baked={(bakedWorks as Work[]).find((w) => w._id === editing)}
            onPatch={(fields) => patch(editingIdx, fields)}
            onBack={() => setEditing(null)}
          />
        ) : (
          <>
            <div className="space-y-9">
              {groups.map(({ cat, items }) => (
                <CategoryGroup
                  key={cat.value}
                  cat={cat}
                  items={items}
                  collapsed={isCollapsed(cat.value)}
                  onToggle={() => toggleCat(cat.value)}
                  onMove={moveInGroup}
                  onPatch={patch}
                  onEdit={(folder) => setEditing(folder)}
                />
              ))}
            </div>
            <p className="mt-8 text-[11px] leading-relaxed text-muted-foreground">
              提示：项目已按分类分组，按住行首 ⠿ 可在本组内上下拖动调顺序（只有拖到本组上下边缘才自动滚动），▲▼ 也可组内微调；
              点「图片」进入单项目编辑（拖缩略图排序、设封面、隐藏单张）；
              隐藏的项目/图片不删数据，随时可恢复；改「分类」下拉会把项目移到对应组，保存后生效。
              名称/地点留空则显示构建期默认值。
            </p>
          </>
        )}
      </main>
    </div>
  )
}

interface CategoryGroupProps {
  cat: (typeof CATEGORIES)[number]
  items: GroupItem[]
  collapsed: boolean
  onToggle: () => void
  onMove: (category: Category, from: number, to: number) => void
  onPatch: (gi: number, fields: Partial<ProjectMeta>) => void
  onEdit: (folder: string) => void
}

/** 单个分类分组：自己管理拖拽容器、指示线与指针拖拽状态，组内索引独立 */
function CategoryGroup({ cat, items, collapsed, onToggle, onMove, onPatch, onEdit }: CategoryGroupProps) {
  const listWrapRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<DragState | null>(null)

  const startRowDrag = useCallback(
    (i: number, e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      e.preventDefault()
      const wrap = listWrapRef.current
      if (!wrap) return
      const rows = Array.from(wrap.querySelectorAll<HTMLElement>('[data-row]'))
      if (rows.length < 2) return
      const containerDoc = wrap.getBoundingClientRect().top + window.scrollY
      startPointerDrag({
        axis: 'y',
        scrollEl: null,
        items: rows,
        dragIndex: i,
        pointer: e.clientY,
        onFrame: (f: DragFrame) => setDrag({ index: i, offset: f.offset, insertion: f.insertion, indicatorDoc: f.indicatorDoc, containerDoc }),
        onEnd: (ins) => {
          setDrag(null)
          if (ins != null && ins !== i) onMove(cat.value, i, ins)
        },
      })
    },
    [onMove, cat.value]
  )

  return (
    <section aria-label={`${cat.label}分类`}>
      <div className="mb-3 flex items-baseline gap-3 border-b border-border/70 pb-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? `展开${cat.label}` : `收起${cat.label}`}
          title={collapsed ? `展开${cat.label}` : `收起${cat.label}`}
          className="flex items-center gap-2 text-muted-foreground transition-colors hover:text-foreground"
        >
          <CollapseTriangle open={!collapsed} />
          <h2 className="font-display text-base tracking-widest text-foreground">{cat.label}</h2>
        </button>
        <span className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">{cat.labelEn}</span>
        <span className="ml-1 font-mono text-[11px] text-muted-foreground">{items.length}</span>
      </div>
      {collapsed ? null : items.length === 0 ? (
        <div className="border border-dashed border-border/70 px-4 py-6 text-center text-xs tracking-wider text-muted-foreground">
          暂无项目
        </div>
      ) : (
        <div ref={listWrapRef} className="relative space-y-2.5">
          {drag && (
            <div
              className="pointer-events-none absolute left-2 right-2 z-20 h-0.5 bg-foreground"
              style={{ top: drag.indicatorDoc - drag.containerDoc }}
            />
          )}
          {items.map(({ p, gi }, i) => (
            <Row
              key={p.folder}
              item={p}
              index={i}
              total={items.length}
              coverUrl={coverMap[p.folder]}
              isDragging={drag?.index === i}
              dragOffset={drag?.index === i ? drag.offset : 0}
              onMove={(from, to) => onMove(cat.value, from, to)}
              onPatch={(fields) => onPatch(gi, fields)}
              onEdit={() => onEdit(p.folder)}
              onHandleDown={(e) => startRowDrag(i, e)}
            />
          ))}
        </div>
      )}
    </section>
  )
}

interface RowProps {
  item: ProjectMeta
  index: number
  total: number
  coverUrl?: string
  isDragging: boolean
  dragOffset: number
  onMove: (from: number, to: number) => void
  onPatch: (fields: Partial<ProjectMeta>) => void
  onEdit: () => void
  onHandleDown: (e: React.PointerEvent) => void
}

function Row({ item, index, total, coverUrl, isDragging, dragOffset, onMove, onPatch, onEdit, onHandleDown }: RowProps) {
  const cat = CATEGORIES.find((c) => c.value === item.category) ?? CATEGORIES[0]
  return (
    <div
      data-row
      style={isDragging ? { transform: `translateY(${dragOffset}px)`, zIndex: 30, touchAction: 'none' } : undefined}
      className={`relative flex flex-wrap items-center gap-3 border bg-card px-4 py-3 transition-shadow ${
        isDragging ? 'z-30 border-foreground/50 shadow-lg ring-1 ring-foreground/40' : 'border-border/70'
      } ${item.hidden ? 'opacity-55' : ''}`}
    >
      <span
        onPointerDown={onHandleDown}
        className="cursor-grab select-none touch-none text-muted-foreground/60 active:cursor-grabbing"
        title="按住在本组内拖动调顺序"
      >
        ⠿
      </span>
      <span className="w-6 text-center font-mono text-xs text-muted-foreground">{String(index + 1).padStart(2, '0')}</span>

      <div className="flex flex-col gap-0.5">
        <button
          onClick={() => onMove(index, index - 1)}
          disabled={index === 0}
          className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-25"
          aria-label="组内上移"
        >▲</button>
        <button
          onClick={() => onMove(index, index + 1)}
          disabled={index === total - 1}
          className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-25"
          aria-label="组内下移"
        >▼</button>
      </div>

      {coverUrl ? (
        <img
          src={coverUrl}
          alt=""
          loading="lazy"
          className="h-9 w-14 shrink-0 border border-border/60 object-cover"
        />
      ) : (
        <div className="h-9 w-14 shrink-0 border border-dashed border-border/60" />
      )}

      <input
        value={item.title ?? ''}
        onChange={(e) => onPatch({ title: e.target.value })}
        placeholder="项目名"
        className="min-w-[140px] flex-1 border-b border-transparent bg-transparent px-1 py-1 text-sm outline-none transition-colors focus:border-foreground/40"
      />
      <input
        value={item.designer ?? ''}
        onChange={(e) => onPatch({ designer: e.target.value })}
        placeholder="设计师 by（可空）"
        className="min-w-[110px] w-[140px] border-b border-transparent bg-transparent px-1 py-1 text-sm text-muted-foreground outline-none transition-colors focus:border-foreground/40 focus:text-foreground"
      />
      <input
        value={item.location ?? ''}
        onChange={(e) => onPatch({ location: e.target.value })}
        placeholder="地址（城市 位置，可空）"
        className="min-w-[120px] w-[160px] border-b border-transparent bg-transparent px-1 py-1 text-sm text-muted-foreground outline-none transition-colors focus:border-foreground/40 focus:text-foreground"
      />
      <select
        value={cat.value}
        onChange={(e) => onPatch({ category: e.target.value as Category })}
        className="border border-border/70 bg-background px-2 py-1.5 text-xs outline-none"
      >
        {CATEGORIES.map((c) => (
          <option key={c.value} value={c.value}>{c.label} · {c.labelEn}</option>
        ))}
      </select>
      <button
        onClick={onEdit}
        className="flex shrink-0 items-center gap-1 border border-border/70 px-2 py-1.5 text-[10px] tracking-wider text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
        title="进入图片编辑：排序 / 封面 / 隐藏"
      >
        <Images className="h-3.5 w-3.5" /> 图片
      </button>
      <span className="min-w-[70px] text-right font-mono text-[10px] uppercase tracking-wider text-muted-foreground/70">
        {item.folder}
      </span>
      <button
        onClick={() => onPatch({ hidden: !item.hidden })}
        className="text-muted-foreground transition-colors hover:text-foreground"
        title={item.hidden ? '已隐藏（点击恢复显示）' : '显示中（点击隐藏）'}
        aria-label={item.hidden ? '恢复显示' : '隐藏'}
      >
        {item.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  )
}
