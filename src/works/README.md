# 作品照片放这里

一个项目一个文件夹，文件夹里放这个项目的照片。

```
src/works/
  shanghai-villa/
    01.jpg
    02.jpg
    03.jpg
  morning-table/
    01.jpg
    02.jpg
```

规则：

- **文件名决定顺序**（01 → 02 → 03），**第一张自动做封面**。网站和 PDF 都用这个顺序。
- 支持的格式：jpg / jpeg / png / webp / avif。
- 建议长边 2400–3000px、sRGB、单张 1–3MB。低于 2000px 印在 A4 上会偏软（`npm run check:works` 会提醒）。
- 文件名不要带空格、`#`、`?`、`%`。
- 一个项目**不限张数**：PDF 按每页最多 4 张自动拆页，页数不设上限；9 张以上均分，不会留只有一张的废页。

放完照片后，项目信息写进 `src/data/works.json`（纯 JSON 数据，不是代码）：

```json
{
  "projects": [
    {
      "folder": "shanghai-villa",
      "title": "云间宅",
      "category": "architecture",
      "location": "上海",
      "year": "2025"
    }
  ]
}
```

`folder` 必须和文件夹名完全一致。没写进 JSON 的文件夹也会显示（标题暂时用文件夹名、归到"建筑空间"），但建议都写上。

不想手动改名和压缩的话，直接用导入命令——它会自动重命名、把长边压到 3000px 并以 **JPEG 质量 100** 重编码（高画质网页；≤3000px 的 JPEG 原样复制，PNG/HEIC/TIFF 会转成 JPEG），同时把项目信息写进 JSON：

```bash
npm run import:works -- --from "/你的照片文件夹" --slug shanghai-villa \
  --title "云间宅" --category architecture --location 上海 --year 2025
```

放好后检查一遍：

```bash
npm run check:works
```
