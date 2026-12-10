/**
 * PDF 文案的本地存取。
 *
 * 三条硬规则（别看代码小，全是踩过坑换来的）：
 *
 * 1. **只存"用户动过的字段"**，不存整份快照。
 *    以前存的是 `{texts:{name,credential,email,wechat,paragraphs}}` 整块，
 *    于是"没改过的字段"也被固定成了当时的默认值，后台文案更新后 PDF 里永远是旧的。
 *    现在 `fields` 里出现的键 = 用户动过，没出现的键 = 用默认。
 *
 * 2. **空字符串是有效值，不是"没填"**。
 *    `fields.wechat = ''` 表示"用户主动把微信号删了"，必须保持空。
 *    只有当键**完全不存在**时才回退默认。否则想删一行永远删不掉。
 *
 * 3. **永远不写 localStorage.clear()**。
 *    清空等于把用户的文案、勾选、设置一起抹掉。这里只做单键 removeItem，
 *    而且必须由用户点两下「恢复默认」才执行。
 */

import type { DocTexts } from './generate'

/** 存储键。名字里的 v1 是历史遗留，值内部用 version 字段做版本判断 */
export const COPY_KEY = 'liyu-pdf-copy-v1'

/** 当前数据格式版本 */
export const COPY_VERSION = 2

/** 简介页可编辑的字段 */
export const TEXT_FIELDS = ['name', 'credential', 'email', 'wechat', 'paragraphs'] as const

/** 单个项目的可编辑字段。缺键 = 用后台原文案；空串 = 用户主动清空 */
export interface ProjectCopyFields {
  title?: string
  titleEn?: string
  description?: string
}

export interface CopyStore {
  version: number
  fields: Partial<DocTexts>
  projects: Record<string, ProjectCopyFields>
  savedAt: number
}

/** 一个字段算不算"用户动过" */
export function isTouched(fields: Partial<DocTexts>, key: keyof DocTexts): boolean {
  return Object.prototype.hasOwnProperty.call(fields, key)
}

/**
 * 合并：默认值打底，用户字段覆盖。
 * 显式 undefined 一律跳过（JSON 里不会存 undefined，但手写备份可能有）。
 */
export function mergeTexts(defaults: DocTexts, fields: Partial<DocTexts>): DocTexts {
  const out: Record<string, unknown> = { ...defaults }
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined) out[k] = v
  }
  return out as unknown as DocTexts
}

/** 项目文案合并：缺键回退后台原文案，空串保持空 */
export function mergeProjectCopy(
  base: { title: string; titleEn?: string; description?: string },
  fields?: ProjectCopyFields
): { title: string; titleEn: string; description: string } {
  return {
    title: fields?.title !== undefined ? fields.title : base.title,
    titleEn: fields?.titleEn !== undefined ? fields.titleEn : base.titleEn ?? '',
    description: fields?.description !== undefined ? fields.description : base.description ?? '',
  }
}

/** 统计"用户动过几项"，用于界面提示 */
export function countTouched(fields: Partial<DocTexts>, projects: Record<string, ProjectCopyFields>) {
  let textFields = 0
  for (const k of TEXT_FIELDS) if (isTouched(fields, k)) textFields += 1
  let projectFields = 0
  for (const p of Object.values(projects)) {
    for (const v of [p.title, p.titleEn, p.description]) if (v !== undefined) projectFields += 1
  }
  return { textFields, projectFields, projects: Object.keys(projects).length }
}

function sameParagraphs(a: unknown, b: unknown) {
  if (!Array.isArray(a) || !Array.isArray(b)) return JSON.stringify(a) === JSON.stringify(b)
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * 读盘 + 迁移。
 * - v2：直接用
 * - v1（旧版整块 texts）：与当前默认值逐字段比对，只把**真改过**的字段迁移成 fields，
 *   这样旧数据不会把"当时恰好等于默认值"的字段也锁死。
 * - 坏数据：当没存过，绝不抛错到界面
 */
export function parseCopy(
  raw: string | null,
  defaults: DocTexts
): { store: CopyStore; migrated: boolean } {
  const empty: CopyStore = { version: COPY_VERSION, fields: {}, projects: {}, savedAt: 0 }
  if (!raw) return { store: empty, migrated: false }

  let p: Record<string, unknown>
  try {
    p = JSON.parse(raw) as Record<string, unknown>
  } catch {
    return { store: empty, migrated: false }
  }
  if (!p || typeof p !== 'object') return { store: empty, migrated: false }

  const projects =
    p.projects && typeof p.projects === 'object'
      ? (p.projects as Record<string, ProjectCopyFields>)
      : {}

  // v2
  if (p.version === COPY_VERSION && p.fields && typeof p.fields === 'object') {
    return {
      store: {
        version: COPY_VERSION,
        fields: p.fields as Partial<DocTexts>,
        projects,
        savedAt: typeof p.savedAt === 'number' ? p.savedAt : 0,
      },
      migrated: false,
    }
  }

  // v1：{ texts: DocTexts, projects, savedAt }
  const fields: Partial<DocTexts> = {}
  const old = p.texts
  if (old && typeof old === 'object') {
    const t = old as Partial<DocTexts>
    for (const k of TEXT_FIELDS) {
      const v = t[k]
      if (v === undefined) continue
      const same =
        k === 'paragraphs' ? sameParagraphs(v, defaults.paragraphs) : v === defaults[k]
      if (!same) (fields as Record<string, unknown>)[k] = v
    }
  }

  return {
    store: {
      version: COPY_VERSION,
      fields,
      projects,
      savedAt: typeof p.savedAt === 'number' ? p.savedAt : 0,
    },
    migrated: true,
  }
}

/** 导出备份：带版本号和导出时间，换电脑/换端口靠它还原 */
export function buildBackup(store: CopyStore) {
  return JSON.stringify(
    {
      app: 'liyu-portfolio-pdf',
      exportedAt: new Date().toISOString(),
      version: store.version,
      fields: store.fields,
      projects: store.projects,
      savedAt: store.savedAt,
    },
    null,
    2
  )
}

/**
 * 导入备份：v2 直接吃；v1 走迁移；其它形状报错给界面。
 * 注意——导入是"替换"，不会与现有文案合并（合并会产生不知道该听谁的字段）。
 */
export function parseBackup(text: string, defaults: DocTexts): CopyStore {
  let p: Record<string, unknown>
  try {
    p = JSON.parse(text) as Record<string, unknown>
  } catch {
    throw new Error('这个文件不是 JSON，请选择「作品集文案备份.json」')
  }
  if (!p || typeof p !== 'object') throw new Error('备份内容为空')

  const hasFields = p.fields && typeof p.fields === 'object'
  const hasTexts = p.texts && typeof p.texts === 'object'
  if (!hasFields && !hasTexts) {
    throw new Error('这个 JSON 里没有文案字段（可能是别的备份文件）')
  }

  const { store } = parseCopy(JSON.stringify(p), defaults)
  return { ...store, savedAt: Date.now() }
}
