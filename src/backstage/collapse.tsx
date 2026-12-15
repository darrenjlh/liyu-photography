import { useCallback, useEffect, useState } from 'react'

/**
 * 后台视图（作品管理 / PDF 下载页）共用的分类折叠状态。
 * · true = 收起；默认全部展开
 * · 状态存 localStorage，刷新后保持；两个视图读写同一份，观感一致
 */
const KEY = 'liyu-cat-collapsed-v1'

function read(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {}
  } catch {
    return {}
  }
}

export function useCollapsedCats() {
  const [state, setState] = useState<Record<string, boolean>>(() =>
    typeof window === 'undefined' ? {} : read()
  )

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      /* 隐私模式 / 存储被禁时忽略，折叠仍在本会话内生效 */
    }
  }, [state])

  const toggle = useCallback((cat: string) => {
    setState((prev) => ({ ...prev, [cat]: !prev[cat] }))
  }, [])

  const isCollapsed = useCallback((cat: string) => !!state[cat], [state])

  return { isCollapsed, toggle }
}

/** 折叠指示三角：收起朝右 ▶，展开朝下 ▼（朝右的 path 顺时针转 90° 即朝下） */
export function CollapseTriangle({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 12 12"
      aria-hidden="true"
      className={`h-2.5 w-2.5 shrink-0 self-center transition-transform duration-150 ${
        open ? 'rotate-90' : ''
      }`}
    >
      <path d="M3.5 1.5 L9.5 6 L3.5 10.5 Z" fill="currentColor" />
    </svg>
  )
}
