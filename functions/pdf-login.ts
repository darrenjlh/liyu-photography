import { COOKIE_NAME, HMAC_MSG, hmacHex, loginPage } from './_auth'

/** 处理登录表单提交：核对账号密码，通过就发 30 天通行证 Cookie */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const form = await request.formData()
  const user = String(form.get('user') ?? '')
  const pass = String(form.get('pass') ?? '')

  // 环境变量还没配置时给出明确提示（只在登录失败时可见）
  if (!env.PDF_USER || !env.PDF_PASS) {
    return loginPage('登录失败：服务端尚未配置 PDF_USER / PDF_PASS 环境变量')
  }

  if (user !== env.PDF_USER || pass !== env.PDF_PASS) {
    return loginPage('账号或密码错误 ACCOUNT / PASSWORD NOT MATCH')
  }

  const token = await hmacHex(env.PDF_PASS, HMAC_MSG)
  return new Response(null, {
    status: 302,
    headers: {
      'Set-Cookie': `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`,
      Location: '/pdf',
    },
  })
}

/** 用 GET 打开 /pdf-login 时直接回登录入口，不报错 */
export const onRequestGet: PagesFunction<Env> = async () =>
  new Response(null, { status: 302, headers: { Location: '/pdf' } })
