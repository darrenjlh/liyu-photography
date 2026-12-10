#!/bin/bash
# 双击这个文件 → 自动启动本地服务并打开作品集生成器
# 只在你自己电脑上用；正式上线后直接用 你的网址/pdf.html

cd "$(dirname "$0")" || exit 1

# ---------------------------------------------------------------------------
# 1) 找 npm。
#    双击启动时 PATH 很短，且 PATH 里的通配符不会展开；必须逐个目录判断。
#    多个 Node 版本时取**最高版本**（Vite 7 要 Node 20.19+，20.18 会构建失败）。
# ---------------------------------------------------------------------------
NPM_DIR=""
BEST=0
for d in \
  "$HOME"/.nvm/versions/node/*/bin \
  "$HOME"/.fnm/node-versions/*/installation/bin \
  /opt/homebrew/bin \
  /usr/local/bin \
  "$HOME"/.workbuddy/binaries/node/versions/*/bin
do
  [ -x "$d/npm" ] && [ -x "$d/node" ] || continue
  v=$("$d/node" -v 2>/dev/null | tr -d 'v')
  M=${v%%.*}; R=${v#*.}; m=${R%%.*}
  case "$M" in ''|*[!0-9]*) continue;; esac
  case "$m" in ''|*[!0-9]*) m=0;; esac
  score=$(( M * 1000 + m ))
  if [ "$score" -gt "$BEST" ]; then BEST=$score; NPM_DIR="$d"; fi
done
if [ -n "$NPM_DIR" ]; then export PATH="$NPM_DIR:$PATH"; fi

if ! command -v npm >/dev/null 2>&1; then
  echo "没找到 npm。请先装 Node.js（https://nodejs.org 选 LTS），装完再双击本文件。"
  read -r -p "按回车关闭…"
  exit 1
fi
if [ "$BEST" -gt 0 ] && [ "$BEST" -lt 20190 ]; then
  echo "找到的 Node 版本过低：$(node -v)（Vite 7 需要 20.19+）。请升级 Node 后重试。"
  read -r -p "按回车关闭…"
  exit 1
fi

# ---------------------------------------------------------------------------
# 2) 8899 已经有服务就直接打开。
#    Vite 配了 strictPort：再起一个实例不会自动换端口，只会报错。
# ---------------------------------------------------------------------------
RUNNING=0
if curl -fsS --max-time 2 -o /dev/null http://127.0.0.1:8899/pdf.html 2>/dev/null; then
  RUNNING=1
fi

# 自检模式：只报告探测结果，不启服务（用于干净 shell 下验证）
if [ "$1" = "--check" ]; then
  echo "npm: $(command -v npm)"
  echo "node: $(command -v node) ($(node -v))"
  if [ "$RUNNING" = 1 ]; then echo "8899: 已有服务（双击时会直接打开）"
  else echo "8899: 未被占用（双击时会启动新服务）"; fi
  exit 0
fi

if [ "$RUNNING" = 1 ]; then
  echo "8899 上已有服务，直接打开 http://127.0.0.1:8899/pdf.html"
  open "http://127.0.0.1:8899/pdf.html" 2>/dev/null || true
  exit 0
fi

if [ ! -d node_modules ]; then
  echo "第一次运行，正在安装依赖（约 1 分钟）…"
  npm install --registry=https://registry.npmmirror.com || {
    echo "依赖安装失败，请检查网络后重试。"
    read -r -p "按回车关闭…"
    exit 1
  }
fi

echo "启动中…浏览器会自动打开 http://127.0.0.1:8899/pdf.html"
echo "关掉这个终端窗口即停止服务。请始终用 127.0.0.1（不要用 localhost），否则文案会看起来丢失。"
npm run pdf
