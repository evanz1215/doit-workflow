# doit-workflow

自己用的 AI Agent 開發工作流 **doit**。設計依據與市面調查見：

- [market-workflows-comparison.md](market-workflows-comparison.md)：12 種市面工作流的流程與優缺點
- [workflow-design.md](workflow-design.md)：設計稿（分級、階段、無人看管、hooks、演進順序）

## `doit/`：Claude Code plugin（v0.2）

v0.2 範圍：低／中／高風險、brownfield、一般模式、session 級 hooks 隔離、plan-critic／implementer（互不相干步驟可平行派）／verifier／reviewer（高風險平行）、瀏覽器 UI 驗證、工具下沉（完成門檻、SHA-1 快照、接續狀態機、機械組裝 prompt、條件式指引）。

hooks 防的是流程漂移，不是刻意繞過。剩餘限制：

- 用 Bash 改檔（`sed -i`、重導向）由 guard-dirty 事後抓：指令已經執行。它只在實作開始前檢查專案目錄（PreToolUse 拍快照，PostToolUse 與 PostToolUseFailure 比對），失敗的指令也檢查；指令開始前就有的變更（使用者或別的 session 改的）不擋。沒處理的變更會持續擋，直到檔案回到改動前的狀態，或使用者在對話中明確同意後用 `log.js --dirty-ok "<使用者原話>"` 清除。仍然擋不到或會誤判的情況：在 agent 指令執行的同一段時間被別人改的檔會被算到 agent 頭上（一律不給還原指示）；跑過背景指令後退回整個目錄比對；hook 本身逾時或當掉、或指令被中斷時沒有觸發 Post，那個指令的變更會漏掉；同一個 session 平行跑兩個指令時，兩個 Post 都把未解決清單讀出、改完再整份寫回，後寫的會蓋掉先寫的。基準測試留下未被 gitignore 的產物也會被擋，要使用者決定加進 `.gitignore` 或 `.git/info/exclude`。
- `/clear` 或重開 session 後 session id 會換新。任務在 `/doit:resume` 接手之前，新 session 不受 hooks 限制，只有 session-start 的提示。
- `bash -lc` 合寫旗標、pwsh 帶值的選項（如 `-ExecutionPolicy Bypass -Command`）、`cmd /c git`、PowerShell `& git push`／`Start-Process git`、`eval`、腳本檔內呼叫 git、gh 帶值的選項（`gh --repo x pr merge`、`gh -R x pr merge`、`gh pr -R x merge`）、大寫 `GH pr merge` 擋不到。

```
doit/
  .claude-plugin/plugin.json
  skills/go/SKILL.md              主流程薄路由器（/doit:go，≤ 8.5 KB）
  skills/go/references/           preflight / reporting / tiering / plan-format / implement / review / delivery / ui-verify / retro / merging
  skills/ask|explain|plan|merge|qa|retro|init|resume|status|abort/  其他指令
  agents/                         plan-critic / implementer / verifier / reviewer 四個 subagent
  hooks/hooks.json                五個 hook 的註冊
  hooks/guard-edit.js             計畫未批准並進實作中前不得改專案檔；只管擁有任務的 session
  hooks/guard-commit.js           未完成不得交付 commit / push / merge（含 gh pr merge、bash -c 引號內的 git）；專案外 -C 放行；合併任務例外：類型=merge、等級非低、實作中可 git merge --no-commit --no-ff <來源分支>
  hooks/guard-stop.js             離開前必須填「下一步」（改狀態沒帶下一步會被清空）；只看這個 session 自己的任務
  hooks/guard-dirty.js            實作開始前，Bash 指令執行期間不得改專案目錄的檔（PreToolUse 拍快照，PostToolUse／PostToolUseFailure 比對）
  hooks/session-start.js          列出目前專案目錄所有未結束任務
  tools/log.js                    任務檔寫入與工作流 CLI 入口（--guide / --prompt / --snapshot / --diff-check / --resume-check / --claim / --timing）
  tools/gate.js|guide.js|prompt.js|resume.js|snapshot.js|task-parser.js  確定性工具模組
  test/run-tests.js               整套測試入口（把 test/*.test.js 交給 node --test 平行跑）
  test/*.test.js                  hooks、tools 與文件契約的分檔測試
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
claude plugin install doit@doit-workflows
```

改了 plugin 後，在 session 裡 `/reload-plugins`，或重開 session。單次測試可用 `claude --plugin-dir <clone 路徑>/doit`。

### 使用

| 指令 | 用途 |
|---|---|
| `/doit:go <開發指令>` | 新任務 |
| `/doit:ask <問題>` | 唯讀回答專案相關問題，附來源；不改檔、不建任務 |
| `/doit:explain <檔案或功能>［，想知道的重點］` | 唯讀分析一個檔案或功能怎麼實作，寫成 `.doit/reports/` 下的報告 |
| `/doit:plan <需求>` | 把大需求拆成數個任務，寫成 `.doit/plans/` 下的計畫檔；只規劃不實作 |
| `/doit:merge <來源分支>` | 把來源分支合併進目前分支：預演、分類衝突與靜默風險、報告停下等批准，再解衝突、驗證、審查、合併 commit，交付手動測試清單 |
| `/doit:qa <QA 回報>` | 診斷 QA 實測回報的問題：定位、重現、根因、修法與驗證方法；只診斷不修改 |
| `/doit:retro [N\|任務檔]` | 跨任務檢討（預設最近 10 個），同意後才寫教訓檔；給任務檔則補做單一任務檢討 |
| `/doit:resume` | 接續未完成任務；也用來接手別的 session 留下的任務 |
| `/doit:status` | 看狀態（含各階段耗時、未完成計畫檔的任務進度） |
| `/doit:abort [原因]` | 中止（會先確認）；自己沒有任務時可接手別的 session 留下的任務再中止 |
| `/doit:init [commit=on\|off] [pr=on\|off] [implementer=medium\|high] [implementer_model=…]` | 專案設定：commit（預設 on）、PR（預設 off）、implementer（預設 medium）、implementer_model（預設 inherit） |

任務狀態放在目標專案目錄的 `.doit/`，不進 git（`log.js --new` 會自動加進 `.git/info/exclude`）。`.doit/archive/` 是使用者手動搬舊任務檔進去的資料夾，doit 不會自動寫入。

- **一個目錄一次一個任務**：任務在目前目錄的分支上做；沒有任務的 session（例如問答）不受 hooks 限制。
- **同時跑多個任務**：doit 不內建 worktree 管理。需要平行開發時，請自行用 `git worktree add`（或 Claude Code 原生 `--worktree`）開另一個工作目錄；每個目錄各自維護獨立的 `.doit/`，彼此完全隔離不衝突。
- **`/clear` 或重開 session 後**用 `/doit:resume` 接手原本的任務。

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
