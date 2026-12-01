---
name: resume
description: 接續 doit 工作流未完成的任務。使用者輸入 /doit:resume 時使用。
disable-model-invocation: true
---

# doit：接續未完成任務

所有回報一律繁體中文（程式碼與指令除外）。

1. 讀 `${CLAUDE_PLUGIN_ROOT}/skills/go/SKILL.md` 全文（Read 被權限擋下時改用 `node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --ref go`；兩種都讀不到就停下告訴使用者需要的權限，不要憑印象接續）。
2. 執行 `node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --resume-check`，依輸出與 `go/SKILL.md` 的「接續」一節處理：
   - 只有一個其他 session 可接手任務時直接 `log.js --claim <任務檔名>`（回報寫明「已從別的 session 接手，原 session 不再受限」）再重跑 `--resume-check`；多個就列出問使用者；沒有可接續任務時告知可用 `/doit:go <開發指令>`，不要自己開新任務。
   - `--claim` 被拒時把錯誤訊息回報使用者，不改接別的任務。
