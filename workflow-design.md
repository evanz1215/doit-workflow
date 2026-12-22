# AI Agent 開發工作流設計稿 v0.1

> 日期：2026-11-08。狀態：v0.2 已實作（見 `doit/`）；v0.3 之後尚未實作。v0.2.23 起是一個 session 一個任務；v0.2.29 起不再讀 `.doit/ACTIVE`；v0.2.34 起移除內建 worktree 管理，一個目錄一次一個任務。本文寫到 `.doit/ACTIVE` 與開分支的地方以第 0 節為準。
> 依據：`market-workflows-comparison.md` 的市面調查，以及已拍板的設計決定（見第 1 節）。

## 0. 實作現況（v0.2，2026-11-11）

這份是完整設計，包含還沒做的版本。目前實作與本文不同的地方如下，兩者不一致時以 `doit/` 內的 skill 與 hooks 為準：

| 本文寫的 | v0.2 實際 |
|---|---|
| 指令 `/doit …` 加子指令 | 獨立指令：`/doit:go`、`/doit:resume`、`/doit:status`、`/doit:abort`、`/doit:init`；另有設計稿沒有的 `/doit:ask`（唯讀回答）、`/doit:explain`（唯讀分析一個檔案或功能，寫成 `.doit/reports/` 下的報告）、`/doit:plan`（把大需求拆成多個任務）、`/doit:merge`（合併任務，走 go 的 10 階段加 `references/merging.md` 的合併規則）與 `/doit:qa`（診斷 QA 回報的問題）；`/doit:retro` 做成跨任務檢討（最近 N 個任務的錯誤、耗時、審查輪數找模式），也可指定單一任務；`new`、`auto` 尚未實作 |
| 計畫只有單一任務的計畫 | 多了計畫檔（`.doit/plans/`）：一份計畫含多個任務，各自用 `/doit:go` 執行並回寫狀態 |
| 審查意見 blocker／major 必須修 | blocker 必須修；major 預設要修，不採納要寫理由並列進回報（`review.md`「意見分級怎麼處理」） |
| 低風險批准可免 | 一律必須批准；免批准要等 v0.3 無人看管模式 |
| 高風險每步 fresh `doit:implementer` 做完回報 | 已實作（v0.2.1）；implementer 只做改檔與驗證，紀錄與 wip commit 由主 context 核對後做。v0.2.6 起中風險預設也派（`implementer=high` 可改回只有高風險），並可用 `implementer_model` 指定它的模型 |
| 步驟依序實作，每步只依賴前面的步驟 | v0.2.9 起實作步驟表多「依賴」欄；依賴都已完成、改檔不交集、驗證是窄驗證的步驟可同一批平行派 implementer，核對、紀錄與 wip commit 仍由主 context 依編號逐步做（`implement.md`「平行派工」） |
| 審查在背景 subagent 跑 | 同設計稿（v0.2.53 起）：派工後結束回合等完成通知，等待期間不改檔、不 commit、不進下一階段；完成通知不算使用者批准。中風險例外：等 reviewer 時同時跑最後驗證與記證據（有瀏覽器驗證標準的任務與合併任務仍先驗證再審查） |
| 迭代上限 hook、任務檔「迭代」欄 | 尚未實作（v0.3） |
| Stop hook 檢查「下一步」為空或與狀態不符 | 只檢查為空；改狀態沒同時寫下一步時 log.js 會清空它（v0.2.10），用清空取代比對；只在這個 session 動過任務時才擋 |
| `[錯誤]` 分類：需求／實作／工具 | 多了 環境、流程 |
| （設計稿沒有） | v0.2.14 起紀錄行時間戳到秒；`log.js --timing [--all]` 從時間戳算各階段耗時（agent 與等使用者分開）、每步耗時、審查輪數，`/doit:status` 顯示 |
| references 有 `unattended.md` | 沒有；多了 `ui-verify.md` |
| Greenfield 模式與慣例檔 | 尚未實作（v0.4） |
| 一律 commit；有 CI 才開 PR | 由 `/doit:init` 設定：`commit` 預設開、`pr` 預設關，存在 `.doit/config.json` |
| 階段回報 3–5 行 | 分層：例行階段一行、要使用者看的節點（釐清疑問、批准、交付、停下）用卡片；交付卡片是最後一則訊息，檢討併在卡片最後一行。階段 emoji 🧰🔍❓📝✋🔨🧪👀📦💡，規則在 SKILL.md「階段回報」 |
| （設計稿沒有） | v0.2.10 新增 guard-dirty（PostToolUse，實作開始前 Bash 指令跑完專案目錄要乾淨，事後抓；v0.2.24 起改成實作開始前，Bash 指令執行期間不得改任務目錄的檔，PreToolUse 拍快照，PostToolUse／PostToolUseFailure 比對）；guard-commit 會解析 `bash\|sh\|zsh -c`、`pwsh -Command` 引號內的指令，並擋 `gh pr merge` |
| 同一時間只有一個任務，`.doit/ACTIVE` 記目前任務檔名 | v0.2.23 起一個 session 一個任務：每個 session 用自己的指標 `.doit/sessions/<session id>` 指向任務檔，不同 session 可以各自開任務。`/clear` 或重開後 session id 會換新，用 `/doit:resume`（`log.js --claim <任務檔名>`）接手。v0.2.29 起不再讀 `.doit/ACTIVE`，舊任務不搬遷 |
| 階段 0 要求工作目錄乾淨；階段 5 開分支，在主目錄改檔 | 同設計稿（v0.2.23–0.2.33 曾內建每個任務一個 git worktree，v0.2.34 移除）。一個目錄一次一個任務；要同時做多個任務由使用者自行 `git worktree add` 開另一個目錄，每個 checkout 各自維護自己的 `.doit/` |
| hooks 對有 ACTIVE 任務的專案一律生效 | hooks 只管擁有任務的 session，沒有任務的 session 不受限。guard-edit 在「實作中」之前擋專案目錄的檔（`.doit/` 與專案外的檔放行）；guard-stop 只看這個 session 自己的任務；session-start 列出所有未結束任務 |

