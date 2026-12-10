import { clientIp, loginBlocked, recordLoginFailure } from './_auth'

/** 两个登录端点共用的限速检查：达到上限就拒绝并提示等待 */
export function rateLimited(request: Request): Response | null {
  const ip = clientIp(request)
  if (!loginBlocked(ip)) return null
  return new Response(
    `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>LOG IN · 栗隅摄影</title><style>body{min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b0b0b;color:#eee;font-family:'Helvetica Neue','PingFang SC',sans-serif;padding:24px}p{max-width:420px;border:1px solid rgba(255,255,255,.14);padding:40px;font-size:14px;letter-spacing:.05em;line-height:1.8}</style></head><body><p>尝试次数过多，请 10 分钟后再试。<br><span style="opacity:.5">TOO MANY ATTEMPTS — TRY AGAIN LATER</span></p></body></html>`,
    { status: 429, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
  )
}

/** 登录失败统一记账 */
export function noteFailure(request: Request): void {
  recordLoginFailure(clientIp(request))
}
