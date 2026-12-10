#!/usr/bin/env node
/**
 * 把一堆照片导入成一个作品项目 —— 只读你的源文件夹，复制（不移动、不改原件）。
 * 图片进 src/works/<slug>/，元数据直接写进 src/data/works.json（无需手粘代码）。
 *
 * 用法：
 *   npm run import:works -- --from "/Users/leojiang/Desktop/云间宅" --slug yunzhai \
 *       --title "云间宅" --titleEn "House in the Clouds" --category architecture \
 *       --location 上海 --year 2025 --designer "某某设计" --client "某某品牌" --description "一句话介绍"
 *
 * 可选：
 *   --limit N          最多导入几张（默认全部，不限张数）
 *   --resize 3000      长边压到多少像素（默认 3000；0 = 原样复制）
 *   --featured         置顶（同类排最前）
 *   --force            覆盖已存在的图片文件夹（默认不覆盖）
 *
 * 元数据没填的字段用默认值（标题=文件夹名、分类=architecture），
 * 之后直接改 src/data/works.json 即可；重复导入同一 slug 时保留之前手填的字段。
 */
import { existsSync, mkdirSync, readdirSync, copyFileSync, statSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join, extname, basename } from 'node:path'
import { execFileSync } from 'node:child_process'

const SRC_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.tif', '.tiff', '.heic'])
const CATEGORIES = new Set(['architecture', 'food', 'tourism', 'event'])
/** 用户定档：JPEG 质量 85（画质与体积的标准平衡点，肉眼无损），长边压到 3000px */
const JPEG_QUALITY = 85

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const key = a.slice(2)
    const next = argv[i + 1]
    if (!next || next.startsWith('--')) out[key] = true
    else {
      out[key] = next
      i++
    }
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
const from = typeof args.from === 'string' ? args.from.replace(/^~/, process.env.HOME ?? '') : ''
const slug = typeof args.slug === 'string' ? args.slug.trim() : ''
const limit = args.limit ? Number(args.limit) : Infinity
const resize = args.resize === undefined ? 3000 : Number(args.resize)

if (!from || !slug) {
  console.error(`
用法：
  npm run import:works -- --from "<你的照片文件夹>" --slug <英文名> [选项]

照片文件夹路径：在访达里按住 Option 右键 → 拷贝作为路径名，再粘到这里。
选项：--title 中文名 --titleEn 英文名 --category architecture|food|tourism|event
      --location 地点 --year 年份 --designer 设计师(by) --client 客户(for) --description 介绍 --featured
      --limit N --resize 3000 --force
`)
  process.exit(1)
}

if (!existsSync(from) || !statSync(from).isDirectory()) {
  console.error(`源文件夹不存在：${from}`)
  process.exit(1)
}
if (!/^[a-zA-Z0-9_-]+$/.test(slug)) {
  console.error(`--slug 只能用英文、数字、下划线、短横线：${slug}`)
  process.exit(1)
}
if (args.category && !CATEGORIES.has(args.category)) {
  console.error(`--category 只能是 architecture / food / landscape / event：${args.category}`)
  process.exit(1)
}
if (args.limit !== undefined && (!Number.isFinite(limit) || limit < 1)) {
  console.error('--limit 必须是正整数')
  process.exit(1)
}

/* ------------------------------ 复制图片 ------------------------------ */

const targetDir = join(process.cwd(), 'src/works', slug)
if (existsSync(targetDir) && !args.force) {
  console.error(`已存在 src/works/${slug}/，如果要覆盖请加 --force`)
  process.exit(1)
}
mkdirSync(targetDir, { recursive: true })

const files = readdirSync(from)
  .filter((f) => !f.startsWith('.') && SRC_EXT.has(extname(f).toLowerCase()))
  .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN', { numeric: true }))

if (!files.length) {
  console.error(`"${from}" 里没有找到图片（支持 jpg / png / webp / avif / tif / heic）`)
  process.exit(1)
}

const picked = files.slice(0, limit)
if (files.length > limit) {
  console.log(`源文件夹有 ${files.length} 张，按顺序取前 ${limit} 张（要少导一些请加 --limit N）`)
}