hooks 防的是流程漂移，不是刻意繞過。剩餘限制：用 Bash 改檔由 guard-dirty 事後抓，指令已執行；它檢查專案目錄，只在實作開始前（已批准，或鎖定狀態且還沒進過「實作中」），實作開始後回到鎖定狀態時抓不到；它只擋這個 session 的指令執行期間的變更（PreToolUse 拍快照，PostToolUse 與 PostToolUseFailure 比對），失敗的指令也檢查，指令開始前就有的變更（使用者或別的 session 改的）不擋；沒處理的變更會持續擋，直到檔案回到改動前的狀態，或使用者在對話中明確同意後用 `log.js --dirty-ok "<使用者原話>"` 清除。仍然擋不到或會誤判的情況：在 agent 指令執行的同一段時間被別人改的檔會被算到 agent 頭上；跑過背景指令後退回整個目錄比對（會再出現被別人的修改擋下的情況）；hook 本身逾時或當掉、或指令被中斷時沒有觸發 Post，那個指令的變更會漏掉；同一個 session 平行跑兩個指令時，兩個 Post 都把未解決清單讀出、改完再整份寫回，後寫的會蓋掉先寫的；安裝依賴或基準測試留下未被 gitignore 的產物會被擋，要使用者決定加進 `.gitignore` 或 `.git/info/exclude`。`/clear` 或重開 session 後 session id 會換新，任務在 `/doit:resume` 接手之前，新 session 不受 hooks 限制，只有 session-start 的提示。guard-commit 以 `-C` 與 hook 輸入的 `cwd` 判斷 commit／push／merge 是否指向專案外；`--git-dir`、`--work-tree`、先 `cd` 到別處再執行、`git -C` 給 Git Bash 形式路徑（`/c/Users/…`）或變數時判斷不了目標目錄（最後一種會被保守擋下）。`bash -lc` 等合寫旗標、pwsh 帶值的選項、`cmd /c git`、PowerShell `& git push`／`Start-Process git`、`eval`、腳本檔內呼叫 git、gh 帶值的選項（`gh --repo x pr merge`、`gh -R x pr merge`、`gh pr -R x merge`）、大寫 `GH pr merge` 擋不到。

