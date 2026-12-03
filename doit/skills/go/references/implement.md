# 實作與 fresh implementer 派工

<!-- when: use_implementer=off -->
目前任務由**主 context 自己做四拍**：只改該步清單檔案 → 跑該步驗證 → 記 `[完成]`／`[證據]` 並更新下一步 → 中風險以上做 `wip:` commit（`commit=off` 略過）。每步完成輸出一行回報；同一步連續失敗 3 次停下交使用者。碰到計畫沒涵蓋的情況：小偏差記 `[紀錄]` 繼續；要改做法、範圍、資料結構的，停下回階段 3 重提計畫。實作中升級到要派 implementer 時，`--set 等級` 後重讀 `log.js --guide implement`（派工做法會出現），後續未做步驟改派 implementer。
<!-- /when -->

<!-- when: use_implementer=on -->
高風險一律每步派 fresh `doit:implementer`；中風險在 `implementer=medium`（預設）時派。由只看「這一步」的實作者做第 1、2 拍，主 context 核對後做第 3、4 拍（不 commit、不寫任務檔，紀錄與 commit 順序由主 context 掌握）。

## 呼叫 implementer

每步用 Agent 工具前景呼叫新的 `doit:implementer`（不用 SendMessage 接續）：

1. 先 `--set "下一步=步驟 N：等 implementer 回報後核對"`，並輸出派工通知。
2. 用 `log.js --prompt` 機械組裝 prompt（自動填 `<任務目錄>`、只抽對應驗收標準與已完成步驟產出）：
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --prompt implementer --step <N>
   ```
   平行派工加 `--parallel "<同批編號>"`；重派每次失敗加 `--tried "<diff 事實 → 失敗關鍵行>"`（可重複）。
   把 `--prompt` 印出的內容原樣當 Agent 的 prompt（一般是一行讀檔指示，退回時是完整 prompt），不加字、不改寫。subagent 回報讀不到就加 `--stdout` 重派（印完整內容，記 `[紀錄]`，不算失敗次數）。
3. 模型：`implementer_model` 為 `inherit` 時不帶 `model`；其餘值原樣帶入，被拒時不帶 `model` 重派一次並記 `[紀錄]`。

## 平行派工

**條件**（拿不準就依序）：步驟表有「依賴」欄，同批每步依賴皆已完成、「改哪些檔案」兩兩不交集、驗證為窄驗證。

1. `--set "下一步=步驟 N、M（平行）：等 implementer 回報後核對"`，各輸出一行派工通知（註明「與步驟 M 平行」）。
2. 各用 `log.js --prompt implementer --step <K> --parallel "<N,M>"` 產生 prompt（各自原樣當 prompt），**同一則訊息**發多個前景 Agent 呼叫。
3. **整批回來依編號核對**：範圍看 `git status --porcelain` 是否全在聯集內且可歸屬。若有一步沒過，整批先不記錄不 commit，過了的步驟不重派，沒過的**單獨**重派（「下一步」留「（平行）」，失敗次數各自算）。
4. **整批核對過後跑合併驗證**：跑基準相關測試，記 `[紀錄] 步驟 N、M 平行批次合併驗證：<結果>`。若單步過但合併失敗，記 `[錯誤 來源：agent 分類：流程]` 與偏離紀錄，單獨重派後面步驟，之後全改依序。
5. **依編號逐一第 3、4 拍**：記 `[完成]`／`[證據]`，只 `git add <該步檔案>` 再 `git commit -m "wip: 步驟 N …"`（`commit=off` 略過），各輸出一行回報。

## 核對（implementer 回「待核對」後）

1. **範圍**：`git status --porcelain` 都在這步清單內；多出檔為必要小偏差記 `[紀錄]`，否則還原並記 `[錯誤 來源：agent 分類：實作]`。
2. **驗證**：主 context 自己重跑該步驗證 `<指令>`，以自己跑的為準。
3. **測試有效**：斷言比對具體值；修 bug 步驟另核對回報的紅燈輸出與 bug 相符（不還原重跑紅燈）。

三件成立才做第 3、4 拍並回報。「範圍外發現」記 `[範圍外]`；動到做法／範圍／資料結構的偏離回階段 3 重提計畫。

## 沒過的處理

| 情況 | 做法 |
|---|---|
| 回「失敗」或核對不過 | 記 `[錯誤 來源：agent 分類：實作]`，帶 `--tried` 派新 implementer 換改法（不附推理），想不到就回報受阻。 |
| 受阻：要動清單外檔案 | 無其他呼叫者且不變等級：記 `[紀錄]` 加清單重派；否則回階段 3 重提計畫。 |
| 平行時受阻且檔案在同批清單內 | 不加檔、不回階段 3；整批回來直接核對（過了算待核對，不過才單獨重派，受阻不計失敗次數）。 |
| 受阻：做法行不通／缺資訊 | 查得到就補進計畫重派；否則回階段 3 或 `--set 狀態=待使用者 --set "下一步=使用者決定步驟 N 受阻的處理方式"`。 |

**失敗上限**：回「失敗」與核對不過各算一次，累計 3 次停下交使用者（一次派工至多 2 次驗證，故最多 3 × 2 次）。**絕不自己下場改**（僅允許還原計畫外檔案）。
<!-- /when -->

<!-- when: tier=medium,high -->
## 審查後的修正（階段 7 回來）

1. **拍快照**：整批修正前跑 `log.js --snapshot <批次標籤> --note "<意見摘要>"`；同批分多次修改時，每次前再拍子快照（如 `r1-p1`、`r1-p2`）。
<!-- /when -->
<!-- when: tier=medium,high use_implementer=on -->
2. **合併去重派工**：高風險 verifier 與 reviewer 意見合併去重（同一問題只派一次，通過後兩邊各記修正行）；改同批檔案可併派，互不相干分開派。用 `log.js --prompt implementer --fix "<意見>" --files "<檔>" --verify "<驗證>"`（多條意見各帶一次 `--fix`；輸出照「呼叫 implementer」第 2 點原樣當 prompt；重派帶 `--tried`，失敗計數另起滿 3 次 `--set 狀態=待使用者 --set "下一步=使用者決定如何處理審查意見"`）。minor 預設記下，要修的併進同批。
<!-- /when -->
<!-- when: tier=medium,high use_implementer=off -->
2. **主 context 直接修正**：目前設定不派 implementer，由主 context 只改意見指到的檔案與對應測試檔（連續失敗 3 次 `--set 狀態=待使用者 --set "下一步=使用者決定如何處理審查意見"`）。minor 預設記下，要修的併進同批。
<!-- /when -->
<!-- when: tier=medium,high -->
3. **核對與紀錄**：跑 `log.js --diff-check <該次快照> --allow <意見檔案>`（多個檔各帶一次 `--allow` 或用逗號分隔）確認無範圍外變更（含未追蹤檔），重跑驗證並確認測試有效後，記 `[紀錄] 已修正 <審查者> <等級>：<摘要> → <改法>` 與 `[證據 標準N]`。不做 wip commit。
4. **判定重審**：整批修完照 `log.js --guide review`「修正與重審路徑」第 3 點，跑 `log.js --diff-check <批次標籤>`（用整批的標籤，不是子快照）判定並記錄。
<!-- /when -->

## 接續

中斷在實作、平行批次或審查修正時，一律跑 `log.js --resume-check` 依輸出接續。
