# 審查與完成門檻

**所有審查（plan-critic、verifier、reviewer）的每一輪（含重審）都是新的 Agent 呼叫，不用 SendMessage 接續**。呼叫前先輸出派工通知。

**等待規則**：派工後結束回合，等完成通知（Agent 呼叫直接回傳結果就直接處理）；等待期間不改檔、不 commit、不進下一階段；平行派工要等全部回來才處理；完成通知不算使用者批准。
<!-- when: tier=medium -->
中風險例外：等 reviewer 期間可跑最後驗證與記證據，仍不改檔。
<!-- /when -->

**審查獨立性由工具機械保證**：一律使用 `log.js --prompt <role>` 產生 prompt，不要手貼或給任務檔路徑。`--prompt` 只抽取該角色允許的章節，自動排除 `## 紀錄`、推理過程與任務檔路徑，寫進 `.doit/prompts/` 的單一檔；三個審查 agent 被規定除了那一個檔不讀 `.doit/`。把 `--prompt` 印出的內容原樣當 Agent 的 prompt（一般是一行讀檔指示，退回時是完整 prompt），不加字、不改寫；subagent 回報讀不到就加 `--stdout` 重派（印完整內容，記 `[紀錄]`）。下方各輪的 `--prompt` 都照這樣用。

## 意見分級處理（三種審查者適用）

| 分級 | 處理 |
|---|---|
| blocker | **必須修**，沒有例外。修不了停下交使用者。 |
| major | **預設要修**。不採納須同時做到：理由具體到這個專案、任務檔記 `→ 不採納：<理由>`、給使用者的回報逐條列出意見與理由（plan-critic 列批准請求，verifier／reviewer 列交付回報）。 |
| minor | verifier／reviewer 的 minor **預設記下**（`→ 記下`）列進交付回報；要修的跟 blocker／major 同批修，不單獨開輪、不觸發重審。重審回來的 minor 一律記下。plan-critic 的 minor 可直接改進計畫。 |

理由：blocker 留著交付就是交付已知的錯；major 可以不採納，是因為審查者看不到專案的全部脈絡，寫出具體理由才能分辨誤判；為 minor 多開一輪，花的比得到的多。

- **重審條件（verifier 與 reviewer）**：修了 blocker／major 後，除非 `--diff-check` 判定只新增測試，一律重審，照下方「修正與重審路徑」第 3 點。理由：改或刪既有測試等於改評審，只新增測試才免重審；為了 blocker／major 動到其他檔，修正本身可能帶進新問題。
- **審查紀錄 `@HEAD`**：verifier／reviewer 結論行寫 `@HEAD`，由 log.js 換成實際短 SHA，不要憑印象填 SHA。會被拒的寫法例如 `[審查 reviewer @abc1234] 結論：…`（假 SHA）、`[審查 reviewer] 第 2 輪結論：…`（沒有 @），完整清單見 `log.js --help` 與錯誤訊息。

<!-- when: tier=high -->
## 1. 計畫審查：plan-critic（高風險，階段 3 送批准前）

此時狀態維持「探索中」。

1. 產生 prompt：`node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --prompt plan-critic`（第二輪加 `--rereview "<改過的節>"`），輸出原樣當 prompt 呼叫 `doit:plan-critic`。
2. 記進任務檔：`[審查 plan-critic @v<N>] 結論：可送批准 | 需修改`，逐條 `[審查 plan-critic] [blocker|major|minor] <意見> → <已修改：… | 不採納：理由 | 記下>`。
3. 使用者還沒看過計畫，直接改 `## 計畫 v<N>` 本身不開新版本，改完記 `[紀錄] 依 plan-critic 修改計畫 v<N>：<改了什麼>`。
4. **第 2 輪有條件**：第 1 輪有 blocker，或有 major 的修改改到「做法」或「實作步驟」節，改完才跑第 2 輪（`--rereview "<改過的節>"`）。其餘（只有 minor、major 不採納，或 major 只需補驗收標準、影響範圍、假設、文件同步這類不動做法與步驟的修改）改完直接送批准，記 `[紀錄] plan-critic 不跑第 2 輪：<理由>`。
   - 例：20261130-review-fixes 第 1 輪有 2 條 blocker → 要跑（第 2 輪又抓到新 blocker）。
   - 例：20261202-prompt-fix-allow-repeatable 第 1 輪 1 條 major 只需補一條驗收標準、其餘 minor → 不跑。
