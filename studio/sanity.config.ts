import { defineConfig } from 'sanity'
import { structureTool } from 'sanity/structure'
import { schemaTypes } from './schemaTypes'

/**
 * Sanity 内容后台配置。
 * 部署前：把 projectId 换成你自己在 sanity.io 注册项目时得到的 ID。
 * 部署命令：cd studio && npx sanity deploy  → 会得到一个 xxx.sanity.studio 免费网址
 *
 * 左侧菜单两项：网站设置（单例，只有一条）+ 摄影作品（可多条）
 */
export default defineConfig({
  name: 'liyu-studio',
  title: '栗隅摄影 · 内容后台',
  projectId: 'rcbi5ijd',
  dataset: 'production',
  plugins: [
    structureTool({
      structure: (S) =>
        S.list()
          .title('内容管理')
          .items([
            S.listItem()
              .title('网站设置（首页文案 / 联系方式）')
              .id('siteSettings')
              .child(
                S.document()
                  .schemaType('siteSettings')
                  .documentId('siteSettings')
                  .title('网站设置')
              ),
            S.divider(),
            S.documentTypeListItem('work').title('摄影作品'),
          ]),
    }),
  ],
  schema: { types: schemaTypes },
})
