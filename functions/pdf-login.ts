import { rateLimited, noteFailure } from './login-guard'
import { COOKIE_NAME, HMAC_MSG, hmacHex, loginPage } from './_auth'

/** 处理登录表单提交：核对账号密码，通过就发通行证 Cookie（7 天有效） */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const blocked = await rateLimited(request, env)
  if (blocked) return blocked

  const form = await request.formData()
  const user = String(form.get('user') ?? '').trim()
  const pass = String(form.get('pass') ?? '').trim()

  // 环境变量做 trim：后台填值时容易带上首尾换行/空格，会导致比对失败甚至
  // Cookie 头里出现换行（换行会让 Workers 拒绝响应头，直接 500）。
  const envUser = String(env.PDF_USER ?? '').trim()
  const envPass = String(env.PDF_PASS ?? '').trim()

  // 环境变量还没配置（或校验异常）：对外只显示"登录失败"，绝不暴露技术细节
  if (!envUser || !envPass) {
    return loginPage('登录失败 LOGIN FAILED')
  }

  if (user !== envUser || pass !== envPass) {
    await noteFailure(request, env)
    return loginPage('账号或密码错误 ACCOUNT / PASSWORD NOT MATCH')
  }

  const token = await hmacHex(envPass, HMAC_MSG)
  return new Response(null, {
    status: 302,
    headers: {
      'Set-Cookie': `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800`,
      Location: '/pdf',
    },
  })
}

/** 用 GET 打开 /pdf-login 时直接回登录入口，不报错 */
export const onRequestGet: PagesFunction<Env> = async () =>
  new Response(null, { status: 302, headers: { Location: '/pdf' } })
