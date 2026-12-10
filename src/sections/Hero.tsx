import { ArrowDown } from 'lucide-react'
import { useSettings } from '@/context/SiteSettingsContext'
import { focalPosition, optimizeImage, srcSet } from '@/lib/image'

export function Hero() {
  const s = useSettings()
  const position = focalPosition(s.heroHotspot, s.heroCrop)

  return (
    <section id="top" className="relative flex h-[100svh] min-h-[600px] items-center justify-center overflow-hidden">
      {/* 用真实 <img> 而非 CSS 背景：可 srcset 按屏取图、可 fetchpriority 预加载（LCP 关键资源） */}
      <img
        src={optimizeImage(s.heroImage, 2000, s.heroCrop)}
        srcSet={srcSet(s.heroImage, s.heroCrop)}
        sizes="100vw"
        alt=""
        fetchPriority="high"
        decoding="async"
        style={{ objectPosition: position }}
        className="absolute inset-0 h-full w-full scale-105 object-cover animate-[fadeIn_1.6s_ease_both]"
      />
      {/* 顶部+底部渐变遮罩：保证未滚动时的白字导航、以及副标题压在亮图上仍可读 */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/30 to-black/75" />

      <div className="relative z-10 mx-auto max-w-6xl px-6 text-center text-white">
        <p className="animate-fade-up text-[10px] tracking-[0.25em] text-white/90 [text-shadow:0_1px_10px_rgba(0,0,0,0.8)] sm:text-[11px] sm:tracking-[0.5em]" style={{ animationDelay: '0.1s' }}>
          {s.heroEyebrow}
        </p>
        <h1 className="animate-fade-up font-display mt-6 leading-none tracking-[0.04em] sm:tracking-[0.06em] text-[clamp(2.5rem,6vw,5rem)] [text-shadow:0_2px_24px_rgba(0,0,0,0.35)]"
          style={{ animationDelay: '0.3s' }}>
          {s.heroTitle}
        </h1>
        <div className="animate-fade-up mx-auto mt-10 h-px w-14 bg-white/70" style={{ animationDelay: '0.6s' }} />
        {s.heroSubtitle && (
          <p className="animate-fade-up mt-6 inline-block bg-black/25 px-3 py-1 text-sm tracking-[0.3em] text-white backdrop-blur-sm" style={{ animationDelay: '0.75s' }}>
            {s.heroSubtitle}
          </p>
        )}
      </div>

      <a href="#about" className="absolute bottom-8 left-1/2 z-10 -translate-x-1/2 text-white/80 transition-colors hover:text-white" aria-label="向下滚动 Scroll down">
        <ArrowDown size={22} strokeWidth={1} className="animate-bounce" />
      </a>
    </section>
  )
}
