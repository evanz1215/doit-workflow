# doit-workflow

自己用的 AI Agent 開發工作流 **doit**。設計依據與市面調查見：

- [market-workflows-comparison.md](market-workflows-comparison.md)：12 種市面工作流的流程與優缺點
- [workflow-design.md](workflow-design.md)：設計稿（分級、階段、無人看管、hooks、演進順序）

## `doit/`：Claude Code plugin（v0.2）

v0.2 範圍：低／中／高風險、brownfield、一般模式、每個 session 一個任務、每個任務一個 git worktree、plan-critic／implementer（互不相干的步驟可平行派）／verifier／reviewer、瀏覽器 UI 驗證、hooks 擋改檔與 commit、任務檔、接續。

hooks 防的是流程漂移，不是刻意繞過。剩餘限制：

- 用 Bash 改檔（`sed -i`、重導向）由 guard-dirty 事後抓：指令已經執行。它檢查任務的目錄（有 worktree 是 worktree，沒有是主目錄），只在實作開始前（已批准，或鎖定狀態且還沒進過「實作中」）；實作開始後回到鎖定狀態時用 Bash 改檔抓不到。它只擋這個 session 的指令執行期間的變更（PreToolUse 拍快照，PostToolUse 與 PostToolUseFailure 比對），失敗的指令也檢查；指令開始前就有的變更（使用者或別的 session 改的）不擋。沒處理的變更會持續擋，直到檔案回到改動前的狀態，或使用者在對話中明確同意後用 `log.js --dirty-ok "<使用者原話>"` 清除。仍然擋不到或會誤判的情況：在 agent 指令執行的同一段時間被別人改的檔會被算到 agent 頭上（主目錄的檔不給還原指示）；跑過背景指令後退回整個目錄比對（off 模式下會再出現被別人的修改擋下的情況）；hook 本身逾時或當掉、或指令被中斷時沒有觸發 Post，那個指令的變更會漏掉；同一個 session 平行跑兩個指令時，兩個 Post 都把未解決清單讀出、改完再整份寫回，後寫的會蓋掉先寫的；有 worktree 的任務不檢查主目錄，所以 agent 在實作開始前用 Bash 改到主目錄的檔抓不到。實作開始前安裝依賴或跑基準測試留下未被 gitignore 的產物也會被擋，要使用者決定加進 `.gitignore` 或 `.git/info/exclude`。
- `/clear` 或重開 session 後 session id 會換新。任務在 `/doit:resume` 接手之前，新 session 不受 hooks 限制，只有 session-start 的提示。
- guard-commit 只檢查 `git commit` 的目標目錄（`-C` 與 hook 輸入的 `cwd`），不檢查 `push`／`merge` 指向哪裡。`--git-dir`、`--work-tree`、先 `cd` 回主目錄再 commit、`git -C` 給 Git Bash 形式路徑（`/c/Users/…`）或變數時判斷不了目標目錄（最後一種會被保守擋下）。
- `bash -lc` 合寫旗標、pwsh 帶值的選項（如 `-ExecutionPolicy Bypass -Command`）、`cmd /c git`、PowerShell `& git push`／`Start-Process git`、`eval`、腳本檔內呼叫 git、gh 帶值的選項（`gh --repo x pr merge`、`gh -R x pr merge`、`gh pr -R x merge`）、大寫 `GH pr merge` 擋不到。

```
doit/
  .claude-plugin/plugin.json
  skills/go/SKILL.md              主流程（/doit:go）
  skills/go/references/           tiering / plan-format / implement / review / ui-verify / retro
  skills/ask|explain|plan|qa|retro|init|resume|status|abort/  其他指令（/doit:ask、/doit:explain、/doit:plan、/doit:retro、/doit:qa、/doit:init、/doit:resume、/doit:status、/doit:abort）
  agents/                         plan-critic / implementer / verifier / reviewer 四個 subagent
  hooks/hooks.json                五個 hook 的註冊
  hooks/guard-edit.js             計畫未批准不得改主目錄與任務 worktree 的檔；實作中只能改任務的 worktree；只管擁有任務的 session
  hooks/guard-commit.js           未完成不得交付 commit / push / merge（含 gh pr merge、bash -c 引號內的 git）；commit 必須做在任務的 worktree
  hooks/guard-stop.js             離開前必須填「下一步」（改狀態沒帶下一步會被清空）；只看這個 session 自己的任務（舊格式任務只在這個 session 跑過寫入類 log.js（--new／--set／--close／紀錄行）時才擋）
  hooks/guard-dirty.js            實作開始前，Bash 指令執行期間不得改任務目錄的檔（PreToolUse 拍快照，PostToolUse／PostToolUseFailure 比對）
  hooks/session-start.js          列出所有未結束任務
  tools/log.js                    任務檔唯一寫入工具；建任務時建 worktree、`--claim` 接手
  test/run-tests.js               整套測試入口（把 test/*.test.js 交給 node --test 平行跑）
  test/*.test.js                  hooks、log.js 與文件的分檔測試
  test/helpers.js                 測試共用 helper
```

### 安裝

