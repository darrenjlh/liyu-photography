#!/bin/bash
# 批量导入 室内空间 16 个独立项目
# 格式：slug|title|location|category|client|源文件夹相对路径（location 为空则不传）
set -e
cd "$(dirname "$0")"
ROOT="/Users/leojiang/Desktop/室内空间"

run() {
  local slug="$1" title="$2" loc="$3" cat="$4" client="$5" src="$6"
  echo "───────── 导入：$title ← $src"
  local args=(--from "$ROOT/$src" --slug "$slug" --title "$title" --category "$cat")
  [ -n "$loc" ] && args+=(--location "$loc")
  [ -n "$client" ] && args+=(--client "$client")
  npm run import:works -- "${args[@]}"
}

# 办公空间 → architecture
run "xintai-center" "信泰创新中心"          "南京"           "architecture" ""        "办公空间/信泰创新中心 南京"
run "jumeng-office" "聚梦天地-办公"         "上海 徐汇"      "architecture" ""        "办公空间/聚梦天地-办公 上海 徐汇"
run "bakerhughes"   "贝克休斯Baker Hughes" "上海"           "architecture" ""        "办公空间/贝克休斯Baker Hughes 上海"
run "garena"        "Garena"               "上海 漕河泾"    "architecture" ""        "办公空间/Garena 上海 漕河泾"
run "uhome"         "UHOME尔家"            "上海"           "architecture" ""        "办公空间/UHOME尔家 上海"

# 餐饮 → food
run "sihe"        "四和"               "上海"           "food" "" "餐饮/四和 上海"
run "shitang"     "拾堂·闽潮大排档"     "上海"           "food" "" "餐饮/拾堂·闽潮大排档 上海"
run "qiyueshi"    "七月柿"             "上海 恒隆广场"  "food" "" "餐饮/七月柿 上海 恒隆广场"
run "gaga"        "gaga恒基旭辉店"      "上海"           "food" "" "餐饮/gaga恒基旭辉店 上海"
run "lusfen"      "Lusfěn陆丝芬"       "上海"           "food" "" "餐饮/Lusfěn陆丝芬 上海"
run "murmur-table" "Murmur Table"      "上海"           "food" "" "餐饮/Murmur Table 上海"
run "who-chairs"  "Who Chairs"         "上海"           "food" "" "餐饮/Who Chairs 上海"
run "bluefrog-x"  "蓝蛙X臻选"          "杭州 嘉里中心"  "food" "" "餐饮/蓝蛙X臻选 杭州 嘉里中心"

# 其他商业空间 → architecture
run "ai-cinema"  "AI CINEMA"  "上海 新天地东台里"  "architecture" "" "其他商业空间/AI CINEMA 上海 新天地东台里"
run "jing-studio" "景Studio"  "杭州 城西银泰"      "architecture" "" "其他商业空间/景Studio 杭州 城西银泰"

# 旅游项目 → tourism（地点信息没有，不放；for大众点评 记为客户）
run "legoland" "上海乐高乐园" "" "tourism" "大众点评" "旅游项目/上海乐高乐园 for大众点评"

echo "════════ 全部导入完成 ════════"
