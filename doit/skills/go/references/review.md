# 審查與完成門檻

**所有審查（plan-critic、verifier、reviewer）的每一輪（含重審）都是新的前景 Agent 呼叫，不用 SendMessage 接續**（避免變背景或受上一輪脈絡污染）。呼叫前先輸出派工通知。

**審查獨立性由工具機械保證**：一律使用 `log.js --prompt <role>` 產生 prompt，不要手貼或給任務檔路徑。`--prompt` 只抽取該角色允許的章節，自動排除 `## 紀錄`、推理過程與 `.doit/` 路徑；三個審查 agent 也被規定不讀 `.doit/`。

## 意見分級處理（三種審查者適用）

| 分級 | 處理 |
|---|---|
| blocker | **必須修**，沒有例外。修不了停下交使用者。 |
| major | **預設要修**。不採納須同時做到：理由具體到這個專案、任務檔記 `→ 不採納：<理由>`、給使用者的回報逐條列出意見與理由（plan-critic 列批准請求，verifier／reviewer 列交付回報）。 |
| minor | verifier／reviewer 的 minor **預設記下**（`→ 記下`）列進交付回報；要修的跟 blocker／major 同批修，不單獨開輪、不觸發重審。重審回來的 minor 一律記下。plan-critic 的 minor 可直接改進計畫。 |

- **重審條件（verifier 與 reviewer）**：只有修了 blocker／major 且 `log.js --diff-check <批次快照>` 回報 `動到測試以外的檔案: 是` 才重審；只動測試檔就記 `[紀錄] 不重審：只動測試檔`，主流程重跑受影響驗證記 `[證據 標準N]`。
- **審查紀錄 `@<sha>`**：寫紀錄前單獨跑 `git -C "<任務目錄>" rev-parse --short HEAD`，不要憑印象填。

<!-- when: tier=high -->
## 1. 計畫審查：plan-critic（高風險，階段 3 送批准前）

此時狀態維持「探索中」。

1. 產生 prompt：`node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --prompt plan-critic`（第二輪加 `--rereview "<改過的節>"`），前景呼叫 `doit:plan-critic`。
2. 記進任務檔：`[審查 plan-critic @v<N>] 結論：可送批准 | 需修改`，逐條 `[審查 plan-critic] [blocker|major|minor] <意見> → <已修改：… | 不採納：理由 | 記下>`。
3. 使用者還沒看過計畫，直接改 `## 計畫 v<N>` 本身不開新版本，改完記 `[紀錄] 依 plan-critic 修改計畫 v<N>：<改了什麼>`。漏列呼叫者若改變等級，照 `tiering.md` 只升不降。
4. 最多兩輪；兩輪後仍有未修 blocker，照常送批准但把未解決意見列在批准請求交使用者決定。
<!-- /when -->

## 2. 實作審查（階段 7）

階段 6 結尾已設 `狀態=待審查` 與下一步。

<!-- when: tier=medium -->
- **中風險**：跑 `log.js --prompt reviewer`，輸出派工通知後前景呼叫 `doit:reviewer`。
<!-- /when -->
<!-- when: tier=high -->
- **高風險**：分別跑 `log.js --prompt verifier` 與 `log.js --prompt reviewer`（高風險自動附平行提示行），各輸出一行派工通知後，在**同一則訊息**平行呼叫兩個前景 Agent，兩邊都回來才處理結果。
<!-- /when -->
- **記錄格式**：
  - 結論行：`[審查 verifier @<sha>] 結論：通過 | 未通過`、`[審查 reviewer @<sha>] 結論：可合併 | 需修正`。
  - 意見行：`[審查 <who>] [blocker|major|minor] <意見> → <要修 | 不採納：理由 | 記下>`。
  - 修正行：每條 blocker／major 修完**各記一行** `[紀錄] 已修正 <who> <blocker|major>：<意見摘要> → <怎麼改>`（一條一行，不能一行帶過多條；高風險合併去重的同一問題兩邊各記一行）。
  - verifier 標「無法驗證（UI）」的標準，確認任務檔已有階段 6 的瀏覽器證據；沒有先補。
- **修正與重審路徑**：
  1. 兩邊皆無要修的 blocker／major → 進階段 8。
  2. 有要修的（含 verifier 結論「通過」但有要修的 major）→ 拍快照 `log.js --snapshot <標籤> --note "<摘要>"`，照 `implement.md`「審查後的修正」合併去重一起修。
  3. 整批修完跑 `log.js --diff-check <批次標籤>`：
     - `動到測試以外的檔案: 是` → 記 `[紀錄] 重審：verifier、reviewer`（中風險 `[紀錄] 重審：reviewer`），用下列指令產生重審 prompt 並重派（高風險同一則訊息平行派）：
       ```bash
       node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --prompt verifier --rereview <批次標籤> --rerun "<意見重現與受影響標準編號>" --opinion "[verifier|reviewer] <意見原文>"
       node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --prompt reviewer --rereview <批次標籤> --opinion "[verifier|reviewer] <意見原文>"
       ```
       `--prompt` 會自動帶入快照 diff、未追蹤變更清單（含 `commit=off` 下的修改 diff）與來源標記；「只重跑」由主流程決定。
     - `動到測試以外的檔案: 否` → 記 `[紀錄] 不重審：只動測試檔`，主流程重跑受影響步驟驗證並記 `[證據 標準N]`。
  4. **另一邊意見未修掉**：重審時若某審查者判定另一位提出的意見「未修掉」，記成這位審查者自己的意見行 `[審查 <這位審查者>] [<原等級>] <意見摘要>（原由 <另一位> 提出）→ 要修`。
- **輪數上限**：修正輪數最多兩輪（一輪＝一批修正加隨後的重審，另一邊觸發的重審不另算）。兩輪後仍有未處理的 blocker／major，`--set 狀態=待使用者 --set "下一步=使用者決定如何處理審查意見"` 停下交使用者。
- **中斷接續**：一律執行 `log.js --resume-check` 依斷點接續。

## 完成門檻（全部成立才能把狀態改成「完成」）

| # | 條件 | 怎麼確認 |
|---|---|---|
| 1 | 每條驗收標準都有 `[證據 標準N]` | 對照計畫驗收標準表逐條數 |
| 2 | 基準檢查沒有新失敗 | 重跑 `## 基準檢查` 指令（或引用階段 6 差分驗證結果） |
| 3 | 審查無未處理 blocker／major 且已完成必要重審（低風險無此項；中看 reviewer；高看兩者） | `log.js` 設成完成時由 `gate.js` 自動檢查（計畫版本 ≥ 1、至少一條證據、審查結論、未修正意見、blocker 不採納、major 不採納缺理由、已宣告 `[紀錄] 重審` 未回來、或有已修正紀錄卻沒重審也沒 `[紀錄] 不重審：只動測試檔`，都會被拒） |
| 4 | 任務目錄沒有計畫外檔案變更 | `git -C "<任務目錄>" status --porcelain` 與 `git -C "<任務目錄>" diff --stat <起始SHA>` 逐檔對照 |

門檻通過 → `--set 狀態=完成 --set "下一步=無（已完成）"`（被 `log.js` 拒時 exit 1、紀錄不寫入，照訊息補齊，無跳過旗標、不可手改任務檔繞過）→ 依階段 8 交付。門檻補不齊就 `--set 狀態=待使用者 --set "下一步=使用者決定如何補齊完成門檻：<缺項>"`。
