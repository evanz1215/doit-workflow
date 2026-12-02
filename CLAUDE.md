# doit-workflow 開發規範

給在這個 repo 開發 doit plugin 的人（與 agent）看。使用方式見 `README.md`，設計理由見 `workflow-design.md`。

## 技術限制

- 零外部依賴，只用 Node 內建模組；`'use strict'`、CommonJS。
- 使用者看得到的訊息、註解、commit 訊息一律繁體中文。
- 註解只寫程式碼表達不出來的原因，一行。

## 每次改 `doit/` 都要做

- 升 `doit/.claude-plugin/plugin.json` 的版號，`doit/test/docs.test.js` 同步鎖同一個版號（只改文件也要升，文件跟著 plugin 發佈）。repo 根目錄的文件不在 plugin 裡，不用升。
- commit 訊息：`<type>: <摘要>（vX.Y.Z）`，type 用 feat／fix／refactor／docs；中途存檔用 `wip: 步驟 N <摘要>`。

## 體積預算（`docs.test.js`、`guide.test.js` 會檢查）

- `skills/go/SKILL.md` ≤ 8.5 KB；`references/*.md` 與 `agents/*.md` 單檔 ≤ 7.5 KB；低風險實際載入總量 ≤ 20.0 KB。
- 超標時把細節搬到只在該階段讀的參考檔，不放寬預算。

## 不能破壞的設計

- 任務檔的頂端欄位與紀錄行只由 `log.js` 寫；hooks 只讀。
- hook 擋下時的訊息只能指向合規的下一步，不能教 agent 自己改狀態繞過硬規則（例如計畫新版待批准時叫它設回「實作中」）。
- 放寬任何關卡（批准、審查、重審、完成門檻）前要能說出為什麼不影響正確性；拿不準就不放寬。
- 解析 markdown 表格要處理跳脫的 `\|`。

## 規則文件（`skills/`、`agents/`）

- 只在特定設定或等級適用的段落用 `<!-- when: key=值 -->…<!-- /when -->` 包起來，讓 `log.js --guide` 裁剪；可用的鍵見 `doit/tools/guide.js` 的 `ALLOWED_COND`。
- 判斷規則附具體的正例與反例，反例最好取自真實任務。
- 改了規則文字，在 `docs.test.js` 補一條檢查鎖住關鍵字句。

## 測試

- 整套：`node doit/test/run-tests.js`；單檔：`node --test doit/test/<檔>.test.js`。
- 用 `doit/test/helpers.js` 的 `mkRepo`、`runLog`、`check` 等 helper，在暫存 git repo 裡實跑 hooks 與 `log.js`。
- 修 bug 先寫會失敗的測試再修。
- 行為 eval（真的呼叫模型、會花錢）：案例在 `doit/skills/go/evals/`，格式照 `claude plugin eval`，`docs.test.js` 檢查格式。本機用 `node scripts/run-evals.js [--case <名稱>] [--runs N] [--model <模型>]` 跑，`--dry-run` 只列指令不花錢；它用 `claude -p --plugin-dir doit --setting-sources project` 隔離你其他的 plugin，Bash 只放行 node、git、npm。`claude plugin eval` 在 Windows 因沒有沙盒會拒跑授權 Bash 的案例，只能在 Linux／macOS 或 CI 用（記得加 `--eval-dir skills/go/evals --no-publish`）。改了 `skills/go` 的規則，跑一次相關案例比較前後。
