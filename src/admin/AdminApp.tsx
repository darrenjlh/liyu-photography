import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Eye, EyeOff, Loader2, RotateCcw, Save } from 'lucide-react'
import type { Category, ProjectMeta, WorksMetaPayload } from '@/types'
import { workFolders } from '@/data/works'
import { ViewToggle } from '@/backstage/ViewToggle'

/**
 * /admin —— 作品管理后台（站主专用，登录门在 functions/admin.ts）。
 *
 * 能做的事：拖拽/按钮调顺序、下拉改分类、行内改名称地址、隐藏项目。
 * 保存 = 整份清单写入 Cloudflare KV，网站与 PDF 刷新即生效，不用重新构建。
 * 图片不上传（二期），新项目仍走导入脚本 + 重新构建。
 */

const CATEGORIES: { value: Category; label: string; labelEn: string }[] = [
  { value: 'architecture', label: '建筑空间', labelEn: 'Architecture' },
  { value: 'food', label: '美食静物', labelEn: 'Food' },
  { value: 'tourism', label: '文旅', labelEn: 'Tourism' },
  { value: 'event', label: '活动记录', labelEn: 'Event' },
]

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

export default function AdminApp() {
  const [list, setList] = useState<ProjectMeta[] | null>(null)
  const [kvError, setKvError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [save, setSave] = useState<SaveState>({ kind: 'idle' })
  const [dragIndex, setDragIndex] = useState<number | null>(null)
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

  const move = useCallback((from: number, to: number) => {
    setList((prev) => {
      if (!prev || to < 0 || to >= prev.length) return prev
      const next = [...prev]
      const [item] = next.splice(from, 1)
      next.splice(to, 0, item)
      return next
    })
  }, [])

  const patch = useCallback((index: number, fields: Partial<ProjectMeta>) => {
    setList((prev) => {
      if (!prev) return prev
      const next = [...prev]
      next[index] = { ...next[index], ...fields }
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
    if (!window.confirm('还原为构建期默认（清空所有后台修改：顺序/名称/分类/隐藏全部恢复），确定？')) return
    void doSave([])
    setList(bakedList())
  }, [list, doSave])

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
      <header className="sticky top-0 z-10 border-b border-border/60 bg-background/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1100px] flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
          <div>
            <h1 className="font-display text-lg tracking-widest">作品管理 WORKS ADMIN</h1>
            <p className="mt-0.5 text-[11px] tracking-wider text-muted-foreground">
              {list.length} 个项目 · 顺序即网站显示顺序 · 保存后刷新网站立即生效
            </p>
          </div>
          <ViewToggle />
          <div className="ml-auto flex items-center gap-3">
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
        <div className="space-y-2.5">
          {list.map((p, i) => (
            <Row
              key={p.folder}
              item={p}
              index={i}
              total={list.length}
              onMove={move}
              onPatch={(fields) => patch(i, fields)}
              onDragStart={() => setDragIndex(i)}
              onDragEnter={() => {
                if (dragIndex !== null && dragIndex !== i) {
                  move(dragIndex, i)
                  setDragIndex(i)
                }
              }}
              onDragEnd={() => setDragIndex(null)}
              dragging={dragIndex === i}
            />
          ))}
        </div>
        <p className="mt-8 text-[11px] leading-relaxed text-muted-foreground">
          提示：隐藏的项目不删除数据，随时可再点眼睛恢复；新导入的项目会自动出现在列表末尾。
          名称/地点留空则显示构建期默认值。
        </p>
      </main>
    </div>
  )
}

interface RowProps {
  item: ProjectMeta
  index: number
  total: number
  dragging: boolean
  onMove: (from: number, to: number) => void
  onPatch: (fields: Partial<ProjectMeta>) => void
  onDragStart: () => void
  onDragEnter: () => void
  onDragEnd: () => void
}

function Row({ item, index, total, dragging, onMove, onPatch, onDragStart, onDragEnter, onDragEnd }: RowProps) {
  const cat = CATEGORIES.find((c) => c.value === item.category) ?? CATEGORIES[0]
  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragEnter={onDragEnter}
      onDragEnd={onDragEnd}
      className={`flex flex-wrap items-center gap-3 border border-border/70 bg-card px-4 py-3 transition-opacity ${
        dragging ? 'opacity-40' : ''
      } ${item.hidden ? 'opacity-55' : ''}`}
    >
      <span className="cursor-grab select-none text-muted-foreground/60" title="拖拽调顺序">⠿</span>
      <span className="w-6 text-center font-mono text-xs text-muted-foreground">{String(index + 1).padStart(2, '0')}</span>

      <div className="flex flex-col gap-0.5">
        <button
          onClick={() => onMove(index, index - 1)}
          disabled={index === 0}
          className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-25"
          aria-label="上移"
        >▲</button>
        <button
          onClick={() => onMove(index, index + 1)}
          disabled={index === total - 1}
          className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-25"
          aria-label="下移"
        >▼</button>
      </div>

      <input
        value={item.title ?? ''}
        onChange={(e) => onPatch({ title: e.target.value })}
        placeholder="项目名"
        className="min-w-[160px] flex-1 border-b border-transparent bg-transparent px-1 py-1 text-sm outline-none transition-colors focus:border-foreground/40"
      />
      <input
        value={item.designer ?? ''}
        onChange={(e) => onPatch({ designer: e.target.value })}
        placeholder="设计师 by（可空）"
        className="min-w-[120px] w-[150px] border-b border-transparent bg-transparent px-1 py-1 text-sm text-muted-foreground outline-none transition-colors focus:border-foreground/40 focus:text-foreground"
      />
      <input
        value={item.location ?? ''}
        onChange={(e) => onPatch({ location: e.target.value })}
        placeholder="地址（城市 位置，可空）"
        className="min-w-[140px] w-[180px] border-b border-transparent bg-transparent px-1 py-1 text-sm text-muted-foreground outline-none transition-colors focus:border-foreground/40 focus:text-foreground"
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
      <span className="min-w-[80px] text-right font-mono text-[10px] uppercase tracking-wider text-muted-foreground/70">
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
