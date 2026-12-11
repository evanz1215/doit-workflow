# 合併任務（類型=merge）

`/doit:merge <來源分支>` 開的任務照 `/doit:go` 的 10 階段與 hooks 走，各階段另照這份做。與 go 主流程衝突時以這份為準（分支、wip commit）。

## 硬規則

- **最低中風險**：`--new` 帶 `--set 類型=merge`，等級至少中，一定派 reviewer。
- **不 push、不 abort、不 reset**：沒有使用者明確同意，不做 `git push`、`git merge --abort`、`git reset`、整檔選邊。
- 不刪對方新增的功能，除非使用者明說。檔案裡還有衝突標記就不能 `git add`。
- **合併中不做 wip commit**：會把合併直接收成 wip 訊息的合併 commit（guard-commit 會擋）。四拍的第 4 拍略過，合併 commit 留到階段 8。
- 只用 `git merge --no-commit --no-ff <來源分支>`（hooks 只放行這個形式，而且要實作中）；`-X theirs`、`-s ours`、`--squash`、`git merge --continue` 都會被擋。

## 階段 0 現況

- 判斷三種情況：還沒開始／已在合併中（偵測 MERGE_HEAD：`git rev-parse -q --verify MERGE_HEAD` 成功）／rebase 中（停下問，這份只處理 merge）。已在合併中就接手，不重新合併。
- 掃同層其他 repo 是否也停在合併中，記下來交付時回報。
- 先 `git fetch` 確認來源最新，回報來源分支最新 SHA。
- `## 基準檢查` 記 HEAD、來源、merge-base 三個 SHA；跑合併前基準測試（設逾時，會卡住的測試另記）。

## 階段 1 預演與找風險（不動工作目錄）

- 預演用 `git merge-tree --write-tree HEAD <來源>` 列衝突檔。
- `git log --stat HEAD..<來源>` 找對方重構類 commit：拆檔、搬檔、刪檔、改名。
- 範圍比衝突檔多：
  - 衝突檔每個區塊看 base／ours／theirs 與兩邊 commit 訊息，判斷意圖。
  - 自動合併交集檔（`base..HEAD` 與 `base..來源` 都改過、git 自動合併成功的檔）要查被刪或改名的識別字：兩邊刪掉或改名的都在合併後的程式碼搜一次，包含對方新程式還在用我方已改名的 API。
  - 對方拆檔搬檔要確認我方功能跟著搬，git 不會報衝突。

正例（真實任務）：develop 用不到就刪了 `isLiveGameDesk` 的 import，我方還在用，這行自動合併、沒被標成衝突；搜被刪的識別字才抓到。
反例（同一任務）：只照衝突標記選邊，大廳好路功能整個壞，到跑 `vue-tsc` 才發現。

## A–E 分類

| 類 | 情況 | 解法 |
|---|---|---|
| A | 機械性：兩邊都加 | 全留 |
| B | 一邊重構一邊改行為 | 以重構那邊的結構為底移植行為；至少一個測試證明（拿掉解法測試會失敗） |
| C | 產品行為取捨 | 一定要問 |
| D | 產生出來的檔 | 產生檔用產生器重產，不手解 |
| E | 一邊刪除一邊修改 | 一定要問 |

## 階段 2–4 報告然後停下

- 計畫裡放表格：檔案、我方改了什麼、對方改了什麼、類別、建議解法、理由、會不會改變行為。
- C、E 類在階段 2 用 AskUserQuestion 問，每題寫兩邊的實際行為。
- 「照 develop」指每個衝突區塊以 develop 為主，保留讓程式能編譯能跑的部分。整檔 `--theirs`／`--ours` 要先說後果，並經使用者同意才做。
  - 反例（真實任務）：整檔 `checkout --theirs`，和已自動合併進來的 store、helper 對不上，大廳壞掉；提交的版本還漏了 develop 加的 `voDesks`。
- 一律等批准。

## 階段 5 解

- 階段 5 不另開分支，在目前分支合併：`--set 分支=<目前分支> --set 狀態=實作中 --set "下一步=…"`，之後才執行 `git merge --no-commit --no-ff <來源>`。
- 在真正的工作目錄解；解完一檔就 `git add`。
- 產生檔用產生器重產。
- 合併後必須補的編譯修正可放進合併 commit；和合併無關的修正另外獨立 commit。

## 階段 6 驗證

- 沒有 Unmerged paths（`git diff --name-only --diff-filter=U` 為空）、沒有衝突標記。
- 型別檢查或 build、測試都設逾時。
- 測試失敗對照合併前基準分類：本來就有（合併前 HEAD 或來源分支就失敗）與合併造成，分開記。
- B 類解法至少一個測試證明。

## 階段 7 審查

- 沒有 Unmerged paths 才拍快照（`--snapshot`）：還有未解衝突時 `git stash create` 會失敗。
- 審查看 `git diff AUTO_MERGE`（`--prompt` 會自動附上）：只含解衝突與合併後的修改。
- 給 reviewer 三方版本與使用者的決定，重點是被靜默刪掉的東西、對方新增但被我方蓋掉的功能（如 `voDesks`）。

## 階段 8 合併 commit 與交付

- 交付檢查的計畫外檔案改用 AUTO_MERGE 判：`git diff --stat <起始SHA>` 會混入對方的全部變更，計畫外檔案只看 `git diff --name-only AUTO_MERGE`。
- 狀態「完成」後做合併 commit，合併 commit 訊息寫衝突解法（每個衝突檔一行怎麼解）。
- `commit=off` 時 MERGE_HEAD 留著，交給使用者做合併 commit，交付卡片寫明。
- 交付含手動測試清單，整份交付列：
  - 使用者的每個決定
  - 來源分支帶進來的行為變化與合併造成的變化，分開列
  - 手動測試清單（具體到頁面和操作）
  - 本來就有的測試失敗、沒驗證的項目
  - 其他還停在合併中的 repo
  - 執行環境前提（DB schema、Migration）
