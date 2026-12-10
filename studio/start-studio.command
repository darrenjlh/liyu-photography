#!/bin/bash
# 双击这个文件 → 启动本地的 Sanity 内容后台（不用先部署，直接在浏览器里上传作品）
# 上传/发布后，网站与 PDF 生成器会在 1–2 分钟内自动出现新内容。

cd "$(dirname "$0")" || exit 1

# 双击启动时 PATH 可能很短，补上常见位置（Homebrew / 系统 / nvm）
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$HOME/.nvm/versions/node/*/bin:$PATH"

if ! command -v npm >/dev/null 2>&1; then
  echo "没找到 npm。请先装 Node.js（https://nodejs.org 选 LTS），装完再双击本文件。"
  read -r -p "按回车关闭…"
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "第一次运行，正在安装后台依赖（约 1–2 分钟）…"
  npm install --registry=https://registry.npmmirror.com || {
    echo "依赖安装失败，请检查网络后重试。"
    read -r -p "按回车关闭…"
    exit 1
  }
fi

echo "启动中…浏览器会打开 http://localhost:3333"
echo "第一次会让你用邮箱登录 Sanity（同一个项目），登录后即可上传作品。"
echo "关掉这个终端窗口即停止后台；内容已发布到云端，不受影响。"
npm run dev
