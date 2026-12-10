import { gate } from './_auth'

/** /admin 路由：有通行证放行管理后台静态页，没有返回登录页 */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => gate(request, env, '/admin-login')
export const onRequestHead: PagesFunction<Env> = async ({ request, env }) => gate(request, env, '/admin-login')
