# doit：依風險分級的開發工作流（Claude Code plugin）

把一個開發指令走完：探索 → 釐清 → 計畫落檔 → 使用者批准 → 實作 → 驗證 → 獨立審查 → commit → 檢討。出錯代價決定關卡數量：低風險走輕流程，中風險加計畫批准、每步一個 fresh implementer 實作（可用 `implementer=high` 關掉）、檢查點 commit 與獨立 reviewer，高風險再加送批准前的 plan-critic 計畫審查、實跑的 verifier 與瀏覽器 UI 實測。implementer 用的模型可以用 `implementer_model` 另外指定。

三條硬規則由 hooks 強制，不靠 agent 自覺：計畫未批准不得改專案檔（主目錄與任務 worktree 的檔都擋；實作中只能改任務的 worktree）；完成門檻未過不得做交付 commit、push、merge，commit 必須做在任務的 worktree；離開前必須寫明下一步。hooks 只管擁有任務的 session，沒有任務的 session 不受限。

## 安裝

```
/plugin install doit --marketplace evanz1215/doit-workflow
```

或在終端機：`claude plugin marketplace add evanz1215/doit-workflow` 再 `claude plugin install doit@doit-workflows`。

## 使用

```
/doit:go <開發指令>   新任務
/doit:ask <問題>      唯讀回答，不改檔、不建任務
/doit:explain <目標>  唯讀分析一個檔案或功能怎麼實作，寫成 .doit/reports/ 下的報告
/doit:plan <需求>     把大需求拆成數個任務，寫成計畫檔；只規劃不實作
/doit:qa <QA 回報>    診斷 QA 回報的問題：定位、重現、根因、修法與驗證方法；只診斷不修改
/doit:retro [N|任務檔]  跨任務檢討（預設最近 10 個），提出教訓或流程調整，同意後才寫入
/doit:resume         接續未完成任務；也用來接手別的 session 留下的任務
/doit:status         看狀態、各階段耗時與計畫檔進度
/doit:abort [原因]   中止（會先確認）；自己沒有任務時可接手別的 session 留下的任務再中止
/doit:init           設定：commit=on|off（預設 on）、pr=on|off（預設 off）、
                     implementer=medium|high（預設 medium）、implementer_model=inherit|fable|opus|sonnet|haiku（預設 inherit）、
                     worktree=off|auto|always（預設 off）
```

任務狀態放在目標專案主目錄的 `.doit/`，由 `tools/log.js` 寫入，不進 git。`.doit/archive/` 是使用者手動搬舊任務檔進去的資料夾，doit 不會自動寫入。

一個 session 一個任務，worktree 依設定 `worktree`：

- `off`（預設）：任務在主目錄的分支上做，一個專案一次一個任務；沒有任務的 session 不受限。
- `auto`：主目錄已被未結束的任務佔用時，新任務才在 `.doit/worktrees/<任務檔名>` 建自己的 worktree 與分支；`always`：每個任務都建。有 worktree 的任務改檔、跑測試、commit 都在裡面做，主目錄不動；主目錄有未 commit 的變更也能開任務（worktree 從 HEAD 建立，不含那些變更）。
- 不同 session 可以各自開任務，互不影響。
- 有 worktree 的任務做完，doit 不會自動刪 worktree。交付卡片會附 `git merge <分支>`（在主目錄執行）與 `git worktree remove <路徑>`，由使用者自己執行。
- `/clear` 或重開 session 後 session id 會換新，用 `/doit:resume` 接手原本的任務；接手之前新 session 不受 hooks 限制，只有開 session 時的提示。
- 0.2.22 以前建立、由 `.doit/ACTIVE` 指向的舊任務照舊規則做完（對所有 session 生效、在主目錄的分支上做）。退回舊版前要注意的事見 repo 根目錄 `README.md` 的「回退到舊版」。

## 需求

