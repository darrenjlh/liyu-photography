import { gate } from './_auth'

/** /pdf.html：与 /pdf 同一道门（防止直接敲文件名绕过） */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => gate(request, env)
export const onRequestHead: PagesFunction<Env> = async ({ request, env }) => gate(request, env)
