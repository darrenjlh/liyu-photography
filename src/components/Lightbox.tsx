import { useEffect, useRef, useState } from 'react'
import { X, ChevronLeft, ChevronRight } from 'lucide-react'
import type { Work } from '@/types'
import { optimizeImage, srcSet } from '@/lib/image'

interface LightboxProps {
  work: Work
  imageIndex: number
  onImageIndexChange: (index: number) => void
  onClose: () => void
  onPrevWork: () => void
  onNextWork: () => void
  hasPrevWork: boolean
  hasNextWork: boolean
}

export function Lightbox({
  work, imageIndex, onImageIndexChange, onClose,
  onPrevWork, onNextWork, hasPrevWork, hasNextWork,
}: LightboxProps) {
  const images = work.images
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const touchStartX = useRef<number | null>(null)

  const setImage = (i: number) => onImageIndexChange((i + images.length) % images.length)
  const prev = () => setImage(imageIndex - 1)
  const next = () => setImage(imageIndex + 1)

  const src = optimizeImage(images[imageIndex], 2000)

  /**
   * 切图加载反馈：只要切到新图就立刻置 loading（画面变模糊 + 底部进度条），
   * 新图加载完成（或已在缓存里）才恢复清晰——避免"以为没点动"的错觉。
   */
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    let alive = true
    setLoading(true)
    const probe = new Image()
    probe.src = src
    if (probe.complete) {
      // 缓存命中：下一帧立即恢复，避免闪烁一次模糊
      setLoading(false)
      return
    }
    probe.onload = () => { if (alive) setLoading(false) }
    probe.onerror = () => { if (alive) setLoading(false) }
    return () => { alive = false }
  }, [src])

  // 预加载前后各一张，切图时不闪空白
  useEffect(() => {
    if (images.length < 2) return
    const neighbors = [
      images[(imageIndex - 1 + images.length) % images.length],
      images[(imageIndex + 1) % images.length],
    ]
    neighbors.forEach((src) => {
      const img = new Image()
      img.src = optimizeImage(src, 2000)
    })
  }, [imageIndex, images])

  // 用 ref 保存最新回调，避免键盘 effect 随 imageIndex 反复重建、导致焦点被重置
  const handlers = useRef({ prev, next, onClose })
  handlers.current = { prev, next, onClose }

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    document.body.style.overflow = 'hidden'

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { handlers.current.onClose(); return }
      if (e.key === 'ArrowLeft') { handlers.current.prev(); return }
      if (e.key === 'ArrowRight') { handlers.current.next(); return }
      if (e.key === 'Tab' && dialogRef.current) {
        // 焦点陷阱：只在这个对话框内循环
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled])')
        )
        if (!focusables.length) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
      previouslyFocused?.focus()
    }
  }, [])

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return
    const dx = e.changedTouches[0].clientX - touchStartX.current
    if (Math.abs(dx) > 50) { dx < 0 ? next() : prev() }
    touchStartX.current = null
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`作品大图查看：${work.title}`}
      className="animate-fade-in fixed inset-0 z-[100] flex flex-col bg-black/[0.97] backdrop-blur-sm"
    >
      <div className="flex items-center justify-between px-6 py-5 md:px-10">
        <span className="font-display text-lg tracking-widest text-white/80">
          {String(imageIndex + 1).padStart(2, '0')} / {String(images.length).padStart(2, '0')}
        </span>
        <button
          ref={closeRef}
          onClick={onClose}
          className="rounded-full border border-white/20 p-2 text-white/80 transition-colors hover:border-white/60 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          aria-label="关闭 Close"
        >
          <X size={22} strokeWidth={1.5} />
        </button>
      </div>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center px-4 md:px-20"
        onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <img
          src={src}
          srcSet={srcSet(images[imageIndex])}
          sizes="(max-width: 768px) 100vw, 90vw"
          alt={`${work.title} ${imageIndex + 1}`}
          className={`max-h-full max-w-full object-contain transition-[filter,opacity] duration-300 ${
            loading ? 'scale-[0.99] opacity-40 blur-md' : 'scale-100 opacity-100 blur-0'
          }`}
        />
        {loading && (
          <div
            className="absolute bottom-4 left-1/2 h-0.5 w-44 -translate-x-1/2 overflow-hidden rounded-full bg-white/15"
            role="progressbar"
            aria-label="图片加载中 Loading"
          >
            <div className="animate-progress h-full w-1/3 rounded-full bg-white/85" />
          </div>
        )}
        {images.length > 1 && (
          <>
            <button onClick={prev} className="absolute left-2 rounded-full border border-white/20 bg-black/30 p-3 text-white/80 transition-colors hover:border-white/60 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white md:left-6" aria-label="上一张 Previous">
              <ChevronLeft size={24} strokeWidth={1.5} />
            </button>
            <button onClick={next} className="absolute right-2 rounded-full border border-white/20 bg-black/30 p-3 text-white/80 transition-colors hover:border-white/60 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white md:right-6" aria-label="下一张 Next">
              <ChevronRight size={24} strokeWidth={1.5} />
            </button>
          </>
        )}
      </div>

      <div className="px-6 py-6 text-center md:py-8">
        <h3 className="font-display text-2xl tracking-wide text-white">{work.title}</h3>
        <p className="mt-1 text-xs tracking-[0.2em] text-white/50">
          {work.titleEn}
          {work.designer && ` · by ${work.designer}`}
          {work.location && ` · ${work.location}`}
          {work.year && ` · ${work.year}`}
        </p>
        {(hasPrevWork || hasNextWork) && (
          <div className="mt-3 flex items-center justify-center gap-6 text-xs text-white/60">
            <button onClick={onPrevWork} disabled={!hasPrevWork} className="transition-colors hover:text-white disabled:opacity-30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              ← 上一案例 Prev
            </button>
            <button onClick={onNextWork} disabled={!hasNextWork} className="transition-colors hover:text-white disabled:opacity-30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              下一案例 Next →
            </button>
          </div>
        )}
        {work.description && (
          <p className="mx-auto mt-3 max-w-xl text-sm text-white/70">{work.description}</p>
        )}
      </div>
    </div>
  )
}
