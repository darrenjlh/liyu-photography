import { useMemo, useState } from 'react'
import { Images } from 'lucide-react'
import type { Category, Work } from '@/types'
import { useWorks } from '@/hooks/useWorks'
import { focalPosition, optimizeImage, srcSet } from '@/lib/image'
import { Lightbox } from '@/components/Lightbox'

type Filter = Category

const filters: { value: Filter; label: string; labelEn: string }[] = [
  { value: 'architecture', label: '建筑空间', labelEn: 'Architecture' },
  { value: 'food', label: '美食静物', labelEn: 'Food' },
  { value: 'tourism', label: '文旅', labelEn: 'Tourism' },
  { value: 'landscape', label: '风光', labelEn: 'Landscape' },
  { value: 'event', label: '活动记录', labelEn: 'Event' },
]

/** 单个项目行：文字用正常语义标签，整行覆盖一个透明按钮作唯一焦点（stretched link） */
function ProjectRow({ work, index, onOpen }: { work: Work; index: number; onOpen: () => void }) {
  const flip = index % 2 === 1 // 交替左右
  return (
    <article className={`group relative border-b border-border py-12 md:py-16 ${flip ? '' : ''}`}>
      <div className="grid gap-8 md:grid-cols-[1.4fr_1fr] md:items-center md:gap-16">
        <div className={`relative block overflow-hidden bg-card ${flip ? 'md:order-2' : ''}`}>
          <img
            src={optimizeImage(work.images[0], 1400, work.coverCrop)}
            srcSet={srcSet(work.images[0], work.coverCrop)}
            sizes="(max-width: 768px) 100vw, 58vw"
            alt={work.title}
            loading="lazy"
            style={{ objectPosition: focalPosition(work.coverHotspot, work.coverCrop) }}
            className="aspect-[4/3] w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
          />
          {work.images.length > 1 && (
            <span className="absolute right-4 top-4 flex items-center gap-1.5 bg-black/45 px-2.5 py-1.5 text-xs text-white">
              <Images size={13} strokeWidth={1.5} /> {work.images.length} 张
            </span>
          )}
        </div>

        <div className={`flex flex-col ${flip ? 'md:order-1 md:items-start' : 'md:items-end'}`}>
          <p className="text-[10px] tracking-[0.35em] text-muted-foreground">
            {filters.find((f) => f.value === work.category)?.labelEn.toUpperCase()}
          </p>
          <div className={`mt-4 ${flip ? '' : 'md:text-right'}`}>
            <h3 className="font-display text-3xl leading-tight tracking-wide transition-colors group-hover:text-accent md:text-4xl">
              {work.title}
            </h3>
            {work.titleEn && (
              <p className={`mt-1 text-lg text-muted-foreground ${flip ? '' : 'md:text-right'}`}>
                {work.titleEn}
              </p>
            )}
          </div>
          <div className={`mt-6 space-y-1 text-[13px] text-muted-foreground ${flip ? '' : 'md:text-right'}`}>
            {work.location && <p>{work.location}{work.year ? `, ${work.year}` : ''}</p>}
            {work.client && <p>{work.client}</p>}
          </div>
          {work.description && (
            <p className={`mt-5 max-w-sm text-[13px] leading-relaxed text-foreground/70 ${flip ? '' : 'md:text-right'}`}>
              {work.description}
            </p>
          )}
          <span className={`mt-7 text-[11px] tracking-[0.2em] text-foreground/70 underline underline-offset-8 transition-colors group-hover:text-foreground ${flip ? '' : 'md:self-end'}`}>
            查看项目 VIEW PROJECT →
          </span>
        </div>
      </div>

      {/* 唯一可聚焦元素，覆盖整行；文字保持 h3/p 的合法语义 */}
      <button
        onClick={onOpen}
        aria-label={`查看作品 ${work.title}`}
        className="absolute inset-0 z-10 h-full w-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground"
      />
    </article>
  )
}

