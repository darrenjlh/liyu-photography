import { gate } from './_auth'

/** /pdf 路由：有通行证放行静态页，没有返回登录页 */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => gate(request, env)
export const onRequestHead: PagesFunction<Env> = async ({ request, env }) => gate(request, env)
