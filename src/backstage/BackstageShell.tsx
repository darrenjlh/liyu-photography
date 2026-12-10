import { useEffect, useState } from 'react'
import type { BackstageView } from './viewContext'
import { BackstageViewContext } from './viewContext'
import PdfApp from '@/pdf/PdfApp'
import AdminApp from '@/admin/AdminApp'

/**
 * 登录后后台的共用外壳：/pdf 与 /admin 是同一个页面，
 * 头部「案例下载 / 作品管理」按钮页内切换（不刷新、不用重新登录）。
 *
 * initial 决定默认视图（/pdf → 案例下载，/admin → 作品管理），
 * 并把当前视图同步到地址 hash（#pdf / #admin），刷新后保持所在视图。
 */
export function BackstageShell({ initial }: { initial: BackstageView }) {
  const [view, setView] = useState<BackstageView>(() => {
    if (typeof window === 'undefined') return initial
    const h = window.location.hash.replace('#', '')
    return h === 'admin' || h === 'pdf' ? (h as BackstageView) : initial
  })

  useEffect(() => {
    const newHash = `#${view}`
    if (window.location.hash !== newHash) {
      history.replaceState(null, '', newHash)
    }
  }, [view])

  return (
    <BackstageViewContext.Provider value={{ view, setView }}>
      {view === 'pdf' ? <PdfApp /> : <AdminApp />}

    </BackstageViewContext.Provider>
  )
}
