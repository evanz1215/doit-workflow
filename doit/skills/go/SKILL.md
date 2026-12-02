---
name: go
description: 依風險分級的端到端開發工作流：把一個開發指令（新功能、修 bug、重構、補測試）走完 探索 → 釐清 → 計畫落檔 → 使用者批准 → 實作 → 驗證 → 獨立審查 → commit → 檢討。出錯代價決定關卡數量。使用者輸入 /doit:go，或在專案中要求實作、修 bug、重構等需要改多個檔案的任務時使用。單純問答、只讀程式碼、一行小改不要用。
argument-hint: <開發指令>
---

# doit：依風險分級的開發工作流（v0.2）

把開發指令變成一次有證據、可回退、可接續的交付。**所有回報、計畫、紀錄、commit 訊息一律繁體中文**（程式碼與指令除外）。

指令：$ARGUMENTS

## 分派

| `$ARGUMENTS` | 做什麼 |
|---|---|
| 空白 或 `resume` | 走「接續」（先跑 `log.js --resume-check`）；無任務時請使用者說明要做什麼 |
| `status` / `abort` | 照 `log.js --ref status`／`--ref abort` 做，並提示之後可用 `/doit:status`、`/doit:abort` |
| `auto ...` / `new ...` | 告知尚未支援（v0.3、v0.4 才有），問是否以一般模式繼續 |
| 其他 | 新任務，從階段 0 開始 |

## 三條硬規則（hooks 強制，只管擁有任務的 session）

1. **未批准不動手**：任務進「實作中」前，修改專案檔會被 `guard-edit`／`guard-dirty` 擋下。
2. **未達門檻不交付**：未過完成門檻且狀態非「完成」前，非 `wip:` commit 與 `git push`/`merge`/`gh pr merge` 會被擋下。
3. **離開前存狀態**：有進行中任務時「下一步」為空會被 `guard-stop` 擋下（改狀態沒同時帶下一步會自動清空）。

## 工具與 Bash 鐵律

- **任務檔**：專案目錄 `.doit/tasks/<日期>-<slug>.md`（不進 git），頂端欄位與紀錄行一律用 `log.js` 寫（含 `$` 用單引號包），其餘小節用 Edit 寫。每個 checkout（含使用者自行建立的 git worktree）各自維護自己的 `.doit/`。
- **從「待使用者」回來**：「待使用者」期間改專案檔與 commit 都會被擋。使用者回答後先 `--set 狀態=<停下前的狀態> --set "下一步=…"`（階段 2 釐清回「探索中」、實作受阻回「實作中」、審查意見回「待審查」）再繼續。
- **Bash 規則**：一次呼叫只跑一條指令，不用 `;`、`&&`、`||`、`$?`、`$(...)`；紀錄行不讓半形 `=` 緊接在空白或反引號後（如寫「x 為 1」勿寫「x = 1」，避免觸發變數賦值檢查）。

```bash
node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --new <slug> --set 類型=feat --set "下一步=探索"
node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --guide <階段>     # 依設定與等級裁剪指引
node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --prompt <role>    # 機械組裝 subagent prompt
node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --snapshot [標籤]  # 審查修正前拍 SHA-1 快照
node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --diff-check [標籤] [--allow <檔>]
node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --resume-check     # 確定性中斷接續診斷
```

## 按需指引（`--guide` 優先，`--ref` 看全文）

到該階段再讀，**`log.js --guide <階段>` 會依設定與任務等級自動濾掉無關分支**；讀不到時不要憑印象繼續，`--set 狀態=待使用者 --set "下一步=使用者放行參考檔讀取權限"` 停下回報需要的權限：

| 指引指令 | 何時讀 |
|---|---|
| `log.js --guide preflight` | 階段 0 開始前 |
| `log.js --guide reporting` | 階段 0 開始前（整個任務通用一次） |
| `log.js --guide plan` | 階段 3 寫計畫前、懷疑要升級時 |
| `log.js --guide ui-verify` | 有 UI 改動寫標準（階段 3）與實測（階段 6）時 |
| `log.js --guide implement` | 階段 5 開始前（改狀態時 `log.js` 也會自動提示） |
| `log.js --guide review` | 高風險 plan-critic（階段 3）與階段 7 審查 |
| `log.js --guide delivery` | 階段 8 交付前 |
| `log.js --guide retro` | 階段 9 檢討 |

## 接續

1. 跑 `log.js --resume-check`（自動診斷 session 指標、可 `--claim` 任務、最新設定、分支／起始 SHA、實作與待審查斷點）。
2. 單一可接手任務直接 `--claim`（回報「已從別的 session 接手，原 session 不再受限」）再重跑 `--resume-check`；多個列出來問使用者。
3. 有「異常差異」時不自動修，`--set 狀態=待使用者 --set "下一步=使用者決定如何處理接續時的差異"` 問使用者。正常接續記 `[紀錄] 接續核對：<摘要>`，重讀上一步新增／修改的測試檔確認斷言有效，依斷點繼續（**「待批准」必須重新送審不可開工**）。

