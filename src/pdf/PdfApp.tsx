import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Work } from '@/types'
import { useSiteSettings } from '@/hooks/useSiteSettings'
import { useWorks } from '@/hooks/useWorks'
import { ViewToggle } from '@/backstage/ViewToggle'
import { CollapseTriangle, useCollapsedCats } from '@/backstage/collapse'
import {
  buildFilename,
  downloadBlob,
  generatePortfolio,
  type DocTexts,
  type GenerateResult,
  type Orientation,
  type PdfItem,
  type PdfProject,
  type ProgressInfo,
} from './generate'
import { pickFromSrcset, type Quality } from './images'
import { buildZip, sanitizeZipName, type ZipEntry } from './zip'
import {
  buildBackup,
  countTouched,
  COPY_KEY,
  COPY_VERSION,
  isTouched,
  mergeProjectCopy,
  mergeTexts,
  parseBackup,
  parseCopy,
  type CopyStore,
  type ProjectCopyFields,
} from './copy'

/** 分类顺序与后台 /admin 完全一致 */
const CATEGORIES: { value: Work['category']; label: string; labelEn: string }[] = [
  { value: 'architecture', label: '建筑空间', labelEn: 'Architecture' },
  { value: 'food', label: '美食静物', labelEn: 'Food' },
  { value: 'tourism', label: '文旅', labelEn: 'Tourism' },
  { value: 'event', label: '活动记录', labelEn: 'Event' },
]

/** 选择与设置 */
const BOOK_KEY = 'liyu-pdf-book-v2'

/** 一页最多 4 张；密度上限可选 4/6/8/10，每页张数在 4 张与上限之间自动择优 */
const MAX_PER_PAGE = 4
const LOCAL_ID = 'local'

interface LocalImage {
  key: string
  url: string
  name: string
  file: File
}

interface UiOptions {
  quality: Quality
  captions: boolean
  intro: boolean
  orientation: Orientation
  /**
   * 密度上限（4/6/8/10，用户可选、会记住）：每页张数在 4 张与该上限之间
   * 按版面质量自动择优。替代了原来的「换一种排版」变体按钮。
   */
  density: number
}

const DEFAULT_OPTIONS: UiOptions = {
  quality: 'wechat',
  captions: false,
  intro: true,
  orientation: 'p',
  density: 6,
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="3">
      <path d="M20 6L9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function stripExt(name: string) {
  return name.replace(/\.[^.]+$/, '')
}

/**
 * 预估页数区间。密度上限下每页张数在 4 张与上限之间按版面择优，
 * 只看张数无法预知会选哪档，所以给出 [最少, 最多]：
 * 最少 = 每页装到密度上限、最多 = 每页 4 张。
 */
function pageRange(count: number, density: number): [number, number] {
  if (count <= 0) return [0, 0]
  if (count <= MAX_PER_PAGE) return [1, 1]
  return [Math.ceil(count / Math.max(MAX_PER_PAGE, density)), Math.ceil(count / MAX_PER_PAGE)]
}

