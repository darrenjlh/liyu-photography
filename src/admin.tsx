import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { BackstageShell } from './backstage/BackstageShell'

// /admin 入口：登录后默认显示「作品管理」，头部按钮可切到「案例下载」
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BackstageShell initial="admin" />
  </StrictMode>
)