export function Gallery() {
  const { works, status } = useWorks()
  const [filter, setFilter] = useState<Filter | null>(null) // null = 自动选作品最多的分类
  const [lightbox, setLightbox] = useState<{ workIndex: number; imageIndex: number } | null>(null)

  const counts = useMemo(() => {
    const c = {} as Record<Category, number>
    for (const f of filters) c[f.value] = works.filter((w) => w.category === f.value).length
    return c
  }, [works])

  // 默认选中作品最多的那一类；全空时退回第一个分类
  const activeFilter: Filter = filter ?? filters.reduce((best, f) => (counts[f.value] > counts[best.value] ? f : best), filters[0]).value

  // 精选排在同分类前面（后台用 GROQ 排过一次，这里保证示例数据/本地模式也一致）
  const filtered = useMemo(
    () => works
      .filter((w) => w.category === activeFilter)
      .slice()
      .sort((a, b) => Number(b.featured ?? false) - Number(a.featured ?? false)),
    [works, activeFilter]
  )
  const activeWork = lightbox ? filtered[lightbox.workIndex] : null
  const nonEmpty = filters.filter((f) => counts[f.value] > 0)

  return (
    <section id="works" className="scroll-mt-20 py-24 md:py-32">
      <div className="mx-auto max-w-[1200px] px-6 md:px-12">
        <div className="mb-14 flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div>
            <p className="text-[11px] tracking-[0.4em] text-muted-foreground">01 — SELECTED WORKS</p>
            <h2 className="font-display mt-5 text-5xl tracking-wide md:text-6xl">Projects</h2>
            <p className="mt-3 text-base tracking-[0.15em] text-muted-foreground">精选项目</p>
          </div>
          {/* 换行而非横向滚动，避免小屏第 4 个分类被裁 */}
          <div className="flex flex-wrap gap-x-6 gap-y-4 md:gap-x-8">
            {filters.map((f) => (
              <button key={f.value} onClick={() => setFilter(f.value)} aria-pressed={activeFilter === f.value}
                className={`group flex shrink-0 flex-col items-start border-b pb-2 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground ${
                  activeFilter === f.value ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}>
                <span className="text-xs tracking-wide">{f.label}<span className="ml-1.5 text-[10px] opacity-60">{counts[f.value]}</span></span>
                <span className="text-[11px] uppercase tracking-[0.18em] opacity-70">{f.labelEn}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 只有本地开发时才显示"去哪放照片"，正式站点访客看不到这段说明 */}
        {status === 'empty' && import.meta.env.DEV && (
          <div className="mb-6 border border-border bg-secondary/40 px-5 py-4 text-[13px] leading-relaxed text-muted-foreground">
            <span className="text-foreground">还没有作品 · </span>
            把照片文件夹的路径发给我，我帮你导入；或自己跑一条命令：{' '}
            <code className="text-foreground">npm run import:works</code>（用法见 DEPLOY.md 第二部分）。
          </div>
        )}

        {status === 'empty' ? (
          <div className="border border-dashed border-border py-24 text-center text-muted-foreground">
            <p className="font-display text-2xl">作品整理中</p>
            <p className="mt-2 text-sm">新作品即将上线，欢迎先看看其他内容，或直接联系我。</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="border border-dashed border-border py-24 text-center text-muted-foreground">
            <p className="font-display text-2xl">这个分类还没有作品</p>
            <p className="mt-2 text-sm">不妨看看其他类别：</p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              {nonEmpty.length ? nonEmpty.map((f) => (
                <button key={f.value} onClick={() => setFilter(f.value)}
                  className="border border-foreground/25 px-4 py-2 text-xs tracking-wide hover:bg-foreground hover:text-background focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground">
                  {f.label} {counts[f.value]}
                </button>
              )) : (
                <span className="text-sm">作品正在整理中，稍后再来看看。</span>
              )}
            </div>
          </div>
        ) : (
          <div>
            {filtered.map((work, i) => (
              <ProjectRow
                key={work._id}
                work={work}
                index={i}
                onOpen={() => setLightbox({ workIndex: i, imageIndex: 0 })}
              />
            ))}
          </div>
        )}
      </div>

      {activeWork && lightbox && (
        <Lightbox
          work={activeWork}
          imageIndex={lightbox.imageIndex}
          onImageIndexChange={(imageIndex) => setLightbox({ ...lightbox, imageIndex })}
          onClose={() => setLightbox(null)}
          onPrevWork={() => setLightbox({ workIndex: lightbox.workIndex - 1, imageIndex: 0 })}
          onNextWork={() => setLightbox({ workIndex: lightbox.workIndex + 1, imageIndex: 0 })}
          hasPrevWork={lightbox.workIndex > 0}
          hasNextWork={lightbox.workIndex < filtered.length - 1}
        />
      )}
    </section>
  )
}
