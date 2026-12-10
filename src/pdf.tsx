import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { BackstageShell } from './backstage/BackstageShell'

// /pdf 入口：登录后默认显示「案例下载」，头部按钮可切到「作品管理」
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BackstageShell initial="pdf" />
  </StrictMode>
)
