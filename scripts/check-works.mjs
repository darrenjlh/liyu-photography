#!/usr/bin/env node
/**
 * 作品清单检查 —— 只读，不改任何文件。
 *
 * 作用：把“文件夹里放了什么”和“清单里写了什么”对一遍，
 * 在生成 PDF / 部署之前把问题找出来，而不是等你打开网页发现少了一个项目。
 *
 * 用法：npm run check:works
 */
import { readdirSync, statSync, readFileSync, existsSync } from 'node:fs'
import { join, extname } from 'node:path'

const ROOT = process.cwd()
const WORKS_DIR = join(ROOT, 'src/works')
const MANIFEST = join(ROOT, 'src/data/works.json')
const errors = []

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif'])
/** PDF 一页最多 4 张，页数不设上限 */
const MAX_PER_PAGE = 4
/** 低于这个长边的图，A4 满页印刷会明显发糊（3000px ≈ 254DPI；2000px ≈ 169DPI） */
const MIN_LONG_EDGE = 2000
/** Cloudflare Pages 直传单文件上限 25MiB；JPEG 质量 100 时可能接近 */
const MAX_FILE_BYTES = 25 * 1024 * 1024
const WARN_FILE_BYTES = 20 * 1024 * 1024

/* ------------------------- 读图片尺寸（不装依赖） ------------------------- */

function jpegSize(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null
  let i = 2
  while (i < buf.length) {
    if (buf[i] !== 0xff) {
      i += 1
      continue
    }
    const marker = buf[i + 1]
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2
      continue
    }
    const len = buf.readUInt16BE(i + 2)
    const isSOF = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isSOF) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) }
    }
    i += 2 + len
  }
  return null
}

function pngSize(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) return null
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
}

function imageSize(file) {
  const buf = readFileSync(file)
  return extname(file).toLowerCase() === '.png' ? pngSize(buf) : jpegSize(buf)
}

/* ------------------------------ 读清单 ------------------------------ */

if (!existsSync(MANIFEST)) {
  console.error(`找不到清单文件：${MANIFEST}`)
  process.exit(1)
}
const CATEGORIES = ['architecture', 'food', 'tourism', 'event']

let meta = []
try {
  const data = JSON.parse(readFileSync(MANIFEST, 'utf8'))
  if (!data || !Array.isArray(data.projects)) throw new Error('缺少 projects 数组')
  meta = data.projects
} catch (e) {
  console.error(`清单文件解析失败：${MANIFEST}\n  ${e.message}`)
  process.exit(1)
}
const metaFolders = meta.map((m) => m?.folder).filter(Boolean)

for (const m of meta) {
  if (!m.folder) errors.push('works.json 里有一条缺 folder 字段')
  if (!m.title?.trim()) errors.push(`「${m.folder}」缺 title（中文项目名）`)
  if (!CATEGORIES.includes(m.category)) {
    errors.push(`「${m.folder}」的 category 是「${m.category}」，只能是 ${CATEGORIES.join(' / ')}`)
  }
}
const dup = metaFolders.filter((f, i) => metaFolders.indexOf(f) !== i)
if (dup.length) errors.push(`works.json 里有重复的 folder：${[...new Set(dup)].join('、')}`)

/* ------------------------------ 读文件夹 ------------------------------ */

if (!existsSync(WORKS_DIR)) {
  console.error(`找不到图片目录：${WORKS_DIR}`)
  process.exit(1)
}

const dirs = readdirSync(WORKS_DIR).filter((name) => {
  if (name.startsWith('.')) return false
  return statSync(join(WORKS_DIR, name)).isDirectory()
})

const notes = []
const rows = []

let totalImages = 0
/** gen-webp 生成的 srcset 档位（<名>-1600/-2400.webp）不是独立图片，不计入 */
const WEBP_VARIANT_RE = /-(400|1600|2400)\.webp$/i
for (const dir of dirs) {
  const files = readdirSync(join(WORKS_DIR, dir))
    .filter((f) => IMAGE_EXT.has(extname(f).toLowerCase()) && !WEBP_VARIANT_RE.test(f))
    .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN', { numeric: true }))

  totalImages += files.length
  if (!files.length) errors.push(`「${dir}」里没有图片（jpg / png / webp / avif）`)

  const dims = []
  let minEdge = Infinity
  let minName = ''
  for (const f of files) {
    if (/\s/.test(f)) notes.push(`「${dir}/${f}」文件名里有空格，建议改成 01.jpg 这种`)
    if (/[#?%]/.test(f)) errors.push(`「${dir}/${f}」文件名里有 # ? % ，会打不开链接`)
    const bytes = statSync(join(WORKS_DIR, dir, f)).size
    const mb = (bytes / 1024 / 1024).toFixed(1)
    if (bytes > MAX_FILE_BYTES) {
      errors.push(`「${dir}/${f}」有 ${mb}MB，超过 Cloudflare Pages 单文件 25MB 上限：降 --resize 或降 JPEG 质量`)
    } else if (bytes > WARN_FILE_BYTES) {
      notes.push(`「${dir}/${f}」有 ${mb}MB，接近 Cloudflare Pages 单文件 25MB 上限`)
    }
    let size = null
    try {
      size = imageSize(join(WORKS_DIR, dir, f))
    } catch {
      // 读不了就跳过尺寸判断
    }
    if (!size) continue
    dims.push(`${size.w}×${size.h}`)
    const longEdge = Math.max(size.w, size.h)
    if (longEdge < minEdge) {
      minEdge = longEdge
      minName = f
    }
  }
  if (minEdge < MIN_LONG_EDGE) {
    notes.push(`「${dir}/${minName}」长边只有 ${minEdge}px，A4 满页约 ${Math.round((minEdge / 297) * 25.4)} DPI，建议换 2400px 以上的原图`)
  }

  const inMeta = metaFolders.includes(dir)
  if (!inMeta) {
    notes.push(`「${dir}」有 ${files.length} 张图，但清单里没有条目：会用文件夹名显示、并归到"建筑空间"，建议补上`)
  }
  const uniq = [...new Set(dims)]
  const dimText = uniq.length > 1 ? `${uniq[0]} … ${uniq[uniq.length - 1]}` : uniq[0] ?? '—'
  rows.push({ dir, count: files.length, pages: Math.ceil(files.length / MAX_PER_PAGE), dimText, inMeta })
}

for (const folder of metaFolders) {
  if (!dirs.includes(folder)) errors.push(`清单里的「${folder}」找不到对应文件夹：src/works/${folder}/ 不存在`)
}

/* ------------------------------ 输出 ------------------------------ */

const pad = (s, n) => s + ' '.repeat(Math.max(0, n - [...s].reduce((w, c) => w + (c.charCodeAt(0) > 127 ? 2 : 1), 0)))

console.log('\n作品清单检查 · src/works\n')
if (!rows.length) {
  console.log('  （还没有任何项目文件夹）\n')
} else {
  for (const r of rows) {
    console.log(`  ${pad(r.dir, 24)} ${pad(`${r.count} 张`, 7)} ${pad(`${r.pages} 页`, 6)} ${pad(r.dimText, 22)} ${r.inMeta ? '已在清单' : '未写清单'}`)
  }
  console.log(`\n  合计 ${rows.length} 个项目 / ${totalImages} 张图`)
}

if (notes.length) {
  console.log('\n提示（不影响运行，但建议处理）：')
  for (const n of notes) console.log('  · ' + n)
}
if (errors.length) {
  console.log('\n必须修正：')
  for (const e of errors) console.log('  ✗ ' + e)
  console.log('')
  process.exit(1)
}

console.log('\n检查通过。\n')
