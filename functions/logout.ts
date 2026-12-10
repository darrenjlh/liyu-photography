import { COOKIE_NAME } from './_auth'

/** /logout —— 清除通行证 Cookie 并回首页（两个后台页头都有"退出"按钮） */
export const onRequestGet: PagesFunction<Env> = async () =>
  new Response(null, {
    status: 302,
    headers: {
      'Set-Cookie': `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
      Location: '/',
    },
  })
