/**
 * Sanity 配置一致性检查（studio 构建前会跑，也可以手动 `npm run check:sanity`）。
 *
 * 检查两处 Project ID 是否填了、是否**一致**：
 *   1. studio/sanity.config.ts            —— 内容后台连哪个项目
 *   2. src/lib/config.ts 的 sanityProjectId —— 网站前端连哪个项目
 *
 * 这两处最容易漏一处：只在后台配置里填了，网站会一直显示示例作品，
 * 而且看起来"一切正常"（示例作品本来就是占位数据），非常难自己发现。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(here, '../..')

const read = (p) => readFileSync(p, 'utf8')
const studioSrc = read(resolve(here, '../sanity.config.ts'))
const siteSrc = read(resolve(projectRoot, 'src/lib/config.ts'))

const studioId = studioSrc.match(/projectId:\s*['"]([^'"]*)['"]/)?.[1] ?? ''
const siteId = siteSrc.match(/sanityProjectId:\s*['"]([^'"]*)['"]/)?.[1] ?? ''
const studioDataset = studioSrc.match(/dataset:\s*['"]([^'"]+)['"]/)?.[1] ?? ''
const siteDataset = siteSrc.match(/sanityDataset:\s*['"]([^'"]+)['"]/)?.[1] ?? ''

const red = (s) => `\x1b[31m${s}\x1b[0m`
const green = (s) => `\x1b[32m${s}\x1b[0m`
const dim = (s) => `\x1b[2m${s}\x1b[0m`

const fail = (lines) => {
  console.error('\n' + red('✖ 构建已中止：Sanity 配置不完整或不一致。') + '\n')
  for (const l of lines) console.error('  ' + l)
  console.error(
    '\n' +
      dim('  Project ID 在 sanity.io/manage → 你的项目 → Project ID 处复制（8 位左右小写字母数字）。') +
      '\n' +
      dim('  要改两处：studio/sanity.config.ts 与 src/lib/config.ts（必须一致）。') +
      '\n'
  )
  process.exit(1)
}

if (!studioId || studioId === 'YOUR_PROJECT_ID') {
  fail(['studio/sanity.config.ts 里的 projectId 还是占位值 YOUR_PROJECT_ID。'])
}
if (!siteId) {
  fail([
    'src/lib/config.ts 里的 sanityProjectId 还是空的 ——',
    dim('  这种情况下网站在读本地示例作品，后台怎么改都不会生效。'),
  ])
}
if (!/^[a-z0-9-]+$/i.test(studioId)) {
  fail([`Project ID 格式可疑："${studioId}"`, dim('  正常是 8 位左右的小写字母数字，例如 zp7mbokg。')])
}
if (studioId !== siteId) {
  fail([
    `两处不一致：studio = "${studioId}"，网站 = "${siteId}"。`,
    dim('  网站与后台必须指向同一个项目，否则会出现"后台有内容、网站不显示"。'),
  ])
}
if (studioDataset !== siteDataset) {
  fail([`数据集不一致：studio = "${studioDataset}"，网站 = "${siteDataset}"。`])
}

console.log(green(`✓ Sanity 配置一致：projectId = ${studioId} / dataset = ${studioDataset}`))