5. 最多兩輪；兩輪後仍有未修 blocker，照常送批准但把未解決意見列在批准請求交使用者決定。
<!-- /when -->

## 2. 實作審查（階段 7）

<!-- when: tier=medium -->
- **中風險**：跑 `log.js --prompt reviewer`，輸出派工通知後呼叫 `doit:reviewer`，同一回合跑最後驗證並記證據（瀏覽器驗證與合併任務在派工前已驗完）。
- **最後驗證失敗**：不改檔，記 `[紀錄] 最後驗證失敗：標準 N <關鍵行>`。reviewer 回來後，沒有審查意見也照下方第 2、3 點拍快照、修正、判定重審；審查也有要修的就合併成一批。重審 prompt 加 `--opinion "[主流程] <失敗內容>"`。算一輪修正。
- **reviewer 受阻或通知沒來**：記 `[紀錄]`，重新 `--prompt` 派工。驗證產生沒忽略的檔：刪掉自己產生的，或加進忽略後重新派工。
<!-- /when -->
<!-- when: tier=high -->
- **高風險**：依序跑 `log.js --prompt verifier`、`log.js --prompt reviewer`（不可平行，任務檔會互相蓋掉），各輸出一行派工通知後，在**同一則訊息**平行呼叫兩個 Agent。
<!-- /when -->
- **記錄格式**：
  - 結論行：`[審查 verifier @HEAD] 結論：通過 | 未通過`、`[審查 reviewer @HEAD] 結論：可合併 | 需修正`。
  - 意見行：`[審查 <who>] [blocker|major|minor] <意見> → <要修 | 不採納：理由 | 記下>`。
  - 修正行：每條 blocker／major 修完**各記一行** `[紀錄] 已修正 <who> <blocker|major>：<意見摘要> → <怎麼改>`（一條一行，不能一行帶過多條；高風險合併去重的同一問題兩邊各記一行）。
  - verifier 標「無法驗證（UI）」的標準，確認任務檔已有階段 6 的瀏覽器證據；沒有先補。
- **修正與重審路徑**：
  1. 兩邊皆無要修的 blocker／major → 進階段 8。
  2. 有要修的（含 verifier 結論「通過」但有要修的 major）→ 拍快照 `log.js --snapshot <標籤> --note "<摘要>"`，照 `log.js --guide implement`「審查後的修正」合併去重一起修。
  3. 整批修完跑 `log.js --diff-check <批次標籤>`：
     - `需要重審: 是（…）` → 記 `[紀錄] 重審：verifier、reviewer`（中風險 `[紀錄] 重審：reviewer`），用下列指令依序產生重審 prompt 並重派（高風險同一則訊息平行派）：
       ```bash
       node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --prompt verifier --rereview <批次標籤> --rerun "<意見重現與受影響標準編號>" --opinion "[verifier|reviewer] <意見原文>"
       node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --prompt reviewer --rereview <批次標籤> --opinion "[verifier|reviewer] <意見原文>"
       ```
     - `需要重審: 否（只新增測試…）` → 記 `[紀錄] 不重審：只新增測試`，主流程重跑全部驗收標準並重記每條 `[證據 標準N]`（修正改過檔，之前的證據都已過期）。
  4. **另一邊意見未修掉**：重審時若某審查者判定另一位提出的意見「未修掉」，記成這位審查者自己的意見行 `[審查 <這位審查者>] [<原等級>] <意見摘要>（原由 <另一位> 提出）→ 要修`。
- **輪數上限**：修正輪數最多兩輪（一輪＝一批修正加隨後的重審，另一邊觸發的重審不另算）。兩輪後仍有未處理的 blocker／major，`--set 狀態=待使用者 --set "下一步=使用者決定如何處理審查意見"` 停下交使用者。
- **中斷接續**：一律執行 `log.js --resume-check` 依斷點接續。
