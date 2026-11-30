---
name: abort
description: 中止 doit 工作流目前的任務，狀態改為「中止」，不動分支與程式碼。使用者輸入 /doit:abort 時使用。
argument-hint: [中止原因]
disable-model-invocation: true
---

<!-- 只能由使用者觸發：中止任務會解除 hooks 的限制 -->

# doit：中止目前任務

回報一律繁體中文。原因：$ARGUMENTS

1. 執行 `node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --show`。
   - 顯示自己未結束的任務：往下做第 2 步。
   - 回「無進行中任務」，或狀態已是「完成」「中止」，而輸出列了「其他 session 未結束、可用 --claim <任務檔名> 接手的任務」：把這些任務列出來（檔名、狀態、worktree），問使用者要中止哪一個。使用者選了之後照第 2 步確認；明確同意後先執行 `node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --claim <任務檔名>` 接手，再做第 3 步。`--claim` 被拒就把錯誤訊息回報使用者，結束，不中止別的任務。
   - 都沒有：告訴使用者沒有可中止的任務。結束。
2. 向使用者確認一次：列出任務檔名、狀態、分支、worktree 路徑，說明中止後 hooks 不再限制改檔與 commit，分支、commit、worktree 與裡面的修改都會原樣保留。問「確定要中止嗎？」。
   - 使用者執行指令時已附原因，不代表已確認，仍要問。
   - 使用者不同意：什麼都不做（別的 session 的任務也不 `--claim`），結束。
3. 使用者明確同意後執行（中止別的 session 的任務時，先做完第 1 步的 `--claim`）：

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --close 中止 "[停止] 使用者中止：<原因；沒給就寫「未說明」>"
   ```

   原因含 `$` 時用單引號包整個紀錄行。
4. 同步計畫檔：讀任務檔（第 1 步 `--show` 輸出最後一行「檔案」指向的檔；接手來的任務是主目錄的 `.doit/tasks/<任務檔名>`）「## 需求原文」下的「來源：<計畫檔路徑> T<N>」那一行。
   - 沒有這一行：任務不是來自計畫檔，不動任何計畫檔。
   - 有這一行，而且計畫檔「## 任務清單」表格裡 T<N> 那列的狀態是「進行中」：用 Edit 把它改成「中止」，並在計畫檔「## 變更紀錄」加一行「- <日期> T<N> 中止：<原因；沒給就寫「未說明」>」。`.doit/` 下的檔案 Edit 不會被 hook 擋。
     - 改完後，若任務清單每一列都是「完成」或「中止」：把計畫檔頂端狀態改成「完成」，並在「## 變更紀錄」加一行「- <日期> 計畫結束：T<N>、T<M> 中止」（列出所有中止的任務），因為之後不會再有 `/doit:go` 的階段 8 來收尾。
   - 該列不是「進行中」（例如使用者手動改過）：不改，回報時說明它現在的狀態。
5. 回報已中止，並列出保留下來的東西：分支名稱、worktree 絕對路徑（主目錄加任務檔的「worktree」欄）、wip commit 數（`git -C <worktree> log --oneline <起始SHA>..HEAD`）、worktree 裡未 commit 的檔案（`git -C <worktree> status --porcelain`）。另列「計畫檔：<改了哪個檔的哪個任務，以及頂端有沒有改成「完成」；沒改時寫該列現在的狀態；沒有來源行寫「任務不是來自計畫檔」>」。不要替使用者刪分支、刪 worktree、還原檔案或 reset。
   - 回報寫明：worktree 與分支原樣保留，doit 不刪。要留下已 commit 的部分，在主目錄執行 `git merge <分支>`。要清掉 worktree 用 `git worktree remove <路徑>`，有未 commit 的變更或未追蹤檔時要加 `--force`，而 `--force` 會丟掉 worktree 裡未 commit 的變更。
   - 中止的是從別的 session 接手的任務時，回報也寫明「已從別的 session 接手後中止，原 session 不再受限」。
   - 沒有 worktree 的任務（`worktree` 欄空白，含舊格式任務）：指令在主目錄跑、不帶 `-C`，不列 worktree。
