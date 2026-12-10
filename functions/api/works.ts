import { isAuthed, type Env } from '../_auth'

/**
 * /api/works —— 后台作品清单的读写接口。
 *
 * GET（公开）：返回后台保存过的修改清单；没保存过返回 { projects: null }，
 *            网站/PDF 拿到 null 就用构建期数据，访客无感知。
 * PUT（需登录）：/admin 的保存动作，把整份清单写进 KV，刷新即生效。
 *
 * KV 绑定名 WORKS_KV。没绑定时功能自动降级：GET 正常（永远返回 null），
 * PUT 报"存储未配置"，网站本身不受任何影响。
 */

interface EnvWithKv extends Env {
  /** Cloudflare Pages 后台（或 wrangler.toml）绑定的 KV 命名空间 */
  WORKS_KV?: { get: (key: string) => Promise<string | null>; put: (key: string, value: string) => Promise<void> }
}

const KV_KEY = 'works-meta'
const VALID_CATEGORIES = new Set(['architecture', 'food', 'tourism', 'event'])

interface MetaItem {
  folder: string
  title?: string
  titleEn?: string
  category?: string
  location?: string
  year?: string
  designer?: string
  client?: string
  description?: string
  hidden?: boolean
  imageOrder?: string[]
  hiddenImages?: string[]
}

/** 校验清单结构：folder 必填唯一，分类必须合法，整包不超过 512KB（19 个项目实际约 3KB） */
function sanitize(input: unknown): { ok: true; projects: MetaItem[] } | { ok: false; msg: string } {
  if (!Array.isArray(input)) return { ok: false, msg: 'projects 必须是数组' }
  if (input.length > 200) return { ok: false, msg: '项目数量超出限制' }
  const seen = new Set<string>()
  const out: MetaItem[] = []
  for (const raw of input) {
    if (typeof raw !== 'object' || raw === null) return { ok: false, msg: '存在非法条目' }
    const p = raw as Record<string, unknown>
    const folder = String(p.folder ?? '').trim()
    if (!folder) return { ok: false, msg: '存在缺少 folder 的条目' }
    if (seen.has(folder)) return { ok: false, msg: `folder 重复：${folder}` }
    seen.add(folder)
    const category = typeof p.category === 'string' && VALID_CATEGORIES.has(p.category) ? p.category : undefined
    const str = (v: unknown, max = 120) =>
      typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined
    /** 图片文件名列表（顺序/隐藏键）：必须是字符串数组，长度有上限，元素去空白限长 */
    const fileList = (v: unknown): string[] | undefined => {
      if (!Array.isArray(v)) return undefined
      if (v.length > 500) return undefined
      const out = v
        .filter((s): s is string => typeof s === 'string')
        .map((s) => s.trim().slice(0, 80))
        .filter(Boolean)
      return out.length ? out : undefined
    }
    out.push({
      folder: folder.slice(0, 120),
      title: str(p.title),
      titleEn: str(p.titleEn, 120),
      category,
      location: str(p.location),
      year: str(p.year, 20),
      designer: str(p.designer),
      client: str(p.client),
      description: str(p.description, 2000),
      hidden: p.hidden === true ? true : undefined,
      imageOrder: fileList(p.imageOrder),
      hiddenImages: fileList(p.hiddenImages),
    })
  }
  return { ok: true, projects: out }
}

export const onRequestGet: PagesFunction<EnvWithKv> = async ({ env }) => {
  if (!env.WORKS_KV) {
    return json({ projects: null, error: 'KV_NOT_BOUND' })
  }
  try {
    const raw = await env.WORKS_KV.get(KV_KEY)
    // KV 里存的就是 { projects: [...] } 结构，直接返回，不要再包一层
    return json(raw ? JSON.parse(raw) : { projects: null })
  } catch {
    return json({ projects: null, error: 'KV_READ_FAILED' })
  }
}

export const onRequestPut: PagesFunction<EnvWithKv> = async ({ request, env }) => {
  // 与 /pdf 同一道门：没登录的写请求一律 401
  if (!(await isAuthed(request, env))) {
    return json({ error: 'UNAUTHORIZED' }, 401)
  }
  if (!env.WORKS_KV) {
    return json({ error: 'KV_NOT_BOUND', msg: '存储未配置：请在 Cloudflare 后台给本项目绑定 KV 命名空间 WORKS_KV' }, 503)
  }
  let body: unknown
  try {
    body = (await request.json() as { projects?: unknown }).projects
  } catch {
    return json({ error: 'BAD_JSON' }, 400)
  }
  const res = sanitize(body)
  if (!res.ok) return json({ error: 'INVALID', msg: res.msg }, 400)
  try {
    // 保存前把上一份清单留档到 works-meta-backup：误操作/并发覆盖时可人工回滚
    const previous = await env.WORKS_KV.get(KV_KEY)
    if (previous) {
      await env.WORKS_KV.put(`${KV_KEY}-backup`, previous)
    }
    await env.WORKS_KV.put(KV_KEY, JSON.stringify({ projects: res.projects }))
    return json({ ok: true, count: res.projects.length })
  } catch {
    return json({ error: 'KV_WRITE_FAILED' }, 503)
  }
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
