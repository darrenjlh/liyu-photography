import { useBackstageView } from './viewContext'

/**
 * 「案例下载 / 作品管理」页内切换按钮。
 * 放在 PdfApp 与 AdminApp 各自的页头里，点击即换视图（无刷新）。
 */
export function ViewToggle() {
  const { view, setView } = useBackstageView()
  const btn = (active: boolean) =>
    `px-3 py-1.5 text-[11px] tracking-[0.14em] transition-colors ${
      active
        ? 'bg-foreground text-background'
        : 'text-muted-foreground hover:text-foreground'
    }`
  return (
    <div className="flex shrink-0 items-center border border-border" role="tablist" aria-label="后台视图切换">
      <button role="tab" aria-selected={view === 'pdf'} onClick={() => setView('pdf')} className={btn(view === 'pdf')}>
        案例下载 PDF
      </button>
      <button role="tab" aria-selected={view === 'admin'} onClick={() => setView('admin')} className={btn(view === 'admin')}>
        作品管理 ADMIN
      </button>
    </div>
  )
}
