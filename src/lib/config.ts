import type { SiteConfig, SiteSettings } from '@/types'

/**
 * 网站配置文件 —— 你只需要改这一个文件即可个性化你的网站。
 * 改完重新部署后生效。
 *
 * ⚠️ 隐私：这个文件会随代码推到 GitHub 公开仓库，任何人可见。
 * 只放邮箱和微信号，绝对不要写手机号、密码、任何令牌。
 *
 * 作品（照片 + 项目文案）不在这里，在 src/data/works.json + src/works/ 文件夹。
 * 这里只管"我是谁、做什么、怎么联系"这类全站文案。
 */
export const siteConfig: SiteConfig = {
  brand: '栗隅摄影',
  brandEn: 'LEO JIANG',
  heroName: 'Leo Jiang',
  heroEyebrow: 'ARCHITECTURE · FOOD · TOURISM · EVENT',
  heroSubtitle: '',
  credential: '视觉中国 / Getty Images / 携程 签约摄影师',
  aboutParagraphs: [
    '蒋利豪（Leo Jiang），独立摄影师。生于四川，本科休学旅居澳洲一年，在多元文化和不同的生活范式中拓展观察视角，建立个人视觉叙事。2018 年起专职商业摄影，拍摄空间、美食静物与商业活动记录，现居上海。',
    '合作客户涵盖媒体、品牌、商家与设计师。以佳能全画幅与富士中画幅数码系统创作影像，兼顾画面质感与商业场景的落地实用性。',
  ],
  services: [
    { title: '建筑空间', titleEn: 'Architecture', desc: '餐饮、办公、私宅、商业空间的影像表达' },
    { title: '美食静物', titleEn: 'Food & Still Life', desc: '料理、产品、品牌视觉的质感呈现' },
    { title: '品牌合作', titleEn: 'Brand Projects', desc: '为品牌提供定制影像服务' },
  ],
  email: 'leojlh@foxmail.com',
  wechat: 'leobanli',
  location: '上海',
}

/** 首页文案默认值：接后台前 / 读取失败时的回退，保证没接后台也能预览 */
export function defaultSettings(): SiteSettings {
  return {
    brand: siteConfig.brand,
    brandEn: siteConfig.brandEn,
    /** 首页背景 = PDF 封面，两处保持一致（用户定的规则） */
    heroImage: '/images/cover-leo-7248.jpg',
    /** 首屏 WebP 多档：手机 186KB / 平板 482KB / 大屏 958KB，替代 2.4MB 原图 */
    heroImageSrcset: [
      '/images/cover-leo-7248-960.webp 960w',
      '/images/cover-leo-7248-1600.webp 1600w',
      '/images/cover-leo-7248-2400.webp 2400w',
    ].join(', '),
    /** PDF 作品集封面：LEO-LEO_7248（建筑）。不填则回退到 heroImage */
    pdfCoverImage: '/images/cover-leo-7248.jpg',
    heroTitle: siteConfig.heroName,
    heroEyebrow: siteConfig.heroEyebrow,
    heroSubtitle: siteConfig.heroSubtitle,
    aboutParagraphs: siteConfig.aboutParagraphs,
    credential: siteConfig.credential,
    services: siteConfig.services,
    email: siteConfig.email,
    wechat: siteConfig.wechat,
    location: siteConfig.location,
  }
}