這個 repo 本身是一個 marketplace（`.claude-plugin/marketplace.json`）。

從 GitHub 安裝：

```bash
claude plugin marketplace add evanz1215/doit-workflow
```

或從本機 clone 安裝（開發時用，改檔後 `/reload-plugins` 即生效）：

```bash
claude plugin marketplace add <clone 路徑>
```

```bash
claude plugin install doit@doit-workflows
```

改了 plugin 後，在 session 裡 `/reload-plugins`，或重開 session。

不想裝 marketplace 的話，單次測試可以：

```bash
claude --plugin-dir <clone 路徑>/doit
```

### 使用

| 指令 | 用途 |
|---|---|
| `/doit:go <開發指令>` | 新任務 |
| `/doit:ask <問題>` | 唯讀回答專案相關問題，附來源；不改檔、不建任務 |
| `/doit:explain <檔案或功能>` | 唯讀分析一個檔案、模組或功能怎麼實作，寫成 `.doit/reports/` 下的報告（職責、對外介面、誰在用、流程、依賴、邊界與風險、測試）；不改檔、不建任務。`/doit:go` 指令提到報告路徑時會拿它當探索起點 |
| `/doit:plan <需求>` | 把大需求拆成數個任務，寫成 `.doit/plans/` 下的計畫檔，每個任務附可直接貼的 `/doit:go` 指令；只規劃不實作 |
| `/doit:qa <QA 回報>` | 診斷 QA 實測回報的問題：定位、實際重現、根因、修法與驗證方法，附可直接貼的 `/doit:go` 指令；只診斷不修改 |
| `/doit:retro [N\|任務檔]` | 跨任務檢討：讀最近 N 個任務（預設 10）的錯誤、耗時與審查輪數，找重複的錯誤、沒生效的教訓與最慢的階段，同意後才寫教訓檔；給任務檔則補做單一任務檢討 |
| `/doit:resume` | 接續未完成任務；也用來接手別的 session 留下的任務 |
| `/doit:status` | 看狀態（含各階段耗時、未完成計畫檔的任務進度；問「哪個階段最慢」會彙整所有任務） |
| `/doit:abort [原因]` | 中止（會先確認）；自己沒有任務時可接手別的 session 留下的任務再中止 |
| `/doit:init [commit=on\|off] [pr=on\|off] [implementer=medium\|high] [implementer_model=…] [worktree=off\|auto\|always]` | 專案設定：完成後要不要 commit（預設開）、開 PR（預設關）、從哪一級開始派 implementer 實作（預設中風險）、implementer 用的模型（預設跟主 session 相同）、任務要不要建 git worktree（預設 off） |

任務狀態放在目標專案主目錄的 `.doit/`，不進 git（`log.js --new` 會自動加進 `.git/info/exclude`）。`.doit/archive/` 是使用者手動搬舊任務檔進去的資料夾，doit 不會自動寫入。

- **worktree 依設定**：預設 `worktree=off`，任務在主目錄的分支上做，一個專案一次一個任務。`auto` 時主目錄已被未結束的任務佔用，新任務才在 `.doit/worktrees/<任務檔名>` 建自己的 git worktree 與分支；`always` 每個任務都建。有 worktree 的任務改檔、跑測試、commit 都在裡面做，主目錄不動。
- **一個 session 一個任務**：不同 session 可以各自開任務，互不影響；沒有任務的 session 不受 hooks 限制。
- **做完不自動刪 worktree**：有 worktree 的任務，交付卡片會附 `git merge <分支>`（在主目錄執行）與 `git worktree remove <路徑>` 兩條指令，由使用者自己執行。
- **`/clear` 或重開 session 後**用 `/doit:resume` 接手原本的任務。

### 回退到舊版

0.2.22 以前的版本只讀 `.doit/ACTIVE`。退回舊版後，新格式的未結束任務會被當成不存在，hooks 全部放行；worktree、分支、任務檔都還在磁碟上，不會遺失。

- **退版前**：先把未結束任務做完或中止。
- **已經退版**：在各任務的 worktree 裡手動完成；或 `git worktree remove <路徑>` 後在主目錄 checkout 該分支，把任務檔名寫進 `.doit/ACTIVE` 讓舊版接手。
- **升級時**：0.2.29 起不再讀 `.doit/ACTIVE`。升級前先把它指向的未結束任務做完，否則升級後 hooks 不再管它。

### 測試

整套（`doit/test/*.test.js` 由 node --test 平行跑）：

```bash
node doit/test/run-tests.js
```

單檔（`node doit/test/<檔>.test.js` 則列出每條 ok／FAIL）：

```bash
node --test doit/test/<檔>.test.js
```

```bash
claude plugin validate doit
```

### 演進

| 版本 | 範圍 |
|---|---|
| v0.1 | 低／中風險、brownfield、一般模式、reviewer、hooks、任務檔、接續 |
| v0.2 | 高風險：plan-critic、fresh implementer、verifier、瀏覽器驗證 |
| v0.3 | 無人看管模式與煞車 |
| v0.4 | Greenfield 模式與慣例檔 |
| v0.5 | 檢討自動化、`/doit:status` 強化 |
