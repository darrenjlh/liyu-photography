import { useState } from 'react'
import { Mail, MessageCircle, Check } from 'lucide-react'
import { useSettings } from '@/context/SiteSettingsContext'

export function About() {
  const [copied, setCopied] = useState(false)
  const s = useSettings()

  const copyWechat = async () => {
    if (!s.wechat) return
    try {
      await navigator.clipboard.writeText(s.wechat)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <section id="about" className="scroll-mt-20 border-b border-border py-28 md:py-36">
      <div className="mx-auto grid max-w-[1200px] gap-12 px-6 md:grid-cols-[0.7fr_1.3fr] md:gap-20 md:px-12">
        <div>
          <p className="text-[11px] tracking-[0.4em] text-muted-foreground">02 — ABOUT</p>
          <h2 className="font-display mt-5 text-5xl tracking-wide md:text-6xl">About</h2>
          <p className="mt-3 text-base tracking-[0.15em] text-muted-foreground">关于我</p>
        </div>

        <div>
          {s.credential && (
            <p className="mb-8 inline-block border-y border-border py-3 text-[13px] tracking-[0.08em] text-foreground">
              {s.credential}
            </p>
          )}
          <div
            className="space-y-6 text-[15px] leading-[2] text-foreground/85"
            style={{ textAlign: 'justify', textJustify: 'inter-word', lineBreak: 'strict' }}
          >
            {s.aboutParagraphs.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>

          {s.services.length > 0 && (
            <div className="mt-14 border-t border-border pt-8">
              <p className="text-[11px] tracking-[0.3em] text-muted-foreground">SERVICES · 服务范围</p>
              <div className="mt-6 grid gap-8 sm:grid-cols-3">
                {s.services.map((svc) => (
                  <div key={svc.titleEn || svc.title}>
                    <h3 className="font-display text-xl tracking-wide">{svc.titleEn}</h3>
                    <p className="mt-1 text-xs tracking-[0.15em] text-foreground/70">{svc.title}</p>
                    <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">{svc.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 联系信息并入关于 */}
          <div className="mt-16 border-t border-border pt-10">
            <p className="text-[11px] tracking-[0.3em] text-muted-foreground">CONTACT · 联系</p>
            <h3 className="font-apple mt-6 text-3xl leading-tight md:text-4xl">Create something together</h3>
            <div className="mt-8 space-y-4">
              <a href={`mailto:${s.email}`} className="flex items-center gap-3 text-[14px] transition-colors hover:text-accent">
                <Mail size={16} strokeWidth={1.5} /> {s.email}
              </a>
              {s.wechat && (
                <button onClick={copyWechat} className="flex items-center gap-3 text-[14px] transition-colors hover:text-accent">
                  {copied ? <Check size={16} strokeWidth={1.5} /> : <MessageCircle size={16} strokeWidth={1.5} />}
                  {copied ? '微信号已复制' : `微信 ${s.wechat}（点击复制）`}
                </button>
              )}
              <p className="text-[13px] text-muted-foreground">工作地 · {s.location}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
