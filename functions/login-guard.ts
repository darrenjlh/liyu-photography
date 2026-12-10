import { clientIp, loginBlocked, recordLoginFailure, type Env } from './_auth'

/** 登录失败限速：内存层（同 isolate 立即生效）+ KV 层（跨 isolate 持久计数） */
const FAILURE_WINDOW = 10 * 60 * 1000
const MAX_FAILURES = 8

interface FailRecord {
  count: number
  first: number
}

function readRec(raw: string | null): FailRecord | null {
  if (!raw) return null
  try {
    const p = JSON.parse(raw) as FailRecord
    if (typeof p.count === 'number' && typeof p.first === 'number') return p
  } catch {
    /* 忽略坏数据 */
  }
  return null
}

function recBlocked(p: FailRecord | null): boolean {
  if (!p) return false
  if (Date.now() - p.first > FAILURE_WINDOW) return false
  return p.count >= MAX_FAILURES
}

/** 达到失败上限：返回 429 提示页；否则返回 null 放行 */
export async function rateLimited(request: Request, env: Env): Promise<Response | null> {
  const ip = clientIp(request)
  if (loginBlocked(ip)) return blockedPage()
  let kvRec: FailRecord | null = null
  try {
    kvRec = readRec(await env.WORKS_KV?.get(`login-fail:${ip}`))
  } catch {
    /* KV 异常不阻断登录，内存层仍在 */
  }
  if (recBlocked(kvRec)) return blockedPage()
  return null
}

/** 登录失败统一记账（内存 + KV 各记一份） */
export async function noteFailure(request: Request, env: Env): Promise<void> {
  const ip = clientIp(request)
  recordLoginFailure(ip)

  try {
    const raw = await env.WORKS_KV?.get(`login-fail:${ip}`)
    const prev = readRec(raw)
    const now = Date.now()
    const next: FailRecord =
      !prev || now - prev.first > FAILURE_WINDOW
        ? { count: 1, first: now }
        : { count: prev.count + 1, first: prev.first }
    await env.WORKS_KV?.put(`login-fail:${ip}`, JSON.stringify(next), { expirationTtl: 900 })
  } catch {
    /* KV 异常时内存层兜底 */
  }
}

function blockedPage(): Response {
  return new Response(
    `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>LOG IN · 栗隅摄影</title><style>body{min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b0b0b;color:#eee;font-family:'Helvetica Neue','PingFang SC',sans-serif;padding:24px}p{max-width:420px;border:1px solid rgba(255,255,255,.14);padding:40px;font-size:14px;letter-spacing:.05em;line-height:1.8}</style></head><body><p>尝试次数过多，请 10 分钟后再试。<br><span style="opacity:.5">TOO MANY ATTEMPTS — TRY AGAIN LATER</span></p></body></html>`,
    { status: 429, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
  )
}
