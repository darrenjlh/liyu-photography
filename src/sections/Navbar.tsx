import { useEffect, useState } from 'react'
import { Menu, X } from 'lucide-react'
import { useSettings } from '@/context/SiteSettingsContext'

const links = [
  { href: '#top', label: '首页', labelEn: 'Home' },
  { href: '#works', label: '作品', labelEn: 'Works' },
  { href: '#about', label: '关于', labelEn: 'About' },
]

export function Navbar() {
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)
  const s = useSettings()

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // Esc 关闭移动端菜单
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  // 未滚动时叠加在首屏大图上：白字 + 顶部渐变；滚动后切白底深字
  const solid = scrolled || open

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-500 ${
        solid ? 'bg-background/95 backdrop-blur-md border-b border-border' : 'bg-gradient-to-b from-black/40 to-transparent'
      }`}
    >
      <div className="mx-auto flex h-20 max-w-[1400px] items-center justify-between px-6 md:px-12">
        <a href="#top" className={`flex items-baseline gap-3 transition-colors ${solid ? 'text-foreground' : 'text-white'}`}>
          <span className="font-display text-2xl tracking-[0.15em]">{s.brandEn}</span>
          <span className={`hidden text-[11px] tracking-[0.3em] sm:inline ${solid ? 'text-muted-foreground' : 'text-white/70'}`}>{s.brand}</span>
        </a>

        <nav className="hidden items-center gap-12 md:flex">
          {links.map((l) => (
            <a key={l.href} href={l.href}
              className={`group flex items-baseline gap-2 text-xs tracking-[0.15em] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 ${
                solid ? 'text-foreground/70 hover:text-foreground focus-visible:outline-foreground' : 'text-white/80 hover:text-white focus-visible:outline-white'
              }`}>
              {l.label}
              <span className={`text-[11px] uppercase tracking-[0.2em] ${solid ? 'text-muted-foreground' : 'text-white/60'}`}>{l.labelEn}</span>
            </a>
          ))}
          {/* PDF 作品集入口：站主专用，页面本身有登录门 */}
          <a href="/pdf"
            className={`group flex items-baseline gap-2 border px-4 py-2 text-xs tracking-[0.15em] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 ${
              solid
                ? 'border-border text-foreground/70 hover:border-foreground hover:text-foreground focus-visible:outline-foreground'
                : 'border-white/40 text-white/80 hover:border-white hover:text-white focus-visible:outline-white'
            }`}>
            LOG IN
            <span className={`text-[11px] uppercase tracking-[0.2em] ${solid ? 'text-muted-foreground' : 'text-white/60'}`}>PDF</span>
          </a>
        </nav>

        <button
          className={`flex h-11 w-11 items-center justify-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 md:hidden ${solid ? 'text-foreground focus-visible:outline-foreground' : 'text-white focus-visible:outline-white'}`}
          onClick={() => setOpen((v) => !v)} aria-label="菜单 Menu" aria-expanded={open} aria-controls="mobile-menu"
        >
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>

      {open && (
        <div id="mobile-menu" className="animate-fade-in border-t border-border bg-background/95 backdrop-blur-md">
          <nav className="flex flex-col px-6 py-4">
            {links.map((l) => (
              <a key={l.href} href={l.href} onClick={() => setOpen(false)}
                className="flex items-baseline gap-3 border-b border-border/60 py-4 text-base text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-foreground">
                {l.label}
                <span className="text-xs uppercase tracking-[0.2em] text-muted-foreground">{l.labelEn}</span>
              </a>
            ))}
            <a href="/pdf" onClick={() => setOpen(false)}
              className="flex items-baseline gap-3 py-4 text-base text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-foreground">
              LOG IN
              <span className="text-xs uppercase tracking-[0.2em] text-muted-foreground">PDF</span>
            </a>
          </nav>
        </div>
      )}
    </header>
  )
}
