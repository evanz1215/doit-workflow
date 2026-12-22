# 階段 8：完成門檻與交付

## 1. 檢查完成門檻

四項全部成立才能設完成：
1. 每條驗收標準都有最後改檔後記的 `[證據 標準N]`（計畫註明需使用者手動確認的可用 `[未驗證 標準N]`）。驗證會產生的檔（如 `.claude/launch.json`、dev server 輸出）先加進忽略或在記證據前產生。
2. 基準檢查無新失敗。
3. 審查無未處理 blocker／major 且已完成必要重審，派工後沒再改檔（只新增測試的不重審除外）（低風險無此項；中看 reviewer；高看兩者）。
4. `git status --porcelain` 與 `git diff --stat <起始SHA>` 皆無計畫外檔案變更。

門檻通過後先跑：
```bash
node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --set 狀態=完成 --set "下一步=無（已完成）"
```
`gate.js` 會機械檢查門檻，被拒時紀錄不寫入，照訊息補齊（無跳過旗標，不可手改任務檔繞過）。門檻補不齊時 `--set 狀態=待使用者 --set "下一步=使用者決定如何補齊完成門檻：<缺項>"`。

## 2. 交付 Commit

<!-- when: commit=on -->
狀態改成「完成」後，在**另一次獨立呼叫**做交付 commit（勿用 `&&` 串接，否則 hook 會依舊狀態擋下）：
- 工作目錄有未 commit 變更 → 先 `git add <檔案>`，另一次呼叫 `git commit -m "<type>: <摘要>"`。
- 沒有未 commit 變更 → `git commit --allow-empty -m "<type>: <摘要>"`（內文註明「完成門檻通過；變更在前面的 wip 檢查點」）。
- **不要**用 `git reset --soft` 改寫既有 wip commit；squash 由使用者 merge 時決定。

**交付 commit 失敗**（如 pre-commit hook 報錯）不要留在「完成」：
1. `--set 狀態=待審查 --set "下一步=修交付 commit 失敗：<原因>"` 並記 `[錯誤 來源：… 分類：…]`。
2. 修掉原因；有改檔（含 hook 自動改）就重跑全部驗收標準並重記證據。
<!-- /when -->
<!-- when: commit=on tier=medium,high -->
   - 改了檔還要全量重審：記 `[紀錄] 重審：reviewer`（高風險 `verifier、reviewer`）→ 不帶 `--rereview` 重新 `log.js --prompt reviewer`（高風險先 verifier 再 reviewer，依序跑）並派工 → 有新結論才能完成。當時沒有快照可比，所以審全部變更；不算修正輪數。
<!-- /when -->
<!-- when: commit=on -->
3. 重查完成門檻 → `--set 狀態=完成 --set "下一步=無（已完成）"` → 另一次呼叫重做交付 commit；修不了停在「待審查」用卡片回報。
<!-- /when -->

<!-- when: commit=off -->
`commit=off` 不做任何 commit，成果留在工作目錄且未 commit。交付卡片 `👉` 列出變更檔案（`git status --porcelain`）與建議 commit 訊息 `<type>: <摘要>`。
<!-- /when -->

## 3. PR

<!-- when: pr=on -->
有 remote 時跑 `git push -u origin <分支>` 並用 `gh pr create --head <分支>` 開 PR（內文寫做了什麼、驗收證據、範圍外）。無 remote、無 `gh` 或權限被擋不繞道，改回報分支名與原因。
<!-- /when -->

<!-- when: pr=off -->
`pr=off` 不 push、不開 PR，回報分支名稱由使用者自行決定。
<!-- /when -->

## 4. 任務來自計畫檔與階段 9 銜接

- 任務來自 `.doit/plans/<檔名>` 時：交付後用 Edit 將該列改「完成」；若任務清單每一列皆為「完成」或「中止」，頂端狀態改「完成」（有中止者在「## 變更紀錄」加 `- <日期> 計畫結束：T<N> 中止`）。交付卡片 `👉` 列出下一個可做任務與 `/doit:go` 指令。實作發現假設或拆法不成立時只在變更紀錄說明並提醒受影響任務，不自行改寫後續任務。
- **先檢討再輸出交付卡片**：交付做完先走階段 9（高風險必做；中／低風險有 `[錯誤]` 才做，讀 `log.js --guide retro`），結果寫成交付卡片最後一行 `- 💡 **檢討**：…`；交付卡片「### 📦 完成：…」是最後一則訊息。
