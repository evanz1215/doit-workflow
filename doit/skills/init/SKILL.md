---
name: init
description: 設定 doit 工作流在這個專案的行為：完成後要不要 commit、要不要開 PR、中風險要不要派 implementer 實作、implementer 用哪個模型。使用者輸入 /doit:init 時使用。
argument-hint: [commit=on|off] [pr=on|off] [implementer=medium|high] [implementer_model=inherit|fable|opus|sonnet|haiku]
disable-model-invocation: true
---

# doit：專案設定

回報一律繁體中文。參數：$ARGUMENTS

設定存在專案的 `.doit/config.json`，不進 git。沒有設定檔時用預設值，所以不跑這個指令也能用 `/doit:go`。

| 設定 | 預設 | 說明 |
|---|---|---|
| `commit` | on | `on`：中風險以上每步做 `wip:` 檢查點 commit，完成後做交付 commit。`off`：不做任何 commit，變更留在工作目錄 |
| `pr` | off | `on`：完成後 push 分支並開 PR（需要 remote、gh 與 `commit=on`）。`off`：只回報分支名稱，push 與 merge 由使用者自己做 |
| `implementer` | medium | `medium`：中、高風險的實作每步派 `doit:implementer` subagent，主 context 只核對。`high`：只有高風險派，中風險由主 context 自己改 |
| `implementer_model` | inherit | `inherit`：跟主 session 用同一個模型。`fable`／`opus`／`sonnet`／`haiku`：指定 implementer 用的模型 |

主 session 的模型由使用者用 `/model` 決定。`doit:plan-critic`、`doit:verifier`、`doit:reviewer` 一律跟主 session 相同。

## 做法

1. 必須在 git repo 裡。不是就告知並停止。
2. **有參數**（例如 `commit=off`、`pr=on`、`implementer_model=opus`）：直接執行
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --config <參數原樣>
   ```
   失敗時照錯誤訊息告訴使用者，不要自己改參數重試。
3. **沒有參數**：先跑 `node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --config` 印出目前設定，再用 **一次** `AskUserQuestion`（四題）讓使用者點選（每一題目前的值放第一個並標「（目前）」）：
   - 第 1 題 header `commit`：「完成任務時要不要做 commit？目前是 <目前值>。」選項 `on`、`off`。
   - 第 2 題 header `pr`：「完成後要不要 push 並開 PR？目前是 <目前值>。」選項 `on`（註明需 `commit=on`）、`off`。
   - 第 3 題 header `implementer`：「中風險任務的實作要不要派 implementer subagent？目前是 <目前值>。」選項 `medium`、`high`。
   - 第 4 題 header `模型`：「implementer 要用哪個模型？目前是 <目前值>。」第一個選項 `維持目前（<目前值>）`，後三個從 `inherit`、`opus`、`sonnet`、`haiku` 挑不等於目前值的前三個（要 `fable` 由使用者在 Other 輸入）。
   拿到答案後，只把有變動的項目照第 2 步寫入；都沒變就不寫檔直接回報。`commit=off` 且 `pr=on` 時不寫入並請使用者重選。沒有 `AskUserQuestion` 工具（如 headless）時改用文字請使用者回覆。
4. 回報：

```
⚙️ doit 設定

- **commit**：<on／off>（<一句話>）
- **pr**：<on／off>（<一句話>）
- **implementer**：<medium／high>（<一句話>）
- **implementer_model**：<值>（<一句話>）
- **檔案**：.doit/config.json
- **生效**：下一個 /doit:go 任務開始時讀取；進行中的任務在接續（/doit:resume）時重新讀取
```

`pr=on` 時另外檢查一次 `git remote -v` 有沒有 remote，沒有就提醒開 PR 會失敗、完成時只會回報分支。