/** sips 是 macOS 自带，用来等比缩放 + 转 JPEG，不需要装东西 */
function hasSips() {
  try {
    execFileSync('sips', ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
const canResize = resize > 0 && hasSips()
if (resize > 0 && !canResize) console.log('（这台机器没有 sips：原样复制，不压缩）')

/** 读原图长边：只压不放 */
function longEdge(file) {
  try {
    const out = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file], { encoding: 'utf8' })
    const w = Number(/pixelWidth:\s*(\d+)/.exec(out)?.[1] ?? 0)
    const h = Number(/pixelHeight:\s*(\d+)/.exec(out)?.[1] ?? 0)
    return Math.max(w, h)
  } catch {
    return 0
  }
}

const pad = (n) => String(n).padStart(2, '0')
const done = []
let shrunk = 0
picked.forEach((file, i) => {
  const dst = join(targetDir, `${pad(i + 1)}.jpg`)
  const src = join(from, file)
  const edge = canResize ? longEdge(src) : 0
  const target = edge ? Math.min(resize, edge) : 0
  // 需要重编码：长边超限要缩小；或原图不是 JPEG（HEIC/PNG/TIFF 转成网页能看的 JPEG）
  const isJpeg = /\.jpe?g$/i.test(file)
  const needConvert = canResize && edge && (target < edge || !isJpeg)

  // 已经是够小的 JPEG：原样复制，不二次编码（再压只会更差）
  if (!needConvert) {
    copyFileSync(src, dst)
    done.push({ src: file, dst: basename(dst), edge })
    return
  }
  try {
    execFileSync(
      'sips',
      ['-Z', String(target), '-s', 'format', 'jpeg', '-s', 'formatOptions', String(JPEG_QUALITY), src, '--out', dst],
      { stdio: 'ignore' }
    )
    shrunk += 1
  } catch {
    copyFileSync(src, dst)
    console.log(`  · ${file} 转换失败，已原样复制`)
  }
  done.push({ src: file, dst: basename(dst), edge })
})

/* ------------------------------ 写 works.json ------------------------------ */

const META = join(process.cwd(), 'src/data/works.json')
let data
try {
  data = JSON.parse(readFileSync(META, 'utf8'))
  if (!data || !Array.isArray(data.projects)) throw new Error('缺少 projects 数组')
} catch (e) {
  console.error(`works.json 解析失败：${e.message}`)
  process.exit(1)
}

const idx = data.projects.findIndex((p) => p?.folder === slug)
const old = idx >= 0 ? data.projects[idx] : {}

/** 没传的字段保留旧值；第一次导入才用默认值 */
function pick(key, fallback) {
  if (args[key] !== undefined && args[key] !== true) return args[key]
  return old[key] ?? fallback
}

const entry = { folder: slug, title: pick('title', slug) }
for (const key of ['titleEn', 'category', 'location', 'year', 'designer', 'client', 'description']) {
  const value = pick(key, key === 'category' ? 'architecture' : undefined)
  if (value !== undefined && value !== true && String(value).trim()) entry[key] = String(value).trim()
}
if (args.featured === true || old.featured === true) entry.featured = true

if (idx >= 0) data.projects[idx] = entry
else data.projects.push(entry)

/** 临时文件 + 原子重命名：中途断电也不会留下半个 JSON */
const tmp = `${META}.tmp-${process.pid}`
writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
renameSync(tmp, META)

/* ------------------------------ 输出 ------------------------------ */

console.log(`\n已导入 ${done.length} 张到 src/works/${slug}/（${shrunk} 张按长边 ≤ ${resize}px / JPEG 质量 ${JPEG_QUALITY} 重编码，其余原样复制）`)
for (const d of done) {
  const note = d.edge && d.edge < 2000 ? `  ⚠ 原图长边只有 ${d.edge}px，印刷会偏软` : ''
  console.log(`  ${d.src}  →  ${d.dst}${note}`)
}

console.log(`\n元数据已写入 src/data/works.json（${idx >= 0 ? '更新已有条目' : '新增条目'}）：`)
console.log(JSON.stringify(entry, null, 2))
if (!args.title && !old.title) console.log('\n（没传 --title，标题暂时用了文件夹名；直接改 works.json 即可）')
console.log('\n下一步：npm run check:works && npm run build')
