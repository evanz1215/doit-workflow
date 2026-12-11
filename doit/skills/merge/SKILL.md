---
name: merge
description: 用 doit 工作流把另一個分支合併進目前分支：先預演、找出衝突與自動合併的靜默風險、報告停下等批准，再解衝突、驗證、審查，最後做合併 commit 並交付手動測試清單。使用者輸入 /doit:merge 時使用。
argument-hint: <來源分支>
disable-model-invocation: true
---

<!-- 只能由使用者觸發：合併任務會讓 guard-commit 放行 git merge --no-commit --no-ff -->

# doit：合併分支

回報一律繁體中文。來源分支：$ARGUMENTS

1. 讀主流程：`node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --ref go`，照它的 10 階段、hooks、Bash 鐵律與回報格式走。
2. 讀合併規則：`node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --guide merge`，每個階段另照它做。與 go 主流程衝突時以 merging.md 為準（分支、wip commit）。
3. 先 `log.js --show`：已有未完成任務時照 go 的「接續」處理，不另開任務。
4. 沒帶來源分支：`git rev-parse -q --verify MERGE_HEAD` 成功就接手進行中的合併（來源取 MERGE_HEAD 對應的分支或 SHA）；否則停下問要合併哪個分支。
5. 建任務時 `--new` 帶 `--set 類型=merge`：

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --new merge-<來源分支 slug> --set 類型=merge --set "下一步=確認合併現況"
   ```

   slug 用英文小寫與連字號。階段 3 定級時等級至少中（中或高），命中條件寫明「合併分支」；低風險的合併任務不存在，guard-commit 也不會放行它的 `git merge`。