## 1. 已拍板的決定

| 項目 | 決定 |
|---|---|
| 綁定工具 | Claude Code，包成 **plugin**（skills + agents + hooks 一次安裝） |
| 預設情境 | **Brownfield**（改既有 codebase）；Greenfield 是可切換模式 |
| 骨幹 | **風險分級**決定關卡數量 |
| 無人看管 | 低風險可直接跑；中風險計畫批准後可跑；高風險不開放 |
| 狀態檔 | 放 `.doit/`，**不進 git**（用 `.git/info/exclude`） |
| Git | 每任務一分支；中高風險每步檢查點 commit；有 CI 才開 PR |
| 審查 | 中風險一個 reviewer；高風險 verifier（實跑）+ reviewer（品質） |
| UI 驗證 | 有畫面改動時用內建瀏覽器實際操作 |
| 產物語言 | 繁體中文 |
| 教訓檔 | 全域（工具與環境的坑）+ 專案（這個 codebase 的坑）兩層 |

## 2. 設計原則

1. **關卡數量由出錯代價決定，不由工作量決定。**
2. **每個關卡都要回答「被跳過時誰會發現」。** 答案是「沒人」的關卡，要麼用 hook 強制，要麼刪掉。
3. **完成等於客觀證據。** 每條驗收標準指向一個能跑的東西：測試、指令、瀏覽器操作紀錄。
4. **審查者看不到實作者的思路。** 只給需求、計畫、diff。
5. **狀態落檔，隨時可中斷接續。**
6. **流程越用越好。** 每次失敗記進教訓檔，開工前先讀。

## 3. 風險分級

### 判定條件

命中任一條即為 **高風險**：

- 改資料結構、schema、migration
- 改權限、認證、授權規則
- 改對外介面且破壞相容：HTTP API、公開函式簽名、CLI 參數、事件格式被移除、改名、改語意或預設值、收緊輸入驗證（新增選用參數、可重複帶、多一個欄位這類向後相容的改動不算）
- 刪除或覆寫資料

其餘：

- **中風險**：改動跨多個檔案，或改動任何有其他呼叫者的函式
- **低風險**：單檔、無其他呼叫者受影響、可用一個既有測試或一次執行證明

### 規則

- Agent 在計畫中寫明等級與命中的條件，使用者批准時可見。
- 使用者可以**升級**，不能降級。
- 實作中發現實際影響超出判定（例如原以為單檔，結果要改呼叫者），**自動升級**並重新走該等級多出來的關卡。

### 等級對應的關卡

| 階段 | 低 | 中 | 高 |
|---|---|---|---|
| 0 前置檢查 | ✓ | ✓ | ✓ |
| 1 探索 | 輕量 | 完整（呼叫者、既有測試） | 完整 + 影響範圍清單 |
| 2 釐清需求 | 有阻擋型疑問才問 | 同 | 同 |
| 3 計畫落檔 | 簡版（做法 + 驗證方式） | 完整 | 完整 + plan-critic 審計畫 |
| 4 使用者批准 | 可免（見無人看管） | 必須 | 必須 |
| 5 實作 | 主 context | 主 context，每步檢查點 commit | **每步 fresh subagent**，每步檢查點 commit |
| 6 驗證 | 跑相關測試 | 跑相關測試 + UI 瀏覽器實測 | 全部測試 + UI 瀏覽器實測 |
| 7 審查 | 無 | reviewer | verifier + reviewer |
| 8 完成 commit | ✓ | ✓ | ✓ |
| 9 檢討 | 只在出錯時 | ✓ | ✓ |

## 4. 模式：Brownfield 與 Greenfield

### 判定

- 使用者明說：`/doit new <說明>` 進 greenfield；`/doit <說明>` 預設 brownfield。
- 未明說時，agent 以客觀條件判斷並寫進計畫：repo 內沒有可執行的測試指令、沒有既有原始碼、或這次要新建一個頂層模組，任一成立就提議 greenfield 模式，由使用者批准時確認。