## 10 階段主幹流程

**每階段結束先輸出文字回報（見 `--guide reporting`），再呼叫下一階段第一個工具**；派 subagent 前先輸出派工通知。

| 階段 | emoji | 核心動作與狀態轉換 |
|---|---|---|
| **0 前置** | 🧰 | 讀 `--guide preflight`、`--guide reporting`。查 git repo 與目錄乾淨、寫 `## 專案慣例`、找測試指令、`--config`、`--lessons`、`--show`、處理計畫檔／報告、`--new` 建任務、跑基準記進 `## 基準檢查`。 |
| **1 探索** | 🔍 | 只讀專案程式碼與測試；對每個要改的函式／介面 Grep 找出所有呼叫者（`檔案:行`）寫進 `## 影響範圍`；補跑相關測試追加進基準。 |
| **2 釐清** | ❓ | 阻擋型疑問一次問完（≤ 5 題、附建議理由），`--set 狀態=待使用者 --set "下一步=等釐清回答"` 停下（≤ 2 輪）；無疑問輸出一行直接進階段 3。 |
| **3 計畫** | 📝 | 讀 `--guide plan`，追加 `## 計畫 v<N>`（首次 `v1`；需求逐字、具體輸入與預期值、fix 先紅後綠、假設標查證狀態、改使用者可見行為放「需要你決定」）。定級後 `--set 等級=<級> --set 命中條件=<條件> --set 計畫版本=<N>`。高風險讀 `--guide review` 用 `--prompt plan-critic` 審 ≤ 2 輪。完成後 `--set 狀態=待批准 --set "下一步=等使用者批准計畫 v<N>"`。 |
| **4 批准** | ✋ | 輸出批准請求卡片停下。**明確同意才算**。批准後單獨呼叫 `log.js --set "批准=vN「原話」" --set 狀態=已批准 --set "下一步=做步驟 1" "[批准 vN] 「原話」"`；計畫有「需要你決定」時逐項記 `[紀錄] 已定的決定：<疑問> → <採用做法>`。含糊回答、改選「另一個選擇」、附帶補充、修改計畫的處理照 `--guide plan`「批准規則」（只有改做法／範圍才重等批准）。 |
| **5 實作** | 🔨 | 讀 `--guide implement`。開分支 `<type>/<slug>`（已在非主幹分支時問是否沿用）並同次 `--set 分支=<名> --set 狀態=實作中 --set "下一步=步驟 1：…"`。每步嚴格四拍：(1) 改該步檔案 → (2) 跑該步驗證 → (3) 記 `[完成]`、`[證據]`、更新下一步 → (4) 中風險以上做 `wip:` commit（`commit=off` 略過）。派 implementer 用 `--prompt implementer --step N`，核對不過重派不自己改；同一步累計 3 次失敗停下；影響超出定級記 `[升級]` 並補走新等級的關卡，要改做法／範圍／資料結構則回階段 3 重提計畫。每步回報一行。 |
| **6 驗證** | 🧪 | 跑全部驗收標準與基準比對（高風險全跑；最後一步已跑完整基準且之後未改檔，直接引用記 `[證據 基準]` 做差分驗證）。UI 改動依 `--guide ui-verify`。通過後設 `待審查`（低：`--set 狀態=待審查 --set "下一步=檢查完成門檻後交付"`；中：`等 reviewer 結果`；高：`等 verifier 與 reviewer 結果`）。 |
| **7 審查** | 👀 | 低風險跳過。中／高風險讀 `--guide review`，用 `--prompt` 派工（高風險同訊息平行派 verifier 與 reviewer）。意見合併去重修（先 `--snapshot`，核對與判定重審跑 `--diff-check`）；動到非測試檔記 `[紀錄] 重審：…` 重審（≤ 2 輪），僅動測試檔記 `[紀錄] 不重審：只動測試檔` 重跑驗證。 |
| **8 完成** | 📦 | 讀 `--guide delivery`。四門檻全過後 `--set 狀態=完成 --set "下一步=無（已完成）"`（`gate.js` 機械把關），**另一次呼叫**做交付 commit／PR 與計畫檔收尾。**先做完階段 9，再將交付卡片當作最後一則訊息輸出**。 |
| **9 檢討** | 💡 | 中／高風險必做；低風險有 `[錯誤]` 才做。讀 `--guide retro`，跑 `log.js --timing`，用 `--lesson`／`--lesson-bump` 寫教訓，結果併在交付卡片尾行 `- 💡 **檢討**：…`。 |