export default function PdfApp() {
  const { works, status } = useWorks()
  const settings = useSiteSettings()
  const { isCollapsed, toggle: toggleCat } = useCollapsedCats()

  const [picked, setPicked] = useState<string[]>([])
  const [coverKey, setCoverKey] = useState('')
  const [localImages, setLocalImages] = useState<LocalImage[]>([])
  const [options, setOptions] = useState<UiOptions>(DEFAULT_OPTIONS)
  const [client, setClient] = useState('')
  /** 只存"用户动过的字段"：键不存在才回退默认，空串 = 用户主动清空 */
  const [fields, setFields] = useState<Partial<DocTexts>>({})
  const [projectCopy, setProjectCopy] = useState<Record<string, ProjectCopyFields>>({})
  const [expanded, setExpanded] = useState<string>('')
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [hasSavedCopy, setHasSavedCopy] = useState(false)
  const [copyDirty, setCopyDirty] = useState(false)
  const [migrated, setMigrated] = useState(false)
  /** 「恢复默认」第一下只上膛，第二下才真恢复 */
  const [resetArmed, setResetArmed] = useState(false)
  const [copyNotice, setCopyNotice] = useState('')

  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<ProgressInfo | null>(null)
  const [result, setResult] = useState<GenerateResult | null>(null)
  const [error, setError] = useState('')
  const [previewUrl, setPreviewUrl] = useState('')
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null)

  /** 「下载图片」打包状态：与生成 PDF 的 busy 分开，互不影响 */
  const [zipBusy, setZipBusy] = useState(false)
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null)
  const [zipNotice, setZipNotice] = useState('')

  const fileRef = useRef<HTMLInputElement>(null)
  const copyFileRef = useRef<HTMLInputElement>(null)
  /**
   * 本会话创建过的 blob URL。
   * 用 Set 记账而不是从 state 里反查：state 是异步的，effect 里拿到的可能是上一帧；
   * 而且同一个 URL 只 revoke 一次，避免"重复 revoke"或"revoke 了仍在显示的图"（会变白图）。
   */
  const createdUrls = useRef<Set<string>>(new Set())
  const revokeUrl = (url: string) => {
    if (!createdUrls.current.has(url)) return
    createdUrls.current.delete(url)
    URL.revokeObjectURL(url)
  }
  /**
   * 读盘完成标记。必须用 state 而不是 ref：
   * ref 在同一个提交里立刻生效，会让"写盘"的 effect 拿着**读盘前的空值**先写一次，
   * 把用户上次的选择覆盖成空（刷新就丢勾选）。state 要等下一次渲染才为 true，
   * 而那次渲染里 picked 已经是读出来的值了。
   */
  const [bookReady, setBookReady] = useState(false)
  const copyHydrated = useRef(false)

  /** 默认文案（网站设置）。它只是"底"：用户没动过的字段才显示它 */
  const defaults = useMemo<DocTexts>(
    () => ({
      name: settings.heroTitle || 'Leo Jiang',
      credential: settings.credential ?? '',
      paragraphs: settings.aboutParagraphs ?? [],
      email: settings.email ?? '',
      wechat: settings.wechat ?? '',
    }),
    [settings]
  )
  const defaultsRef = useRef(defaults)
  defaultsRef.current = defaults

  /** 界面上看到的文案 = 默认值 + 用户字段覆盖 */
  const texts = useMemo(() => mergeTexts(defaults, fields), [defaults, fields])

  /* ---------------- 读取本地保存的选择 ---------------- */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(BOOK_KEY)
      if (raw) {
        const p = JSON.parse(raw) as {
          picked?: string[]
          options?: Partial<UiOptions>
          coverKey?: string
          client?: string
        }
        if (Array.isArray(p.picked)) setPicked(p.picked.filter((k) => typeof k === 'string'))
        if (p.options) setOptions((o) => ({ ...o, ...p.options }))
        if (typeof p.coverKey === 'string') setCoverKey(p.coverKey)
        if (typeof p.client === 'string') setClient(p.client)
      }
    } catch {
      /* 本地存储坏了就当没存过 */
    }
    setBookReady(true)
  }, [])

  /* ---------------- 读取用户保存过的文案 ---------------- */
  useEffect(() => {
    const raw = (() => {
      try {
        return localStorage.getItem(COPY_KEY)
      } catch {
        return null /* 隐私模式读不到，当没存过 */
      }
    })()
    const { store, migrated: isOld } = parseCopy(raw, defaultsRef.current)
    if (raw) {
      setFields(store.fields)
      setProjectCopy(store.projects)
      setHasSavedCopy(true)
      if (store.savedAt) setSavedAt(store.savedAt)
      if (isOld) {
        setMigrated(true)
        setCopyDirty(true) // 旧格式立刻重写一遍成 v2
      }
    }
    copyHydrated.current = true
  }, [])

  useEffect(() => {
    if (!bookReady) return
    try {
      localStorage.setItem(BOOK_KEY, JSON.stringify({ picked, options, coverKey, client }))
    } catch {
      /* 隐私模式下可能写不进去 */
    }
  }, [bookReady, picked, options, coverKey, client])

  /**
   * 文案有改动才写盘。
   * 写的永远是「用户动过的字段」，不是整份快照 —— 这样后台文案更新后，
   * 你没动过的字段会跟着变，动过的保持你的版本。
   */
  useEffect(() => {
    if (!copyHydrated.current || !copyDirty) return
    try {
      const payload: CopyStore = {
        version: COPY_VERSION,
        fields,
        projects: projectCopy,
        savedAt: Date.now(),
      }
      localStorage.setItem(COPY_KEY, JSON.stringify(payload))
      setSavedAt(payload.savedAt)
    } catch {
      /* 忽略 */
    }
  }, [fields, projectCopy, copyDirty])

  // 改设置或文案就丢弃上一次结果，避免提示与实物对不上
  useEffect(() => {
    setResult(null)
  }, [options, client, texts, projectCopy, picked, coverKey])

  // 「恢复默认」上膛后 5 秒没再点就自动收回，避免误触
  useEffect(() => {
    if (!resetArmed) return
    const t = window.setTimeout(() => setResetArmed(false), 5000)
    return () => window.clearTimeout(t)
  }, [resetArmed])

  /** 离开页面时，把还没释放的 blob 全清掉 */
  useEffect(() => {
    const urls = createdUrls.current
    return () => {
      for (const u of urls) URL.revokeObjectURL(u)
      urls.clear()
    }
  }, [])
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  /* ---------------- 数据组装 ---------------- */

  const projects = useMemo<PdfProject[]>(() => {
    const out: PdfProject[] = []
    for (const id of picked) {
      if (id === LOCAL_ID) {
        if (!localImages.length) continue
        const localCopy = mergeProjectCopy({ title: '本地图片', description: '' }, projectCopy[LOCAL_ID])
        out.push({
          id: LOCAL_ID,
          title: localCopy.title.trim(),
          description: localCopy.description.trim(),
          items: localImages.map((l) => ({
            key: l.key,
            file: l.file,
            url: l.url,
            title: stripExt(l.name),
            thumb: l.url,
          })),
        })
        continue
      }
      const w = works.find((x) => x._id === id)
      if (!w) continue
      const merged = mergeProjectCopy(
        { title: w.title, titleEn: w.titleEn, description: w.description },
        projectCopy[id]
      )
      out.push({
        id,
        title: merged.title.trim(),
        titleEn: merged.titleEn.trim(),
        description: merged.description.trim(),
        location: w.location,
        year: w.year,
        designer: w.designer,
        items: w.images.map((url, i) => ({
          key: `${w._id}~${i}`,
          url,
          srcset: w.srcsets?.[i],
          title: w.title,
          titleEn: w.titleEn,
          location: w.location,
          year: w.year,
          designer: w.designer,
          // 缩略图用 400w 小图（原图几 MB × 几十张会把浏览器拖垮、显示问号）
          thumb: pickFromSrcset(w.srcsets?.[i], 400) ?? url,
        })),
      })
    }
    return out
  }, [picked, works, localImages, projectCopy])

  /** 选择区按分类分组展示；空分类也保留，和后台 /admin 一致 */
  const groupedWorks = useMemo(
    () =>
      CATEGORIES.map((cat) => ({
        cat,
        items: works.filter((w) => (w.category ?? 'architecture') === cat.value),
      })),
    [works]
  )

  const itemByKey = useMemo(() => {
    const map = new Map<string, PdfItem>()
    for (const p of projects) for (const it of p.items) if (it.key) map.set(it.key, it)
    return map
  }, [projects])

  const effectiveCover = useMemo(() => {
    const fromKey = coverKey ? itemByKey.get(coverKey) : undefined
    if (fromKey) return { key: coverKey, item: fromKey }
    // 默认不拿项目照片当封面：优先用 PDF 专用封面图（pdfCoverImage），
    // 没有再退到站点首页图（heroImage），都没有就用纯文字封面。
    // 这样同一张照片不会既在封面又出现在项目页。
    const hero = settings.pdfCoverImage ?? settings.heroImage
    if (hero && !projects.some((p) => p.items.some((it) => it.url === hero))) {
      return {
        key: '__hero',
        item: { key: '__hero', url: hero, title: '封面' } as PdfItem,
      }
    }
    return null
  }, [coverKey, itemByKey, projects, settings.heroImage])

  // 如果手动把某张项目图设为封面，就从项目页里移除它，保证每张图只出现一次
  const projectsForPdf = useMemo(() => {
    const ck = effectiveCover?.key
    if (!ck) return projects
    return projects
      .map((p) => ({ ...p, items: p.items.filter((it) => it.key !== ck) }))
      .filter((p) => p.items.length > 0)
  }, [projects, effectiveCover])

  const totalImages = projectsForPdf.reduce((s, p) => s + p.items.length, 0)
  const pageEstimate = useMemo(() => {
    // 整本页数 = 封面 1 + 简介(可选) + 各项目正文 + 结尾 1
    let bodyMin = 0
    let bodyMax = 0
    for (const p of projectsForPdf) {
      const [lo, hi] = pageRange(p.items.length, options.density)
      bodyMin += lo
      bodyMax += hi
    }
    const fixed = 1 + (options.intro ? 1 : 0) + 1
    return [fixed + bodyMin, fixed + bodyMax] as [number, number]
  }, [projectsForPdf, options.intro, options.density])

  /* ---------------- 交互 ---------------- */

  const toggleProject = (id: string) => {
    setPicked((prev) => {
      if (prev.includes(id)) {
        const next = prev.filter((x) => x !== id)
        // 封面被移出后自动换一张
        if (coverKey.startsWith(`${id}~`)) setCoverKey('')
        return next
      }
      return [...prev, id]
    })
  }

  const moveProject = (index: number, dir: -1 | 1) => {
    setPicked((prev) => {
      const next = [...prev]
      const t = index + dir
      if (t < 0 || t >= next.length) return prev
      ;[next[index], next[t]] = [next[t], next[index]]
      return next
    })
  }

  const addLocal = (files: FileList | null) => {
    if (!files?.length) return
    const added: LocalImage[] = Array.from(files)
      .filter((f) => f.type.startsWith('image/'))
      .map((f, i) => {
        const url = URL.createObjectURL(f)
        createdUrls.current.add(url)
        return { key: `local~${Date.now()}-${i}`, url, name: f.name, file: f }
      })
    setLocalImages((prev) => [...prev, ...added])
    setPicked((prev) => (prev.includes(LOCAL_ID) ? prev : [...prev, LOCAL_ID]))
  }

  /** 删一张就立刻释放它的 blob，不等页面卸载；重复删同一张也不会二次 revoke */
  const removeLocal = (key: string) => {
    const target = localImages.find((l) => l.key === key)
    if (target) revokeUrl(target.url)
    setLocalImages((prev) => prev.filter((l) => l.key !== key))
  }

  useEffect(() => {
    if (picked.includes(LOCAL_ID) && !localImages.length) {
      setPicked((prev) => prev.filter((x) => x !== LOCAL_ID))
    }
  }, [localImages, picked])

  const updateText = <K extends keyof DocTexts>(k: K, v: DocTexts[K]) => {
    setCopyDirty(true)
    setCopyNotice('')
    setFields((prev) => ({ ...prev, [k]: v }))
  }

  /** 单个字段回退：删掉这个键（而不是写进默认值），这样以后后台改了它会跟着变 */
  const resetTextField = (k: keyof DocTexts) => {
    setCopyDirty(true)
    setCopyNotice('')
    setFields((prev) => {
      const next = { ...prev }
      delete next[k]
      return next
    })
  }

  const updateProjectCopy = (id: string, patch: ProjectCopyFields) => {
    setCopyDirty(true)
    setCopyNotice('')
    setProjectCopy((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }))
  }

  /** 项目字段回退：缺键就自动用后台原文案；撤销后连空对象也一起清掉 */
  const resetProjectField = (id: string, key: keyof ProjectCopyFields) => {
    setCopyDirty(true)
    setCopyNotice('')
    setProjectCopy((prev) => {
      const cur: ProjectCopyFields = { ...(prev[id] ?? {}) }
      delete cur[key]
      const next = { ...prev }
      if (Object.keys(cur).length) next[id] = cur
      else delete next[id]
      return next
    })
  }

  /** 二次确认后，把本机保存的文案整份删掉，回到「跟随网站设置」 */
  const restoreDefaults = () => {
    if (!resetArmed) {
      setResetArmed(true)
      return
    }
    setResetArmed(false)
    try {
      // 只删这一个键。绝不 localStorage.clear()，那会连勾选和设置一起抹掉
      localStorage.removeItem(COPY_KEY)
    } catch {
      /* 忽略 */
    }
    setFields({})
    setProjectCopy({})
    setHasSavedCopy(false)
    setCopyDirty(false)
    setSavedAt(null)
    setCopyNotice('已恢复网站默认文案，你改过的内容已清除')
  }

  const backupCopy = () => {
    const payload = buildBackup({
      version: COPY_VERSION,
      fields,
      projects: projectCopy,
      savedAt: Date.now(),
    })
    const d = new Date()
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(
      d.getDate()
    ).padStart(2, '0')}`
    downloadBlob(new Blob([payload], { type: 'application/json' }), `作品集文案备份-${stamp}.json`)
  }

  const restoreCopy = async (file: File | null) => {
    if (!file) return
    setError('')
    try {
      const store = parseBackup(await file.text(), defaults)
      setFields(store.fields)
      setProjectCopy(store.projects)
      setHasSavedCopy(true)
      setCopyDirty(true)
      const n = countTouched(store.fields, store.projects)
      setCopyNotice(`已从备份恢复：${n.textFields} 项简介文案 / ${n.projects} 个项目文案`)
    } catch (e) {
      setError(e instanceof Error ? e.message : '备份文件读不出来，请确认是文案备份 JSON')
    }
  }

  const handleGenerate = async () => {
    setError('')
    setResult(null)
    setBusy(true)
    setProgress(null)
    try {
      if (!projectsForPdf.length && !effectiveCover) throw new Error('请先加入至少一个项目')
      const cover = effectiveCover?.item ?? null
      const r = await generatePortfolio(projectsForPdf, cover, { ...texts, client }, options, setProgress)
      const url = URL.createObjectURL(r.blob)
      setPreviewBlob(r.blob)
      setPreviewUrl((old) => {
        if (old) URL.revokeObjectURL(old)
        return url
      })
      setResult(r)
      ;(window as unknown as Record<string, unknown>).__pdfDebug = {
        pages: r.pages,
        bytes: r.bytes,
        images: r.images,
        photoBytes: r.photoBytes,
        reused: r.reused,
        failures: r.failures,
        notices: r.notices,
      }
      ;(window as unknown as Record<string, unknown>).__pdfBlob = r.blob
    } catch (e) {
      setError(e instanceof Error ? e.message : '生成失败，请重试')
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  const handleDownload = () => {
    if (!previewBlob) return
    downloadBlob(previewBlob, buildFilename(settings.brand, client))
  }

  /**
   * 下载图片：把勾选项目的原图按项目名分文件夹，打成 zip。
   * 本地图片直接用内存里的 File；网站图片逐张 fetch 原图。
   * 串行下载避免几十张原图同时请求把浏览器拖垮。
   */
  const handleDownloadImages = async () => {
    if (!projects.length || zipBusy) return
    setError('')
    setZipNotice('')
    setZipBusy(true)
    setZipProgress(null)
    try {
      const total = projects.reduce((s, p) => s + p.items.length, 0)
      if (!total) throw new Error('勾选的项目里没有图片')
      const entries: ZipEntry[] = []
      const failures: string[] = []
      /** 项目名去重：两个同名项目各自一个文件夹，第二个加 (2) */
      const usedFolder = new Map<string, number>()
      let done = 0
      for (const p of projects) {
        const base = sanitizeZipName(p.title || '未命名项目')
        const nth = usedFolder.get(base) ?? 0
        usedFolder.set(base, nth + 1)
        const folder = nth ? `${base} (${nth + 1})` : base
        for (const it of p.items) {
          try {
            if (it.file) {
              entries.push({
                name: `${folder}/${sanitizeZipName(it.file.name)}`,
                data: new Uint8Array(await it.file.arrayBuffer()),
              })
            } else {
              if (!it.url) throw new Error('没有图片地址')
              const res = await fetch(it.url)
              if (!res.ok) throw new Error(`HTTP ${res.status}`)
              const fileName = sanitizeZipName(it.url.split('/').pop()?.split('?')[0] || 'image.jpg')
              entries.push({ name: `${folder}/${fileName}`, data: new Uint8Array(await res.arrayBuffer()) })
            }
          } catch (e) {
            failures.push(`${p.title}·${it.title || it.url || it.key}: ${e instanceof Error ? e.message : '失败'}`)
          }
          done++
          setZipProgress({ done, total })
        }
      }
      if (!entries.length) throw new Error('一张图片都没下载到，请稍后重试')
      const blob = buildZip(entries)
      const d = new Date()
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
      const name = `${sanitizeZipName(settings.brand)}_图片_${stamp}.zip`
      downloadBlob(blob, name)
      setZipNotice(`✓ 已打包下载 ${entries.length} 张（${(blob.size / 1024 / 1024).toFixed(1)} MB）`)
      if (failures.length) {
        setZipNotice((n) => `${n}；跳过 ${failures.length} 张：${failures.join('；')}`)
      }
    } catch (e) {
      setZipNotice(`打包失败：${e instanceof Error ? e.message : '请重试'}`)
    } finally {
      setZipBusy(false)
      setZipProgress(null)
    }
  }

  const savedLabel = useMemo(() => {
    if (!hasSavedCopy) return '文案跟随网站设置（你没改过）'
    const n = countTouched(fields, projectCopy)
    const what = `${n.textFields} 项简介 · ${n.projects} 个项目`
    if (!savedAt) return `本机保存 · 自定义 ${what}`
    const t = new Date(savedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    return `已保存 ${t} · 自定义 ${what}`
  }, [hasSavedCopy, savedAt, fields, projectCopy])

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border/70 bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-4 px-5 py-4 md:px-8">
          <div className="min-w-0">
            <h1 className="font-display text-lg tracking-[0.02em]">作品集 PDF 生成</h1>
            <p className="mt-0.5 truncate text-[11px] tracking-wider text-muted-foreground">
              按项目分页 · 仅在本机浏览器完成 · 图片不会上传
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <ViewToggle />
            <a
              href="/"
              className="border border-border px-3.5 py-2 text-[11px] tracking-[0.14em] text-foreground/70 transition-colors hover:border-foreground/40 hover:text-foreground"
            >
              返回网站
            </a>
            <a
              href="/logout"
              className="px-1 py-2 text-[11px] tracking-[0.14em] text-muted-foreground transition-colors hover:text-foreground"
              title="清除通行证并回到网站"
            >
              退出 LOG OUT
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1400px] gap-8 px-5 py-8 md:px-8 lg:grid-cols-[1fr_390px]">
        {/* 左：选项目 */}
        <section className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <div className="flex items-center gap-3">
              <span className="text-[11px] tracking-[0.22em] text-muted-foreground">选择项目</span>
              <span className="text-[11px] text-muted-foreground/70">
                已选 <span className="text-foreground">{projects.length}</span> 个项目 · {totalImages} 张
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => fileRef.current?.click()}
                className="border border-border px-3 py-1.5 text-[11px] tracking-wider transition-colors hover:border-foreground/40"
              >
                ＋ 添加本地图片
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  addLocal(e.target.files)
                  e.target.value = ''
                }}
              />
              <button
                onClick={() => {
                  setPicked([])
                  setCoverKey('')
                }}
                disabled={!picked.length}
                className="px-2 py-1.5 text-[11px] tracking-wider text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
              >
                清空
              </button>
            </div>
          </div>

          <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground/80">
            一个项目按张数自动分页（一页张数在 4 张与密度上限之间按版面自动择优），页数不设上限，项目之间不共用页面。连续两页不会用完全相同的排法。
          </p>

          {status === 'empty' && localImages.length === 0 && (
            <p className="mt-4 border border-border bg-secondary/40 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
              还没有作品：用 <code className="text-foreground">npm run import:works</code> 导入照片文件夹（用法见 DEPLOY.md 第二部分），
              或直接用上面的「＋ 添加本地图片」。
            </p>
          )}

          {(status === 'ready' || localImages.length > 0) && (
            <div className="mt-6 space-y-8">
              {localImages.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">本地临时图片</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {localImages.length} 张 · 只在本次会话有效（刷新即失效）
                      </p>
                    </div>
                    <button
                      onClick={() => toggleProject(LOCAL_ID)}
                      className={`shrink-0 border px-2.5 py-1 text-[10px] tracking-wider transition-colors ${
                        picked.includes(LOCAL_ID)
                          ? 'border-foreground bg-foreground text-background'
                          : 'border-border text-muted-foreground hover:border-foreground/40'
                      }`}
                    >
                      {picked.includes(LOCAL_ID) ? '已加入' : '加入作品集'}
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
                    {localImages.map((l) => {
                      const isCover = l.key === effectiveCover?.key
                      return (
                        <div key={l.key} className="group relative">
                          <div className="overflow-hidden border border-transparent">
                            <img src={l.url} alt={l.name} className="aspect-square w-full object-cover" />
                          </div>
                          {picked.includes(LOCAL_ID) && (
                            <button
                              onClick={() => setCoverKey(l.key)}
                              title="设为封面"
                              className={`absolute right-1 top-1 flex h-5 w-5 items-center justify-center text-[11px] ${
                                isCover ? 'bg-foreground text-background' : 'bg-black/55 text-white'
                              }`}
                            >
                              {isCover ? '★' : '☆'}
                            </button>
                          )}
                          <button
                            onClick={() => removeLocal(l.key)}
                            title="移除"
                            className="absolute left-1 top-1 hidden h-5 w-5 items-center justify-center bg-black/60 text-[11px] text-white group-hover:flex"
                          >
                            ×
                          </button>
                          <p className="mt-1 truncate text-[10px] text-muted-foreground">{l.name}</p>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {groupedWorks.map(({ cat, items }) => {
                const collapsed = isCollapsed(cat.value)
                return (
                <section key={cat.value} aria-label={`${cat.label}分类`}>
                  <div className="mb-3 flex items-baseline gap-3 border-b border-border/70 pb-2">
                    <button
                      type="button"
                      onClick={() => toggleCat(cat.value)}
                      aria-expanded={!collapsed}
                      aria-label={collapsed ? `展开${cat.label}` : `收起${cat.label}`}
                      title={collapsed ? `展开${cat.label}` : `收起${cat.label}`}
                      className="flex items-center gap-2 text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <CollapseTriangle open={!collapsed} />
                      <h2 className="font-display text-base tracking-widest text-foreground">{cat.label}</h2>
                    </button>
                    <span className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                      {cat.labelEn}
                    </span>
                    <span className="ml-1 font-mono text-[11px] text-muted-foreground">{items.length}</span>
                  </div>
                  {collapsed ? null : items.length === 0 ? (
                    <div className="border border-dashed border-border/70 px-4 py-6 text-center text-xs tracking-wider text-muted-foreground">
                      暂无项目
                    </div>
                  ) : (
                    <div className="space-y-8">
                      {items.map((w) => {
                        const inBook = picked.includes(w._id)
                        return (
                          <div key={w._id} className={inBook ? '' : 'opacity-90'}>
                            <div className="mb-2 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium">{w.title}</p>
                                <p className="truncate text-[11px] text-muted-foreground">
                                  {[w.titleEn, `${w.images.length} 张`].filter(Boolean).join(' · ')}
                                </p>
                              </div>
                              <button
                                onClick={() => toggleProject(w._id)}
                                className={`shrink-0 border px-2.5 py-1 text-[10px] tracking-wider transition-colors ${
                                  inBook
                                    ? 'border-foreground bg-foreground text-background'
                                    : 'border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground'
                                }`}
                              >
                                {inBook ? '已加入' : '加入作品集'}
                              </button>
                            </div>
                            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
                              {w.images.map((url, i) => {
                                const key = `${w._id}~${i}`
                                const isCover = inBook && key === effectiveCover?.key
                                const thumb = pickFromSrcset(w.srcsets?.[i], 400) ?? url
                                return (
                                  <div key={key} className="group relative">
                                    <img
                                      src={thumb}
                                      alt={`${w.title} ${i + 1}`}
                                      loading="lazy"
                                      className={`aspect-square w-full object-cover transition-opacity ${
                                        inBook ? '' : 'opacity-60'
                                      }`}
                                    />
                                    {inBook && (
                                      <button
                                        onClick={() => setCoverKey(key)}
                                        title="设为封面"
                                        className={`absolute right-1 top-1 flex h-5 w-5 items-center justify-center text-[11px] ${
                                          isCover ? 'bg-foreground text-background' : 'bg-black/55 text-white'
                                        }`}
                                      >
                                        {isCover ? '★' : '☆'}
                                      </button>
                                    )}
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>
                )
              })}

              {!works.length && (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  作品清单还是空的：用 <code className="text-foreground">npm run import:works</code> 导入照片文件夹，
                  或直接用「添加本地图片」从电脑里选。
                </p>
              )}
            </div>
          )}
        </section>

        {/* 右：设置 */}
        <aside className="lg:sticky lg:top-[84px] lg:max-h-[calc(100vh-104px)] lg:overflow-y-auto">
          <div className="border border-border">
            <div className="border-b border-border px-4 py-3">
              <p className="text-[11px] tracking-[0.22em] text-muted-foreground">输出设置</p>
            </div>

            <div className="space-y-5 px-4 py-4">
              <Field label="版本">
                <div className="grid grid-cols-2 gap-2">
                  {([
                    ['wechat', '微信版', '1300px · 轻'],
                    ['high', '高清版', '2400px · 大'],
                  ] as const).map(([key, label, hint]) => (
                    <button
                      key={key}
                      onClick={() => setOptions((o) => ({ ...o, quality: key }))}
                      className={`border px-1 py-2 text-[11px] leading-tight transition-colors ${
                        options.quality === key
                          ? 'border-foreground bg-foreground text-background'
                          : 'border-border text-muted-foreground hover:border-foreground/40'
                      }`}
                    >
                      <span className="block">{label}</span>
                      <span className="block text-[9px] opacity-60">{hint}</span>
                    </button>
                  ))}
                </div>
              </Field>

              <Field label="版式">
                <div className="grid grid-cols-2 gap-2">
                  {([
                    ['p', '竖版', '210 × 297'],
                    ['l', '横版', '297 × 210'],
                  ] as const).map(([key, label, hint]) => (
                    <button
                      key={key}
                      onClick={() => setOptions((o) => ({ ...o, orientation: key }))}
                      className={`border px-1 py-2 text-[11px] leading-tight transition-colors ${
                        options.orientation === key
                          ? 'border-foreground bg-foreground text-background'
                          : 'border-border text-muted-foreground hover:border-foreground/40'
                      }`}
                    >
                      <span className="block">{label}</span>
                      <span className="block text-[9px] opacity-60">{hint}</span>
                    </button>
                  ))}
                </div>
                {/* 密度上限（替代原来的「换一种排版」）：每页张数在 4 张与上限之间按版面自动择优 */}
                <p className="mt-2 text-[9px] tracking-wider text-muted-foreground/70">密度上限 · 一页最多几张</p>
                <div className="mt-1 grid grid-cols-4 gap-1.5">
                  {([4, 6, 8, 10] as const).map((d) => (
                    <button
                      key={d}
                      onClick={() => setOptions((o) => ({ ...o, density: d }))}
                      className={`border px-1 py-1.5 text-[11px] tabular-nums transition-colors ${
                        options.density === d
                          ? 'border-foreground bg-foreground text-background'
                          : 'border-border text-muted-foreground hover:border-foreground/40'
                      }`}
                      title={`每页最多 ${d} 张（一页张数在 4 与 ${d} 之间自动择优）`}
                    >
                      {d} 张
                    </button>
                  ))}
                </div>
              </Field>

              <Field label="客户 / 项目名">
                <input
                  value={client}
                  onChange={(e) => setClient(e.target.value)}
                  placeholder="选填，会进页脚与文件名"
                  className="w-full border border-border bg-transparent px-2.5 py-2 text-xs outline-none focus:border-foreground/50"
                />
              </Field>

              <div className="space-y-2.5 border-t border-border pt-4">
                <Toggle
                  checked={options.intro}
                  onChange={(v) => setOptions((o) => ({ ...o, intro: v }))}
                  label="附带个人简介页"
                />
                <Toggle
                  checked={options.captions}
                  onChange={(v) => setOptions((o) => ({ ...o, captions: v }))}
                  label="每张图下方加小字说明"
                />
              </div>

              <div className="border-t border-border pt-4">
                <div className="flex items-baseline justify-between text-[11px] text-muted-foreground">
                  <span>预计</span>
                  <span className="text-foreground">
                    {projects.length} 个项目 · {totalImages} 张 / 约 {pageEstimate[0] === pageEstimate[1] ? pageEstimate[0] : `${pageEstimate[0]}–${pageEstimate[1]}`} 页
                  </span>
                </div>
                <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground/70">
                  A4 {options.orientation === 'p' ? '竖版' : '横版'}，密度上限 {options.density} 张：每页张数在 4 张与 {options.density} 张之间按版面自动择优，等比不裁切；同一项目内不重复同一种排法。
                  短边下限 42mm（密度 8/10 时放宽到 36/30mm）：低于下限会先换版式，换不出就提示你（不硬塞、不自动加页）。
                </p>
              </div>

              <button
                onClick={handleGenerate}
                disabled={busy || !projects.length}
                className="w-full bg-foreground py-3 text-xs tracking-[0.2em] text-background transition-opacity hover:opacity-90 disabled:opacity-35"
              >
                {busy ? '生成中…' : '生成 PDF'}
              </button>

              <button
                onClick={() => void handleDownloadImages()}
                disabled={zipBusy || busy || !projects.length}
                className="w-full border border-border py-3 text-xs tracking-[0.2em] text-muted-foreground transition-colors hover:border-foreground hover:text-foreground disabled:opacity-35"
                title="把勾选项目的原图按项目名分文件夹，打包成 zip 下载"
              >
                {zipBusy ? '打包中…' : '下载图片'}
              </button>

              {zipBusy && (
                <div className="space-y-1.5">
                  <div className="h-1 w-full overflow-hidden bg-secondary">
                    <div
                      className="h-full bg-foreground transition-all duration-200"
                      style={{
                        width: zipProgress
                          ? `${Math.round((zipProgress.done / Math.max(1, zipProgress.total)) * 100)}%`
                          : '4%',
                      }}
                    />
                  </div>
                  <p className="truncate text-[10px] text-muted-foreground">
                    读取图片 {zipProgress ? `${zipProgress.done}/${zipProgress.total}` : '准备中…'}
                  </p>
                </div>
              )}

              {zipNotice && (
                <p
                  className={`border px-3 py-2 text-[11px] leading-relaxed ${
                    zipNotice.startsWith('打包失败')
                      ? 'border-red-200 bg-red-50 text-red-700'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  {zipNotice}
                </p>
              )}

              {busy && (
                <div className="space-y-1.5">
                  <div className="h-1 w-full overflow-hidden bg-secondary">
                    <div
                      className="h-full bg-foreground transition-all duration-200"
                      style={{
                        width: progress
                          ? `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%`
                          : '4%',
                      }}
                    />
                  </div>
                  <p className="truncate text-[10px] text-muted-foreground">
                    {progress
                      ? `${progress.phase === 'load' ? '读取图片' : '排版中'} ${progress.done}/${
                          progress.total
                        }${progress.label ? ' · ' + progress.label : ''}`
                      : '准备中…'}
                  </p>
                </div>
              )}

              {result && !busy && (
                <div className="space-y-1.5 border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] leading-relaxed text-emerald-800">
                  <p>
                    ✓ {result.pages} 页 · {(result.bytes / 1024 / 1024).toFixed(1)} MB · 照片原样嵌入{' '}
                    {result.reused}/{result.images} 张
                  </p>
                  <button
                    onClick={() => {
                      if (!previewBlob) return
                      const u = URL.createObjectURL(previewBlob)
                      setPreviewUrl((old) => {
                        if (old) URL.revokeObjectURL(old)
                        return u
                      })
                    }}
                    className="underline decoration-emerald-700/40 underline-offset-2"
                  >
                    重新预览
                  </button>
                </div>
              )}
              {result && result.notices.length > 0 && (
                <p className="border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
                  {result.notices.join('；')}
                </p>
              )}
              {result && result.failures.length > 0 && (
                <p className="border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
                  跳过 {result.failures.length} 张：{result.failures.join('；')}
                </p>
              )}
              {error && (
                <p className="border border-red-200 bg-red-50 px-3 py-2 text-[11px] leading-relaxed text-red-700">
                  {error}
                </p>
              )}
            </div>
          </div>

          {/* 项目顺序 + 逐项目文案 */}
          {projects.length > 0 && (
            <div className="mt-4 border border-border">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <p className="text-[11px] tracking-[0.22em] text-muted-foreground">项目顺序 / 文案</p>
                <span className="text-[10px] text-muted-foreground/70">☆ 设为封面</span>
              </div>
              <ul className="max-h-[420px] divide-y divide-border/70 overflow-y-auto">
                {picked.map((id, i) => {
                  const p = projects.find((x) => x.id === id)
                  const count = p ? p.items.length : 0
                  const work = works.find((x) => x._id === id)
                  const base = work
                    ? { title: work.title, titleEn: work.titleEn, description: work.description }
                    : { title: p?.title ?? '本地图片', titleEn: '', description: '' }
                  const open = expanded === id
                  return (
                    <li key={id} className="px-3 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="w-5 shrink-0 text-[10px] tabular-nums text-muted-foreground">
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        {p?.items[0]?.thumb && (
                          <img src={p.items[0].thumb} alt="" className="h-9 w-9 shrink-0 object-cover" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[11px]">{p?.title || id}</p>
                          <p className="truncate text-[10px] text-muted-foreground">
                            {count} 张 · {(() => { const [lo, hi] = pageRange(count, options.density); return lo === hi ? `${lo}` : `${lo}–${hi}` })()} 页
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center">
                          <button
                            onClick={() => setExpanded(open ? '' : id)}
                            title="编辑文案"
                            className={`px-1 text-[11px] ${
                              open ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            ✎
                          </button>
                          <button
                            onClick={() => moveProject(i, -1)}
                            disabled={i === 0}
                            title="上移"
                            className="px-1 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-25"
                          >
                            ↑
                          </button>
                          <button
                            onClick={() => moveProject(i, 1)}
                            disabled={i === picked.length - 1}
                            title="下移"
                            className="px-1 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-25"
                          >
                            ↓
                          </button>
                          <button
                            onClick={() => toggleProject(id)}
                            title="移出"
                            className="px-1 text-[11px] text-muted-foreground hover:text-foreground"
                          >
                            ×
                          </button>
                        </div>
                      </div>

                      {open && (
                        <div className="mt-2 space-y-2 border-l border-border pl-2.5">
                          <CopyLabel
                            label="项目名（PDF 里显示）"
                            touched={projectCopy[id]?.title !== undefined}
                            onReset={() => resetProjectField(id, 'title')}
                          />
                          <input
                            value={projectCopy[id]?.title ?? base.title}
                            onChange={(e) => updateProjectCopy(id, { title: e.target.value })}
                            className="w-full border border-border bg-transparent px-2 py-1.5 text-[11px] outline-none focus:border-foreground/50"
                          />
                          <CopyLabel
                            label="英文名（选填）"
                            touched={projectCopy[id]?.titleEn !== undefined}
                            onReset={() => resetProjectField(id, 'titleEn')}
                          />
                          <input
                            value={projectCopy[id]?.titleEn ?? base.titleEn ?? ''}
                            onChange={(e) => updateProjectCopy(id, { titleEn: e.target.value })}
                            className="w-full border border-border bg-transparent px-2 py-1.5 text-[11px] outline-none focus:border-foreground/50"
                          />
                          <CopyLabel
                            label="项目介绍（1–2 行）"
                            touched={projectCopy[id]?.description !== undefined}
                            onReset={() => resetProjectField(id, 'description')}
                          />
                          <textarea
                            value={projectCopy[id]?.description ?? base.description ?? ''}
                            onChange={(e) => updateProjectCopy(id, { description: e.target.value })}
                            rows={2}
                            className="w-full resize-y border border-border bg-transparent px-2 py-1.5 text-[11px] leading-relaxed outline-none focus:border-foreground/50"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[10px] text-muted-foreground/70">
                              清空某项 = 这项确实空着，不会弹回后台文案
                            </span>
                            <button
                              onClick={() => {
                                setProjectCopy((prev) => {
                                  const next = { ...prev }
                                  delete next[id]
                                  return next
                                })
                                setCopyDirty(true)
                              }}
                              className="text-[10px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
                            >
                              恢复该项目后台文案
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {/* 简介文案 */}
          <details className="mt-4 border border-border">
            <summary className="cursor-pointer list-none px-4 py-3 text-[11px] tracking-[0.18em] text-muted-foreground">
              简介页文案（自动保存）
            </summary>
            <div className="space-y-2.5 border-t border-border px-4 py-3">
              {migrated && (
                <p className="border border-border bg-secondary/40 px-2 py-1.5 text-[10px] leading-relaxed text-muted-foreground">
                  旧版文案已升级到新格式：只保留你真正改过的字段，其余继续跟随网站设置。
                </p>
              )}
              {(
                [
                  ['name', '名字'],
                  ['credential', '身份 / 资质'],
                  ['email', '邮箱'],
                  ['wechat', '微信'],
                ] as const
              ).map(([k, label]) => (
                <div key={k}>
                  <CopyLabel
                    label={label}
                    touched={isTouched(fields, k)}
                    onReset={() => resetTextField(k)}
                  />
                  <input
                    value={String(texts[k] ?? '')}
                    onChange={(e) => updateText(k, e.target.value)}
                    className="w-full border border-border bg-transparent px-2 py-1.5 text-[11px] outline-none focus:border-foreground/50"
                  />
                </div>
              ))}
              <div>
                <CopyLabel
                  label="简介段落（空行分段）"
                  touched={isTouched(fields, 'paragraphs')}
                  onReset={() => resetTextField('paragraphs')}
                />
                <textarea
                  value={(texts.paragraphs ?? []).join('\n\n')}
                  onChange={(e) =>
                    updateText(
                      'paragraphs',
                      e.target.value.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean)
                    )
                  }
                  rows={6}
                  className="w-full resize-y border border-border bg-transparent px-2 py-1.5 text-[11px] leading-relaxed outline-none focus:border-foreground/50"
                />
              </div>

              <div className="space-y-1.5 border-t border-border/70 pt-2.5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="text-[10px] text-muted-foreground">{savedLabel}</span>
                  <button
                    onClick={restoreDefaults}
                    className={`text-[10px] underline underline-offset-2 ${
                      resetArmed ? 'text-red-600' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {resetArmed ? '再点一次确认恢复' : '恢复网站默认'}
                  </button>
                  <button
                    onClick={backupCopy}
                    className="text-[10px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
                  >
                    导出文案备份
                  </button>
                  <button
                    onClick={() => copyFileRef.current?.click()}
                    className="text-[10px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
                  >
                    导入备份
                  </button>
                  <input
                    ref={copyFileRef}
                    type="file"
                    accept="application/json"
                    className="hidden"
                    onChange={async (e) => {
                      await restoreCopy(e.target.files?.[0] ?? null)
                      e.target.value = ''
                    }}
                  />
                </div>
                <p className="text-[10px] leading-relaxed text-muted-foreground/70">
                  文案存在这台电脑的这个浏览器里（127.0.0.1:8899）。换端口、换浏览器、清缓存都会看不到，
                  用「导出文案备份」带走。
                </p>
                {copyNotice && <p className="text-[10px] text-emerald-700">{copyNotice}</p>}
              </div>
            </div>
          </details>
        </aside>
      </main>

      <footer className="mx-auto max-w-[1400px] px-5 pb-10 text-[10px] leading-relaxed tracking-wider text-muted-foreground/60 md:px-8">
        生成过程完全在浏览器内运行，照片只存在于你的内存里。这个页面不加入口，也不会被搜索引擎收录。
      </footer>

      {/* 预览 */}
      {previewUrl && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/70 p-3 backdrop-blur-sm md:p-6">
          <div className="mx-auto flex h-full w-full max-w-6xl flex-col overflow-hidden border border-white/10 bg-white">
            <div className="flex items-center justify-between gap-3 border-b border-black/10 px-4 py-2.5">
              <p className="text-[11px] tracking-wider text-black/60">
                预览
                {result && (
                  <span className="ml-2 text-black/40">
                    {result.pages} 页 · {(result.bytes / 1024 / 1024).toFixed(1)} MB
                  </span>
                )}
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleDownload}
                  className="bg-foreground px-4 py-1.5 text-[11px] tracking-[0.16em] text-background"
                >
                  下载 PDF
                </button>
                <button
                  onClick={() => {
                    setPreviewUrl('')
                    setPreviewBlob(null)
                  }}
                  className="border border-black/15 px-3 py-1.5 text-[11px] tracking-wider text-black/70"
                >
                  返回调整
                </button>
              </div>
            </div>
            <iframe title="PDF 预览" src={previewUrl} className="min-h-0 flex-1 bg-neutral-100" />
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * 一行字段标题 + 状态标记。
 * 「已改」是用户动过的字段；「跟随网站」表示还没动过，会跟着后台文案变。
 * 恢复按钮不触发 label 默认行为（否则会把焦点弹回输入框）。
 */
function CopyLabel({
  label,
  touched,
  onReset,
}: {
  label: string
  touched: boolean
  onReset: () => void
}) {
  return (
    <span className="mb-1 flex items-baseline justify-between gap-2 text-[10px] text-muted-foreground">
      <span>{label}</span>
      {touched ? (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault()
            onReset()
          }}
          className="shrink-0 underline underline-offset-2 hover:text-foreground"
        >
          已改 · 恢复默认
        </button>
      ) : (
        <span className="shrink-0 text-muted-foreground/40">跟随网站</span>
      )}
    </span>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {  return (
    <div>
      <p className="mb-2 text-[10px] tracking-[0.18em] text-muted-foreground">{label}</p>
      {children}
    </div>
  )
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
}) {
  return (
    <button
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 text-left text-[11px]"
    >
      <span>{label}</span>
      <span
        className={`flex h-4 w-4 shrink-0 items-center justify-center border ${
          checked ? 'border-foreground bg-foreground text-background' : 'border-border'
        }`}
      >
        {checked && <CheckIcon />}
      </span>
    </button>
  )
}