### Greenfield 模式的差異

| 階段 | Brownfield | Greenfield |
|---|---|---|
| 1 探索 | 讀呼叫者、既有測試、慣例，跑基準測試 | 改為釐清使用情境與邊界 |
| 3 計畫 | 寫規格差異、範圍外 | 多一個**架構決策**小節：技術選型、目錄結構、測試框架 |
| 產物 | 任務檔 | 任務檔 + **慣例檔**寫進專案 `CLAUDE.md`（進 git） |
| 7 審查 | 回歸、連帶影響、偷改範圍外 | 設計合理性、慣例是否一致 |

Greenfield 專案做完第一個任務後，後續任務自然落回 brownfield 模式，慣例檔從「要產出」變成「要遵守」。

## 5. 流程階段

### 階段 0：前置檢查

- 必須是 git repo，工作目錄乾淨（排除 `.doit/` 後 `git status --porcelain` 為空）。不乾淨就停，請使用者自己處理。
- 確認 `.doit/` 已在 `.git/info/exclude`；沒有就加。
- 記下 base 分支與起始 SHA。所有「完整變更」的比較以起始 SHA 為基準。
- 讀 `CLAUDE.md`、`AGENTS.md`、`README.md`、`CONTRIBUTING.md`，整理相關慣例。
- 從 `package.json` / `pyproject.toml` / `Makefile` / CI 設定找出測試、lint、build 指令，**記下來源檔案**。找不到的不猜，列為「無基準」。
- 跑一次基準檢查（lint + 相關測試），記結果。
- 執行任何指令前看副作用：會寫 DB、打外部服務、寄信、刪資料的只在確認是本機或測試環境時才跑。
- 讀教訓檔：專案 `.doit/LESSONS.md`、全域 `~/.doit/LESSONS.md`，挑相關條目。
- 檢查 `.doit/ACTIVE` 有沒有未完成任務；有就走接續流程（第 8 節）。（實作現況見第 0 節：改看這個 session 的指標 `.doit/sessions/<session id>`。）

### 階段 1：探索（只讀）

- 讀相關程式碼、類似既有實作、相關測試。範圍大時用 Explore subagent 平行搜。
- 找出被修改函式／介面的**所有呼叫者**，寫成影響範圍清單。這是分級的依據。
- 查外部文件前先看 lock 檔確認實際安裝版本。
- 發現階段 0 沒跑到的相關測試，**在改任何程式碼前**補跑，追加到基準。

### 階段 2：釐清需求

疑問分兩類：

- **阻擋型**：答案若與猜測相反，計畫要重寫一半以上。**現在就問**，一次問完（最多 5 題），每題附建議答案。
- **非阻擋型**：只影響細節。寫進計畫的「假設」欄附預設做法。

以下一律算阻擋型：刪除或覆寫資料時是軟刪還是硬刪；新增權限規則時誰可以做。

能從程式碼、文件、git log 查到的自己查，不拿來問。最多兩輪，之後列為「未釐清（阻擋）」，批准時使用者必須逐項選。

### 階段 3：計畫落檔

寫入 `.doit/tasks/<id>.md`，格式見第 7 節。重點欄位：

- **需求原文**：只放使用者真的說過的字。
- **模式、等級、命中條件**。
- **驗收標準**：每條標明「怎麼證明」：哪個測試、哪個指令、或哪個瀏覽器操作與預期畫面。使用者看得到的行為改變至少一條要寫瀏覽器驗證。
- **實作步驟**：以「做完能用一個測試或一次執行證明」為單位，通常 2–5 步，每步只依賴前面的步驟。
- **範圍外**：實作時碰到只能記下、不能順手做。
- **假設**：非阻擋型疑問的預設。
- **方案比較**：有兩種以上合理做法且影響結構、資料格式、相容性時才寫，2–3 個選項，推薦一個。只有一種合理做法就不硬湊。

高風險：交給使用者前先呼叫 `doit:plan-critic` subagent，依意見修正，不採納的說明原因。

### 階段 4：批准

