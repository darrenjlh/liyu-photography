/**
 * PDF 登录门的共享逻辑（文件名以 _ 开头，Pages 不把它当路由，仅供其他函数导入）。
 *
 * 原理大白话：打开 /pdf 时先看你浏览器里有没有"通行证"（一个加密 Cookie）。
 * 没有就显示登录页；在登录页输入账号密码，正确的密码在 Cloudflare 环境变量里
 * （PDF_USER / PDF_PASS，不在代码里、不在公开仓库里），核对通过后发通行证。
 *
 * 通行证 = HMAC(PDF_PASS, "liyu-pdf-v1")。校验时用环境变量重算一遍比对，
 * 所以只要环境变量不变，通行证一直有效（Cookie 30 天有效，过期重新登录）。
 */

export interface Env {
  /** Cloudflare Pages 自带静态资源绑定 */
  ASSETS: { fetch: (request: Request) => Promise<Response> }
  /** 后台 Settings → Variables 里配置：登录账号 */
  PDF_USER?: string
  /** 后台配置：登录密码 */
  PDF_PASS?: string
  /** 作品清单/登录限速用的 KV（wrangler.toml 时代已绑定到项目配置） */
  WORKS_KV?: {
    get: (key: string) => Promise<string | null>
    put: (key: string, value: string, opts?: { expirationTtl?: number }) => Promise<void>
  }
}

export const COOKIE_NAME = 'pdf_auth'
export const HMAC_MSG = 'liyu-pdf-v1'

/** 用密钥算 HMAC-SHA256，返回 hex 字符串 */
export async function hmacHex(key: string, msg: string): Promise<string> {
  const enc = new TextEncoder()
  // 注意：第一个参数是密钥格式（raw），第三个才是算法（HMAC）
  const k = await crypto.subtle.importKey(
    'raw',
    enc.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const sig = await crypto.subtle.sign('HMAC', k, enc.encode(msg))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** 读取请求里的指定 Cookie 值 */
function getCookie(request: Request, name: string): string | null {
  const raw = request.headers.get('Cookie')
  if (!raw) return null
  for (const part of raw.split(';')) {
    const [k, ...rest] = part.trim().split('=')
    if (k === name) return rest.join('=')
  }
  return null
}

/** —— 登录失败限速（进程内存级：每个 isolate 一份，仍能显著抬高爆破成本） —— */
const FAILURE_WINDOW = 10 * 60 * 1000
const MAX_FAILURES = 8
const failures = new Map<string, { count: number; first: number }>()

export function clientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') ?? 'unknown'
}

/** 该 IP 近期失败次数已达上限：拒绝继续尝试 */
export function loginBlocked(ip: string): boolean {
  const rec = failures.get(ip)
  if (!rec) return false
  if (Date.now() - rec.first > FAILURE_WINDOW) {
    failures.delete(ip)
    return false
  }
  return rec.count >= MAX_FAILURES
}

/** 记一次登录失败 */
export function recordLoginFailure(ip: string): void {
  const now = Date.now()
  const rec = failures.get(ip)
  if (!rec || now - rec.first > FAILURE_WINDOW) failures.set(ip, { count: 1, first: now })
  else rec.count += 1
}

/** 校验通行证：与环境变量重算的 HMAC 比对（环境变量同样 trim，与签发时保持一致） */
export async function isAuthed(request: Request, env: Env): Promise<boolean> {  const envPass = String(env.PDF_PASS ?? '').trim()
  if (!envPass) return false
  const cookie = getCookie(request, COOKIE_NAME)
  if (!cookie) return false
  const expected = await hmacHex(envPass, HMAC_MSG)
  return cookie === expected
}

/** 登录页（品牌风格，自包含 HTML，无外部依赖）。action 可指向不同登录端点（/pdf 或 /admin 共用样式） */
export function loginPage(error: string | null, action = '/pdf-login'): Response {
  const errHtml = error ? `<p class="err">${error}</p>` : ''
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>LOG IN · 栗隅摄影</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    min-height: 100vh; display: flex; align-items: center; justify-content: center;
    background: #0b0b0b; color: #eee;
    font-family: 'Helvetica Neue', 'PingFang SC', 'Microsoft YaHei', sans-serif;
    padding: 24px;
  }
  .card { width: 100%; max-width: 380px; border: 1px solid rgba(255,255,255,0.14); padding: 48px 40px; }
  .brand { font-size: 20px; letter-spacing: 0.15em; }
  .sub { font-size: 10px; letter-spacing: 0.3em; color: rgba(255,255,255,0.5); margin-top: 6px; }
  .title { margin-top: 40px; font-size: 12px; letter-spacing: 0.25em; color: rgba(255,255,255,0.8); }
  .title::after { content: ''; display: block; width: 44px; height: 1px; background: rgba(255,255,255,0.25); margin-top: 14px; }
  form { margin-top: 28px; display: flex; flex-direction: column; gap: 16px; }
  input {
    width: 100%; padding: 12px 14px; background: rgba(255,255,255,0.04);
    border: 1px solid rgba(255,255,255,0.18); color: #fff; font-size: 14px;
    outline: none; transition: border-color 0.2s;
  }
  input:focus { border-color: rgba(255,255,255,0.5); }
  input::placeholder { color: rgba(255,255,255,0.35); letter-spacing: 0.1em; }
  button {
    margin-top: 8px; padding: 13px; width: 100%; cursor: pointer;
    background: #fff; color: #111; border: 0; font-size: 12px; letter-spacing: 0.3em;
    transition: opacity 0.2s;
  }
  button:hover { opacity: 0.85; }
  .err { margin-top: 16px; font-size: 12px; color: #ff8a80; letter-spacing: 0.05em; }
  .back { display: inline-block; margin-top: 32px; font-size: 11px; letter-spacing: 0.15em; color: rgba(255,255,255,0.4); text-decoration: none; }
  .back:hover { color: rgba(255,255,255,0.7); }
</style>
</head>
<body>
  <div class="card">
    <div class="brand">LEO JIANG</div>
    <div class="sub">栗隅摄影 · STUDIO</div>
    <div class="title">STUDIO ACCESS</div>
    ${errHtml}
    <form method="POST" action="${action}">
      <input type="text" name="user" placeholder="账号 USER" autocomplete="username" required />
      <input type="password" name="pass" placeholder="密码 PASSWORD" autocomplete="current-password" required />
      <button type="submit">LOG IN</button>
    </form>
    <a class="back" href="/">← 返回网站 BACK TO SITE</a>
  </div>
</body>
</html>`
  return new Response(html, {
    status: error ? 401 : 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

/** 没登录时：把受保护页面的静态资源挡在门后；已登录则放行。action 指定登录表单提交到哪个端点 */
export async function gate(request: Request, env: Env, action = '/pdf-login'): Promise<Response> {
  if (await isAuthed(request, env)) {
    return env.ASSETS.fetch(request)
  }
  return loginPage(null, action)
}
