import { rateLimited, noteFailure } from './login-guard'
import { COOKIE_NAME, HMAC_MSG, hmacHex, loginPage } from './_auth'

/**
 * /admin-login —— 管理后台的登录提交端点。
 * 与 /pdf-login 共用同一组环境变量（PDF_USER / PDF_PASS）与通行证 Cookie，
 * 登录一次后 /pdf 和 /admin 同时放行。
 */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const blocked = await rateLimited(request, env)
  if (blocked) return blocked

  const form = await request.formData()
  const user = String(form.get('user') ?? '').trim()
  const pass = String(form.get('pass') ?? '').trim()

  const envUser = String(env.PDF_USER ?? '').trim()
  const envPass = String(env.PDF_PASS ?? '').trim()

  // 环境变量还没配置（或校验异常）：对外只显示"登录失败"，绝不暴露技术细节
  if (!envUser || !envPass) {
    return loginPage('登录失败 LOGIN FAILED', '/admin-login')
  }

  if (user !== envUser || pass !== envPass) {
    await noteFailure(request, env)
    return loginPage('账号或密码错误 ACCOUNT / PASSWORD NOT MATCH', '/admin-login')
  }

  const token = await hmacHex(envPass, HMAC_MSG)
  return new Response(null, {
    status: 302,
    headers: {
      'Set-Cookie': `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800`,
      Location: '/admin',
    },
  })
}

/** 用 GET 打开 /admin-login 时直接回管理后台入口，不报错 */
export const onRequestGet: PagesFunction<Env> = async () =>
  new Response(null, { status: 302, headers: { Location: '/admin' } })
