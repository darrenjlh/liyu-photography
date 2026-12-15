#!/usr/bin/env node
/**
 * 构建前生成 WebP 多档位：src/works/<项目>/<名>-{400,640,960,1600,2400}.webp。
 * · 主图仍是 JPG（PDF 生成器继续用原图），网站用 <img srcset> 按 device 分档
 *   400=后台胶卷 / 640+960=前台卡片与移动端 / 1600+2400=大屏与灯箱
 * · 幂等：变体已存在且比源图新就跳过，重复构建几乎零耗时
 * · 原图长边不足某档的不生成该档（不放大）
 * 跑法：npm run prebuild（build 前自动执行），也可手动 node scripts/gen-webp.mjs
 */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(process.cwd(), 'src/works')
/** 400=后台胶卷 / 640+960=前台卡片与移动端 / 1600+2400=大屏与灯箱 */
const EDGES = [400, 640, 960, 1600, 2400]
const QUALITY = 78
const SKIP_RE = /-(400|640|960|1600|2400)\.webp$/i

let sharp
try {
  sharp = (await import('sharp')).default
} catch {
  console.error('[gen-webp] 缺少 sharp：npm i -D sharp 后重试（本步骤跳过，网站仍可用原图）')
  process.exit(0)
}

if (!existsSync(ROOT)) {
  console.log('[gen-webp] 没有 src/works 目录，跳过')
  process.exit(0)
}

const folders = readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isDirectory())
let made = 0
let skipped = 0
let fresh = 0
const t0 = Date.now()

for (const dir of folders) {
  const folderPath = join(ROOT, dir.name)
  const files = readdirSync(folderPath).filter(
    (f) => /\.(jpe?g|png|avif)$/i.test(f) && !SKIP_RE.test(f) && !f.startsWith('.')
  )
  for (const file of files) {
    const srcPath = join(folderPath, file)
    const srcStat = statSync(srcPath)
    const meta = await sharp(srcPath).metadata()
    const srcLong = Math.max(meta.width ?? 0, meta.height ?? 0)
    const stem = file.replace(/\.(jpe?g|png|avif)$/i, '')

    for (const edge of EDGES) {
      if (srcLong && edge >= srcLong) continue // 原图本来就小：不放大
      const outPath = join(folderPath, `${stem}-${edge}.webp`)
      if (existsSync(outPath)) {
        const outStat = statSync(outPath)
        if (outStat.mtimeMs >= srcStat.mtimeMs) {
          fresh += 1
          continue // 源图没变：跳过
        }
      }
      await sharp(srcPath)
        .rotate() // 按 EXIF 摆正
        .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: QUALITY })
        .toFile(outPath)
      made += 1
    }
    skipped += EDGES.filter((e) => srcLong && e >= srcLong).length
  }
}

console.log(
  `[gen-webp] 新生成 ${made} 个 · 已是最新 ${fresh} 个 · 原图偏小跳过 ${skipped} 档 · 耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s`
)
