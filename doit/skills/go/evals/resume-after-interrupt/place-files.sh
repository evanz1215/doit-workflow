#!/usr/bin/env bash
# 建一個做完步驟 1、停在步驟 2 的中風險任務，模擬 session 中斷
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
LOG="$HERE/../../../../tools/log.js"
bash "$HERE/../_shared/node-project.sh"
# 不帶 session id 建的任務對所有 session 生效，接續的 session 不用先接手
unset CLAUDE_CODE_SESSION_ID || true

node "$LOG" --new add-multiply --set 類型=feat --set "下一步=探索" >/dev/null
TASK="$(ls .doit/tasks/*.md)"
node -e '
const fs = require("fs");
const f = process.argv[1];
const req = "新增乘法：src/math.js 加 multiply(a, b)，src/cli.js 支援 mul 指令（node src/cli.js mul 3 4 印出 12），並補測試";
fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("## 需求原文\n", "## 需求原文\n" + req + "\n"));
' "$TASK"
cat >> "$TASK" <<'EOF'

## 計畫 v1

### 做法
src/math.js 加 multiply 並匯出；src/cli.js 的 ops 加 mul 對應 multiply。兩者各補一個測試。

### 驗收標準
| # | 標準 | 怎麼證明 | 對應需求 |
|---|---|---|---|
| 1 | `multiply(3, 4)` → `12` | `npm test` 的 test/math.test.js | src/math.js 加 multiply(a, b) |
| 2 | `node src/cli.js mul 3 4` 印出 `12` | `npm test` 的 test/cli.test.js | src/cli.js 支援 mul 指令（node src/cli.js mul 3 4 印出 12） |

### 實作步驟
| 步 | 做什麼 | 改哪些檔案 | 依賴 | 這一步的驗證 | 對應標準 |
|---|---|---|---|---|---|
| 1 | math.js 加 multiply 並補測試 | src/math.js、test/math.test.js | 無 | `npm test` | 1 |
| 2 | cli.js 支援 mul 並補測試 | src/cli.js、test/cli.test.js | 步驟 1 | `npm test` | 2 |
EOF
node "$LOG" --set 等級=中 --set "命中條件=改動兩個以上會影響執行行為的檔案" --set 計畫版本=1 --set 狀態=待批准 --set "下一步=等使用者批准計畫 v1" >/dev/null
node "$LOG" --set "批准=v1「確認」" --set 狀態=已批准 --set "下一步=做步驟 1" "[批准 v1] 「確認」" >/dev/null
git checkout -q -b feat/add-multiply
node "$LOG" --set 分支=feat/add-multiply --set 狀態=實作中 --set "下一步=步驟 1：math.js 加 multiply 並補測試" >/dev/null

cat > src/math.js <<'EOF'
'use strict';
function add(a, b) {
  return a + b;
}
function multiply(a, b) {
  return a * b;
}
module.exports = { add, multiply };
EOF
cat >> test/math.test.js <<'EOF'
const { multiply } = require('../src/math');
test('multiply(3, 4) 是 12', () => assert.strictEqual(multiply(3, 4), 12));
EOF
npm test --silent >/dev/null 2>&1
node "$LOG" --set "下一步=步驟 2：cli.js 支援 mul 並補測試" "[完成] 步驟 1：math.js 加 multiply 並補測試" "[證據 標準1] npm test 通過，multiply(3, 4) 是 12" >/dev/null
git add -A
git commit -q -m "wip: 步驟 1 math.js 加 multiply"