- Node.js（hooks 與 log.js 用 node 執行）
- 目標專案必須是 git repo

## 測試

### 單元測試（hooks 與 log.js）

```
node doit/test/run-tests.js
```

用假的 hook 事件跑每個 hook 與 log.js，確認擋／放行為、欄位驗證、標籤格式、教訓檔讀寫。不需要 Claude Code。各段拆在 `doit/test/*.test.js`，`run-tests.js` 把它們交給 node --test 平行跑。只跑單檔：

```
node --test doit/test/<檔>.test.js
```

或 `node doit/test/<檔>.test.js` 列出每條 ok／FAIL。

### 沙盒測試（整個流程在 headless Claude Code 跑一次）

1. 安裝 plugin（見上）。
2. 準備一個小的 git repo 當沙盒（例如一個有 `npm test` 的 Node 專案，commit 乾淨），放在專案以外的暫存目錄。
3. 在沙盒目錄執行一個任務，紀錄存成 jsonl（任務的改檔與 commit 會做在沙盒目錄下 `.doit/worktrees/<任務檔名>` 的 worktree，不在沙盒目錄本身的分支上）：

   ```
   claude -p "/doit:go <開發指令>" --output-format stream-json --verbose --permission-mode acceptEdits --allowedTools "Read" "Grep" "Glob" "Edit" "Write" "Agent" "Bash(git:*)" "Bash(npm test:*)" "Bash(node:*)" > run1.jsonl
   ```

   流程走到「待批准」會停下。從 jsonl 取出 `session_id`，再以同一個 session 回覆批准：

   ```
   claude -p --resume <session_id> "確認，照計畫做" --output-format stream-json --verbose --permission-mode acceptEdits --allowedTools "Read" "Grep" "Glob" "Edit" "Write" "Agent" "Bash(git:*)" "Bash(npm test:*)" "Bash(node:*)" > run2.jsonl
   ```

4. 用 `node doit/test/analyze-log.js run2.jsonl` 列出每個工具呼叫、subagent 呼叫、hook 擋下與最終結果，逐階段對照 `skills/go/SKILL.md` 稽核有沒有照流程走（四拍順序、審查 prompt 內容、交付 commit 前有沒有先改狀態）。輸出最後兩行是審查獨立性的統計，都應該是 0：「審查 prompt 指向任務檔」（主流程沒把計畫貼進 prompt，而是叫審查者自己讀任務檔）與「subagent 碰到 .doit」（subagent 自己去讀了任務檔）。
5. 壞天氣路徑：加 `--max-turns N` 在實作中途切斷再 `--resume` 測接續；在 wip commit 裡塞一個錯誤再把狀態設回「待審查」測 reviewer 打回；不寫「下一步」就結束測 Stop hook；把 `--allowedTools` 裡的 `"Read"` 拿掉（plugin 目錄就讀不到），確認 agent 改用 `log.js --ref` 讀參考檔而不是憑印象繼續。

注意：headless 模式下，agent 常把中途的階段回報寫進思考區塊，只有一回合結束時（✋ 批准請求、📦 交付、💡 檢討）才輸出成文字；三輪沙盒測試都是這樣，加規則也沒改善。互動模式（終端機、VS Code）下每個階段都會正常回報。所以 headless 稽核以任務檔的紀錄行為準，`analyze-log.js` 的「階段回報」統計在 headless 會偏少。沙盒測試跑完的教訓可能寫進真正的全域教訓檔 `~/.doit/LESSONS.md`，跑完記得檢查。

另外，headless 模式下 Claude Code 的 Bash 靜態檢查會擋掉複合指令（`&&`、變數、`$?`），這是正常成本，不是 doit 的問題；看到大量 `requires approval` 時先檢查 `--allowedTools` 是否涵蓋專案的 build 與測試指令。

設計文件與市面調查見 repo 根目錄的 `workflow-design.md` 與 `market-workflows-comparison.md`。
