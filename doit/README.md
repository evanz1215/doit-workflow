# doit：依風險分級的開發工作流（Claude Code plugin）

把一個開發指令走完：探索 → 釐清 → 計畫落檔 → 使用者批准 → 實作 → 驗證 → 獨立審查 → commit → 檢討。出錯代價決定關卡數量：低風險走輕流程，中風險加計畫批准、每步一個 fresh implementer 實作（可用 `implementer=high` 關掉）、檢查點 commit 與獨立 reviewer，高風險再加送批准前的 plan-critic 計畫審查、實跑的 verifier 與瀏覽器 UI 實測。implementer 用的模型可以用 `implementer_model` 另外指定。

三條硬規則由 hooks 強制，不靠 agent 自覺：計畫未批准並進入實作中前不得改專案檔；完成門檻未過不得做交付 commit、push、merge（合併任務例外：批准後可以 `git merge --no-commit --no-ff <來源分支>`）；離開前必須寫明下一步。hooks 只管擁有任務的 session，沒有任務的 session 不受限。

## 安裝

```
/plugin install doit --marketplace evanz1215/doit-workflow
```

或在終端機：`claude plugin marketplace add evanz1215/doit-workflow` 再 `claude plugin install doit@doit-workflows`。

## 使用

```
/doit:go <開發指令>   新任務
/doit:ask <問題>      唯讀回答，不改檔、不建任務
/doit:explain <目標>［，想知道的重點］  唯讀分析一個檔案或功能怎麼實作，寫成 .doit/reports/ 下的報告
/doit:plan <需求>     把大需求拆成數個任務，寫成計畫檔；只規劃不實作
/doit:merge <來源分支>  把來源分支合併進目前分支：預演、分類衝突、報告停下等批准，再解、驗證、審查、合併 commit
/doit:qa <QA 回報>    診斷 QA 回報的問題：定位、重現、根因、修法與驗證方法；只診斷不修改
/doit:retro [N|任務檔]  跨任務檢討（預設最近 10 個），提出教訓或流程調整，同意後才寫入
/doit:resume         接續未完成任務；也用來接手別的 session 留下的任務
/doit:status         看狀態、各階段耗時與計畫檔進度
/doit:abort [原因]   中止（會先確認）；自己沒有任務時可接手別的 session 留下的任務再中止
/doit:init           設定：commit=on|off（預設 on）、pr=on|off（預設 off）、
                     implementer=medium|high（預設 medium）、implementer_model=inherit|fable|opus|sonnet|haiku（預設 inherit）
```

任務狀態放在目前專案目錄的 `.doit/`，由 `tools/log.js` 寫入，不進 git（自動加進 `.git/info/exclude`）。`.doit/archive/` 是使用者手動搬舊任務檔進去的資料夾，doit 不會自動寫入。

- **一個目錄一次一個任務**：在專案分支上直接開發；沒有任務的 session（如純問答）不受 hooks 限制。
- **需要同時跑多個任務時**：由使用者自行用 `git worktree add`（或 Claude Code 原生 `--worktree`）開另一個工作目錄；每個 checkout 各自維護獨立的 `.doit/`，天生隔離不衝突。
- **`/clear` 或重開 session 後** session id 會換新，用 `/doit:resume` 接手原本的任務；接手之前新 session 不受 hooks 限制，只有開 session 時的提示。
- 0.2.29 起不再讀 `.doit/ACTIVE`（0.2.22 以前的指標格式）。升級前與退回舊版前要注意的事見 repo 根目錄 `README.md`。

## 需求

- Node.js（hooks 與 `tools/` 用 node 執行，零第三方依賴）
- 目標專案必須是 git repo

## 測試

### 單元測試（hooks 與 tools）

```
node doit/test/run-tests.js
```

各段拆在 `doit/test/*.test.js`，`run-tests.js` 交給 `node --test` 平行跑。只跑單檔：

```
node --test doit/test/<檔>.test.js
```

或 `node doit/test/<檔>.test.js` 列出每條 ok／FAIL。

### 沙盒測試（整個流程在 headless Claude Code 跑一次）

1. 安裝 plugin（見上）。
2. 準備一個小的 git repo 當沙盒（例如一個有 `npm test` 的 Node 專案，commit 乾淨），放在專案以外的暫存目錄。
3. 在沙盒目錄執行一個任務，紀錄存成 jsonl：

   ```
   claude -p "/doit:go <開發指令>" --output-format stream-json --verbose --permission-mode acceptEdits --allowedTools "Read" "Grep" "Glob" "Edit" "Write" "Agent" "Bash(git:*)" "Bash(npm test:*)" "Bash(node:*)" > run1.jsonl
   ```

   流程走到「待批准」會停下。從 jsonl 取出 `session_id`，再以同一個 session 回覆批准：

   ```
   claude -p --resume <session_id> "確認，照計畫做" --output-format stream-json --verbose --permission-mode acceptEdits --allowedTools "Read" "Grep" "Glob" "Edit" "Write" "Agent" "Bash(git:*)" "Bash(npm test:*)" "Bash(node:*)" > run2.jsonl
   ```

4. 用 `node doit/test/analyze-log.js run2.jsonl` 列出每個工具呼叫、subagent 呼叫、hook 擋下與最終結果。輸出最後兩行是審查獨立性的統計，都應該是 0：「審查 prompt 指向任務檔」與「subagent 碰到 `.doit`」。

設計文件與市面調查見 repo 根目錄的 `workflow-design.md` 與 `market-workflows-comparison.md`。