- 只有明確同意才算：「確認」「照計畫做」「開始」。問句、部分回答、「嗯」都不算，追問一句。
- 有「未釐清（阻擋）」時，整體同意不算，要逐項回答。
- 批准寫進任務檔：計畫版本 + 使用者原話。
- 使用者改計畫 → 新版本、批准歸零、重新分級。
- **Hook 強制**：任務狀態不是「已批准」或之後的狀態時，對 `.doit/` 以外路徑的 Edit/Write 一律擋下（低風險無人看管模式例外，見第 6 節）。

### 階段 5：實作

- 開分支 `<type>/<kebab-name>`，type 為 feat / fix / refactor / test / perf / chore。
- 逐步做，每步做完跑該步的驗證。
- 中高風險每步做一次檢查點 commit（訊息前綴 `wip:`），失敗可回退。
- **高風險**：每步派一個 fresh `doit:implementer` subagent，只給該步的目標、相關檔案、驗證方式，不給整個對話。做完回報 diff 摘要與驗證結果。
- 碰到計畫沒涵蓋的情況：小偏差記進任務檔繼續；需要改做法、改範圍、改資料結構的，停下來重提計畫。
- 同一步驗證連續失敗 3 次 → 停，回報，不再硬試。

### 階段 6：驗證

- 跑計畫列的所有測試與指令，結果逐條對應驗收標準，寫進任務檔 `[證據 標準N]`。
- 有 UI 改動：用內建瀏覽器開頁面、照驗收標準操作、截圖、記下觀察結果。沒有可跑的 dev server 時標「需使用者手動確認」並寫明步驟。
- 和基準比較：新失敗的測試一律算這次造成，除非能證明不是。

### 階段 7：審查

- **中風險**：`doit:reviewer` 看 `起始SHA..HEAD` 的 diff，輸入只有需求原文、計畫、驗收標準、diff。輸出分 blocker / major / minor。
- **高風險**：先 `doit:verifier` 實際跑程式與測試對照驗收標準，並嘗試邊界輸入；再 `doit:reviewer`。
- 審查都在**背景 subagent**跑，任務狀態設「待審查」；派工後結束回合等完成通知，平行派工要等全部回來才處理。中風險的審查與最後驗證同時跑，高風險先驗證再審查。
- 派工時記工作樹指紋；之後改過檔（含交付 commit 的 hook 自動改檔）就要重新審查，只新增測試除外。
- blocker 必須修、major 預設要修；minor 預設記下、列進交付回報，要修的跟 blocker／major 同一批修。修了 blocker 或 major 後，除非 `--diff-check` 判定只新增測試，一律重審（reviewer 只重審改過的部分）；改或刪既有測試等於改評審，所以也要重審。只新增測試時記 `[紀錄] 不重審：只新增測試`，由主流程重跑全部驗收標準重記證據（證據附工作樹指紋，修正改過檔就全部過期）。最多兩輪，之後停下交使用者。
- 審查者檢查項目固定包含：有沒有碰到計畫沒提的檔案、有沒有偷做範圍外、有沒有「標完成但沒做」的步驟。

### 階段 8：完成

完成門檻全部成立才算完成：

1. 每條驗收標準都有證據
2. 基準檢查沒有新失敗
3. 審查沒有未處理的 blocker / major
4. 範圍外清單已回報使用者

門檻過後：任務狀態改「完成」，再做交付 commit（`<type>: <摘要>`）。審查後的修正不做 wip，留給交付 commit；若沒有任何未 commit 變更則用 `--allow-empty` 標記門檻通過，不改寫既有 wip。repo 有 CI 設定（`.github/workflows/`、`.gitlab-ci.yml` 等）就開 PR，沒有就回報分支名稱讓使用者自己 merge。檢查點 commit 保留，要不要 squash 由使用者在 merge 時決定。

**Hook 強制**：狀態不是「完成」時，擋下非 `wip:` 前綴的 `git commit`。

### 階段 9：檢討

