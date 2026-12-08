#!/usr/bin/env bash
# 把 docs/ 下的 HTML 实验手册导出成同名 PDF。需要本机装有 Chrome / Edge / Chromium。
# 用法：bash docs/build-pdf.sh
# 手册内容以 HTML 为准；改了 HTML 之后重新运行本脚本即可更新 PDF。
set -euo pipefail
cd "$(dirname "$0")"

chrome=""
for candidate in \
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" \
  "/Applications/Chromium.app/Contents/MacOS/Chromium" \
  "$(command -v google-chrome 2>/dev/null || true)" \
  "$(command -v chromium 2>/dev/null || true)"; do
  if [ -n "$candidate" ] && [ -x "$candidate" ]; then chrome="$candidate"; break; fi
done
[ -n "$chrome" ] || { echo "没有找到 Chrome / Edge / Chromium，无法导出 PDF" >&2; exit 1; }

# 用独立的临时配置目录启动，不碰你平时正在用的浏览器配置
profile="$(mktemp -d)"
trap 'rm -rf "$profile"' EXIT

for html in 实验手册-课时*.html; do
  pdf="${html%.html}.pdf"
  url="$(python3 -c 'import sys, urllib.parse; print("file://" + urllib.parse.quote(sys.argv[1]))' "$PWD/$html")"
  "$chrome" --headless --disable-gpu --no-pdf-header-footer --virtual-time-budget=3000 \
    --user-data-dir="$profile" --print-to-pdf="$PWD/$pdf" "$url" >/dev/null 2>&1
  echo "已导出 $pdf"
done
