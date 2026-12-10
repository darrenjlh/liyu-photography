import { COOKIE_NAME, HMAC_MSG, hmacHex, loginPage } from './_auth'

/** 处理登录表单提交：核对账号密码，通过就发 30 天通行证 Cookie */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const form = await request.formData()
  const user = String(form.get('user') ?? '').trim()
  const pass = String(form.get('pass') ?? '').trim()

  // 环境变量做 trim：后台填值时容易带上首尾换行/空格，会导致比对失败甚至
  // Cookie 头里出现换行（换行会让 Workers 拒绝响应头，直接 500）。
  const envUser = String(env.PDF_USER ?? '').trim()
  const envPass = String(env.PDF_PASS ?? '').trim()

  // 环境变量还没配置时给出明确提示（只在登录失败时可见）
  if (!envUser || !envPass) {
    return loginPage('登录失败：服务端尚未配置 PDF_USER / PDF_PASS 环境变量')
  }

  if (user !== envUser || pass !== envPass) {
    return loginPage('账号或密码错误 ACCOUNT / PASSWORD NOT MATCH')
  }

  try {
    const token = await hmacHex(envPass, HMAC_MSG)
    return new Response(null, {
      status: 302,
      headers: {
        'Set-Cookie': `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`,
        Location: '/pdf',
      },
    })
  } catch (e) {
    // 临时调试：把真实报错带出来定位 500，定位后移除
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e)
    return loginPage(`DEBUG: ${msg}`)
  }
}

/** 用 GET 打开 /pdf-login 时直接回登录入口，不报错 */
export const onRequestGet: PagesFunction<Env> = async () =>
  new Response(null, { status: 302, headers: { Location: '/pdf' } })