- 中高風險每次做；低風險只在出過錯時做。
- 看任務檔裡所有 `[錯誤]` 紀錄，問：這個錯誤下次怎麼預防？寫成一條規則。
- 工具與環境的坑進全域 `~/.doit/LESSONS.md`；這個 codebase 的坑進專案 `.doit/LESSONS.md`。
- 格式：編號、犯錯次數、首次與最近日期、情境、根本原因、預防規則、適用時機。同樣的錯只加次數不重複建條。

## 6. 無人看管模式

指令：`/doit auto <說明>`。

### 允許範圍

| 等級 | 無人看管 |
|---|---|
| 低 | 直接跑到完成門檻，不需批准計畫 |
| 中 | 計畫落檔後**必須**先批准，批准後跑到完成門檻 |
| 高 | 不開放；`/doit auto` 判成高風險時降回一般模式，停下等批准 |

### 煞車

- **迭代上限**：預設 10 輪，一輪等於一個實作步驟或一次修正。超過就停。
- **無進展停止**：連續 2 輪 diff 沒變化或同一測試同樣失敗，停。
- **升級即停**：實作中自動升級到高風險，立刻停下回報。
- **阻擋型疑問即停**：無人看管不代表可以自己猜阻擋型問題。
- 每輪結束一定有檢查點 commit，停下時 repo 永遠在可回退狀態。

### 結束回報

一段摘要：做了什麼、每條驗收標準的證據、停下的原因（完成 / 上限 / 無進展 / 升級 / 疑問）、範圍外清單。

### 實作方式

迭代計數寫在任務檔頂端欄位，由 hook 在每次 Edit/Write 前檢查；超過上限時 hook 擋下並回傳停止訊息。這樣上限不是靠 agent 自覺。

## 7. 狀態與檔案

```
<repo>/.doit/            # 不進 git
  ACTIVE                       # 目前任務檔名，一行（實作現況：v0.2.29 起不再讀，見第 0 節）
  sessions/<session id>        # 實作現況：每個 session 的指標，內容是任務檔名
  tasks/<YYYYMMDD>-<slug>.md   # 任務檔
  LESSONS.md                   # 專案教訓

~/.doit/
  LESSONS.md                   # 全域教訓
```

任務檔格式：

```markdown
---
狀態: 探索中 | 待使用者 | 待批准 | 已批准 | 實作中 | 待審查 | 完成 | 中止
模式: brownfield | greenfield
等級: 低 | 中 | 高
命中條件: <高風險條件，或「無」>
計畫版本: 1
批准: 無 | v1「<原話>」
分支: <名稱>
base: main
起始SHA: <sha>
迭代: 0/10          # 無人看管模式才有
下一步: <一句話>
---

## 需求原文
## 基準檢查
## 影響範圍
## 計畫 v1
### 方案比較（可省略）
### 假設
### 驗收標準
### 實作步驟
### 範圍外
## 紀錄
[時間] [完成] ...
[時間] [證據 標準1] ...
[時間] [錯誤 來源：agent|使用者|環境 分類：需求|實作|工具] ...
[時間] [審查 reviewer @<sha>] ...
```

紀錄一律透過 plugin 附的 `tools/log.js` 寫入，自動加時間、檢查標籤格式、更新頂端欄位。

## 8. 接續

`/doit` 不帶參數，或任何時候 `/doit resume`（實作現況見第 0 節：讀這個 session 的指標，沒有就用 `--claim` 接手別的 session 留下的任務）：

1. 讀 `ACTIVE`（實作現況：這個 session 的指標），找到狀態不是完成／中止的任務檔。
2. 檢查：目前在正確分支、起始 SHA 是 HEAD 的祖先、工作目錄狀態與紀錄相符。不符就回報差異，不自動修。
3. 依「狀態」與「下一步」繼續。狀態是「待批准」時重新提交計畫，不能直接開工。

## 9. Hooks（硬規則的強制層）

