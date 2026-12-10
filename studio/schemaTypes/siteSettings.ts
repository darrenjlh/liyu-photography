import { defineField, defineType } from 'sanity'

/**
 * 网站设置（单例）—— 首页文字、首图、联系方式都在这里改，改完前台约 1-2 分钟自动更新。
 * 后台只需维护这一条；字段全中文，首次使用照着填即可。
 */
export const siteSettings = defineType({
  name: 'siteSettings',
  title: '网站设置（首页文案 / 联系方式）',
  type: 'document',
  fields: [
    defineField({
      name: 'heroImage',
      title: '首屏大图',
      type: 'image',
      options: { hotspot: true },
      description: '网站打开第一眼的全屏背景图。建议横图、长边 3000px 左右。拖动可调整焦点位置。',
    }),
    defineField({
      name: 'heroTitle',
      title: '首屏大字（你的名字）',
      type: 'string',
      description: '例如 Leo Jiang，会显示在首屏正中央。',
    }),
    defineField({
      name: 'heroEyebrow',
      title: '首屏顶部小字（选填）',
      type: 'string',
      description: '例如 ARCHITECTURE · FOOD · LANDSCAPE。留空则用默认。',
    }),
    defineField({
      name: 'heroSubtitle',
      title: '首屏副标题（选填）',
      type: 'string',
      description: '例如 建筑空间 · 美食静物 · 风光。留空则用默认。',
    }),
    defineField({
      name: 'credential',
      title: '身份 / 资质（选填）',
      type: 'string',
      description: '例如 视觉中国 / 华盖创意 / 携程 签约摄影师。',
    }),
    defineField({
      name: 'hideCredential',
      title: '隐藏「身份 / 资质」',
      type: 'boolean',
      description: '勾选后网站不显示这一行。',
      initialValue: false,
    }),
    defineField({
      name: 'aboutParagraphs',
      title: '关于我（正文段落）',
      type: 'array',
      of: [{ type: 'text', rows: 4 }],
      description: '一段一条，按你希望的顺序排列。',
    }),
    defineField({
      name: 'services',
      title: '服务范围',
      type: 'array',
      of: [
        {
          type: 'object',
          name: 'service',
          fields: [
            defineField({ name: 'titleEn', title: '标题（英文）', type: 'string' }),
            defineField({ name: 'title', title: '标题（中文）', type: 'string' }),
            defineField({ name: 'desc', title: '说明', type: 'string' }),
          ],
          preview: { select: { title: 'titleEn', subtitle: 'title' } },
        },
      ],
    }),
    defineField({
      name: 'hideServices',
      title: '隐藏「服务范围」',
      type: 'boolean',
      description: '勾选后网站不显示服务范围整块。',
      initialValue: false,
    }),
    defineField({ name: 'email', title: '邮箱', type: 'string' }),
    defineField({ name: 'wechat', title: '微信号', type: 'string' }),
    defineField({
      name: 'hideWechat',
      title: '隐藏微信',
      type: 'boolean',
      description: '勾选后网站不显示微信号（想删掉微信时用这个，而不是清空输入框）。',
      initialValue: false,
    }),
    defineField({ name: 'location', title: '工作地', type: 'string', description: '例如 上海' }),
    defineField({ name: 'brand', title: '品牌名（页脚，中文）', type: 'string' }),
    defineField({ name: 'brandEn', title: '品牌名（导航/页脚，英文）', type: 'string' }),
  ],
  preview: { prepare: () => ({ title: '网站设置（首页文案 / 联系方式）' }) },
})
