import { Navbar } from '@/sections/Navbar'
import { Hero } from '@/sections/Hero'
import { About } from '@/sections/About'
import { Gallery } from '@/sections/Gallery'
import { useSiteSettings } from '@/hooks/useSiteSettings'
import { SiteSettingsContext, useSettings } from '@/context/SiteSettingsContext'

function Footer() {
  const s = useSettings()
  return (
    <footer className="border-t border-border/50 py-10">
      <div className="mx-auto flex max-w-[1200px] flex-col items-center justify-between gap-4 px-6 text-xs tracking-wider text-muted-foreground md:flex-row md:px-12">
        <span className="font-display text-lg tracking-widest text-foreground/80">
          {s.brandEn}
        </span>
        <span>© {new Date().getFullYear()} {s.brand}. All rights reserved.</span>
        <a href="#top" className="transition-colors hover:text-foreground">回到顶部 ↑</a>
      </div>
    </footer>
  )
}

export default function App() {
  const settings = useSiteSettings()
  return (
    <SiteSettingsContext.Provider value={settings}>
      <div className="min-h-screen bg-background">
        <Navbar />
        <main>
          <Hero />
          <Gallery />
          <About />
        </main>
        <Footer />
      </div>
    </SiteSettingsContext.Provider>
  )
}