| Hook | 時機 | 行為 |
|---|---|---|
| `SessionStart` | 開 session | 若有 ACTIVE 任務，注入一行提示「有未完成任務 <id>，狀態 <s>」 |
| `PreToolUse` Edit/Write | 每次改檔前 | 有 ACTIVE 任務且狀態在「已批准」之前 → 擋下（`.doit/` 路徑例外；低風險 auto 例外） |
| `PreToolUse` Edit/Write | 同上 | 無人看管模式且迭代超過上限 → 擋下並回傳停止訊息 |
| `PreToolUse` Bash | `git commit` 前 | 狀態不是「完成」且訊息不是 `wip:` 開頭 → 擋下 |
| `PreToolUse` Bash | `git push` / `git merge` 前 | 任務未完成 → 擋下（合併任務例外：類型=merge、等級非低、實作中可 `git merge --no-commit --no-ff <來源分支>`；合併進行中不做 wip commit） |
| `Stop` | agent 要結束回合 | 任務檔「下一步」欄為空或與狀態不符 → 擋下並要求先更新 |

Hooks 是 plugin 內的 Node 腳本，只讀任務檔頂端欄位與工具參數，不呼叫模型。表中的「ACTIVE 任務」在實作現況是「這個 session 自己的任務」，各 hook 的實際行為見第 0 節。

## 10. Subagents

| 名稱 | 用途 | 輸入 | 工具 |
|---|---|---|---|
| `doit:plan-critic` | 高風險計畫送批准前審計畫 | 需求原文、計畫、驗收標準、repo 路徑 | 只讀 |
| `doit:implementer` | 高風險每步 fresh 實作 | 該步目標、相關檔案、驗證方式、慣例 | 讀寫 + Bash |
| `doit:verifier` | 高風險實跑驗證 | 需求原文、驗收標準、diff、驗證指令 | 只讀 + Bash + 瀏覽器 |
| `doit:reviewer` | 中高風險審 diff | 需求原文、計畫、驗收標準、diff | 只讀 |

所有審查類 subagent **不接收**實作過程的對話。

## 11. 指令

| 指令 | 用途 |
|---|---|
| `/doit <說明>` | 一般模式，brownfield |
| `/doit new <說明>` | greenfield 模式 |
| `/doit auto <說明>` | 無人看管模式 |
| `/doit` 或 `/doit resume` | 接續 |
| `/doit status` | 印目前任務狀態、下一步、證據進度 |
| `/doit abort` | 中止任務，狀態改「中止」，不動分支 |
| `/doit retro` | 手動觸發檢討 |

## 12. Plugin 結構

```
doit/
  .claude-plugin/plugin.json
  skills/
    go/SKILL.md                 # 主流程（/doit:go），依階段載入 references
    resume/ status/ abort/      # 子指令
    go/references/
      tiering.md
      plan-format.md
      review.md
      implement.md
      ui-verify.md
      unattended.md             # v0.3，尚未建立
      retro.md
  agents/
    plan-critic.md
    implementer.md
    verifier.md
    reviewer.md
  hooks/
    hooks.json
    guard-edit.js
    guard-commit.js
    guard-stop.js
    guard-dirty.js
    session-start.js
  tools/
    log.js
```

## 13. 第一版範圍與演進順序

| 版本 | 範圍 | 驗收 |
|---|---|---|
| v0.1 | 低 + 中風險、brownfield、一般模式、reviewer、hooks 擋改檔與 commit、任務檔、接續 | 用 10 個真實任務跑過，記下每個關卡沒擋住的失敗 |
| v0.2 | 高風險：plan-critic、fresh implementer、verifier、瀏覽器驗證 | 再 10 個任務 |
| v0.3 | 無人看管模式與煞車 | 低風險任務全自動跑過 10 次無失控 |
| v0.4 | Greenfield 模式與慣例檔產出 | 開一個新專案走完 |
| v0.5 | 教訓檔與檢討自動化、`/doit status` | 連續用兩週 |

每版只加一層，加完先用再加下一層。

## 14. 未決事項

- Plugin 與指令名稱（暫用 `doit`）。
- 中風險要不要也用 fresh subagent 實作。先不用，看 v0.1 的失敗紀錄再決定。
- 無人看管模式的迭代上限 10 是否合適。先用，記錄實際用到的輪數。
- 教訓檔要不要自動在階段 0 依關鍵字過濾，或全部讀。先全部讀，長了再說。
