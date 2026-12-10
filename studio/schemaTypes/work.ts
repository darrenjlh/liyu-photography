import { defineField, defineType } from 'sanity'

/**
 * 作品（案例）数据结构 —— 字段与网站前端一一对应。
 * 后台填的内容会直接显示在网站上。
 */
export const work = defineType({
  name: 'work',
  title: '摄影作品',
  type: 'document',
  fields: [
    defineField({
      name: 'title',
      title: '作品名称（中文）',
      type: 'string',
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'titleEn',
      title: '作品名称（英文，选填）',
      type: 'string',
    }),
    defineField({
      name: 'category',
      title: '分类',
      type: 'string',
      options: {
        list: [
          { title: '建筑空间 / Architecture', value: 'architecture' },
          { title: '美食静物 / Food', value: 'food' },
          { title: '风光 / Landscape', value: 'landscape' },
          { title: '活动记录 / Event', value: 'event' },
        ],
      },
      validation: (Rule) => Rule.required(),
    }),
    defineField({
      name: 'images',
      title: '作品图片（可多选，第一张为封面）',
      type: 'array',
      of: [{ type: 'image', options: { hotspot: true } }],
      description: '建议导出长边 3000px 左右、JPG 质量 100（单张可能 5–10MB）。网站会自动按屏幕缩放，不用手动压图。拖动可调整顺序，第一张是封面。',
      validation: (Rule) => Rule.required().min(1),
    }),
    defineField({
      name: 'description',
      title: '作品描述（选填）',
      type: 'text',
      rows: 3,
    }),
    defineField({
      name: 'location',
      title: '拍摄地点（选填）',
      type: 'string',
    }),
    defineField({
      name: 'year',
      title: '年份（选填）',
      type: 'string',
    }),
    defineField({
      name: 'client',
      title: '合作方（选填）',
      type: 'string',
      description: '如设计机构、品牌方名称，会显示在作品信息里',
    }),
    defineField({
      name: 'featured',
      title: '精选推荐（选填）',
      type: 'boolean',
      initialValue: false,
    }),
    defineField({
      name: 'order',
      title: '排序权重（数字越小越靠前）',
      type: 'number',
      initialValue: 0,
    }),
  ],
  preview: {
    select: { title: 'title', subtitle: 'category', media: 'images.0' },
  },
})
