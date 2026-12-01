'use strict';
// 只讀文件文字的檢查（SKILL.md、references、agents、README、workflow-design.md、版號）與 log.js --help／--ref 的輸出。
// 單檔執行：node doit/test/docs.test.js

const fs = require('fs');
const os = require('os');
const path = require('path');
const { PLUGIN, HOOKS, LOG, check, done, runLog, textCheck } = require('./helpers');

// --help 與 --ref 不需要 git repo，用自己的空暫存目錄當 cwd
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'doit-docs-'));

console.log('\n[2] log.js --help');
const help = runLog(['--help'], tmp);
check('--help 成功且有用法', help.code === 0 && /用法/.test(help.out));
check('--help 列出 plan-critic 與 verifier 標籤', /plan-critic/.test(help.out) && /verifier/.test(help.out));

console.log('\n[4b] agents：三個審查類 subagent 都存在且只讀');
for (const [agent, mustHave] of [['reviewer', '輸出格式'], ['plan-critic', '需求覆蓋'], ['verifier', '邊界輸入']]) {
  const p = path.join(PLUGIN, 'agents', `${agent}.md`);
  const exists = fs.existsSync(p);
  check(`agents/${agent}.md 存在`, exists);
  if (!exists) continue;
  const text = fs.readFileSync(p, 'utf8');
  const fm = text.match(/^---\n([\s\S]*?)\n---/);
  const nameLine = fm && fm[1].match(/^name:\s*(.+)$/m);
  const toolsLine = fm && fm[1].match(/^tools:\s*(.+)$/m);
  check(`${agent} frontmatter name 一致`, nameLine && nameLine[1].trim() === agent);
  check(`${agent} 工具不含 Edit/Write`, toolsLine && !/\b(Edit|Write|MultiEdit|NotebookEdit)\b/.test(toolsLine[1]));
  check(`${agent} 內容含「${mustHave}」`, text.includes(mustHave));
}
const implText = fs.readFileSync(path.join(PLUGIN, 'agents', 'implementer.md'), 'utf8');
const implFm = (implText.match(/^---\n([\s\S]*?)\n---/) || [])[1] || '';
check('implementer frontmatter name 一致', /^name:\s*implementer\s*$/m.test(implFm));
check('implementer 工具含 Edit、Write、Bash', ['Edit', 'Write', 'Bash'].every((t) => new RegExp(`^tools:.*\\b${t}\\b`, 'm').test(implFm)));
check('implementer 寫明不 commit、不碰 .doit/、有輸出格式', /不做任何 `git commit`/.test(implText) && /不讀寫 `\.doit\/`/.test(implText) && implText.includes('輸出格式'));
const skillText = fs.readFileSync(path.join(PLUGIN, 'skills', 'go', 'SKILL.md'), 'utf8');
for (const sk of ['go', 'ask', 'plan', 'init', 'resume', 'status', 'abort']) {
  const p = path.join(PLUGIN, 'skills', sk, 'SKILL.md');
  const t = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  check(`skills/${sk}/SKILL.md 存在且 name 一致`, new RegExp(`^---\\n[\\s\\S]*?^name:\\s*${sk}\\s*$`, 'm').test(t));
  if (sk !== 'go') check(`${sk} 只能由使用者觸發`, /^disable-model-invocation:\s*true\s*$/m.test(t));
}
const STAGE_EMOJI = ['🧰', '🔍', '❓', '📝', '✋', '🔨', '🧪', '👀', '📦', '💡'];
check('SKILL.md 有「階段回報」模板與十個階段的 emoji', /## 階段回報/.test(skillText) && STAGE_EMOJI.every((e) => skillText.includes(e)));
STAGE_EMOJI.forEach((e, n) => {
  const sec = (skillText.split(new RegExp(`^## 階段 ${n}：`, 'm'))[1] || '').split(/^## /m)[0];
  check(`階段 ${n} 段落有回報指示且用該階段的 emoji`, /^- \*\*(每步)?回報\*\*：/m.test(sec) && (sec.includes(`- ${e} **`) || sec.includes(`### ${e} `)));
});
check('階段回報分一行回報與卡片，不再用 Step N 與五欄模板', /^### 一行回報$/m.test(skillText) && /^### 卡片$/m.test(skillText) && !/Step \d/.test(skillText) && !/五欄/.test(skillText) && !/進度 \{已完成的階段數\}／10：✅/.test(skillText));
const stage8 = (skillText.split(/^## 階段 8：/m)[1] || '').split(/^## /m)[0];
const stage9 = (skillText.split(/^## 階段 9：/m)[1] || '').split(/^## /m)[0];
check('交付卡片是最後一則訊息，檢討併在卡片最後一行；先檢討再輸出卡片', /\*\*整個任務的最後一則訊息\*\*/.test(skillText) && /交付卡片之後不再輸出任何總結或補充文字/.test(skillText) && /先不要輸出交付卡片/.test(stage8) && /放在階段 8 交付卡片的最後一行/.test(stage9));
check('進度列說明等批准是 4／10', /等批准時前置、探索、釐清、計畫做完是 4／10/.test(skillText));
check('還沒解決的問題不能用一行回報；空欄位不寫「無」', /\*\*還沒解決的問題不能用一行回報\*\*/.test(skillText) && /沒有內容的欄位整行不寫/.test(skillText));
check('SKILL.md 階段 0 讀設定，階段 8 依 commit／pr 設定交付', /log\.js" --config/.test(skillText) && /\*\*`commit=off`\*\*/.test(skillText) && /`pr=off`（預設）/.test(skillText) && !/有 CI 設定（`\.github/.test(skillText));
check('回報要輸出給使用者、headless 也要、先回報再動下一階段', /不能只寫在思考裡/.test(skillText) && /headless（`claude -p`）也一樣要回報/.test(skillText) && /\*\*先回報，再動下一個階段\*\*/.test(skillText));
check('卡片有進度列（N／10 加下一站）', /進度 \{已完成的階段數\}／10 · 下一站/.test(skillText));
check('實作每步回報要直接寫驗證結果', /不要寫「見下一份回報」/.test(skillText));
check('跳過的階段也回報一行，完成門檻歸階段 8', /⏭ 低風險，跳過/.test(skillText) && /完成門檻檢查是階段 8 的事/.test(skillText));
check('交付回報每條驗收標準一行', /\*\*每條驗收標準一行\*\*/.test(skillText));
const reviewText = fs.readFileSync(path.join(PLUGIN, 'skills', 'go', 'references', 'review.md'), 'utf8');
check('審查意見分級規則：blocker 必須修、major 可不採納但要列進回報', /## 意見分級怎麼處理/.test(reviewText) && /\*\*必須修\*\*，沒有例外/.test(reviewText) && /\*\*預設要修\*\*/.test(reviewText) && !/blocker \/ major 必須/.test(reviewText + skillText));
check('步驟數規則涵蓋低風險 1 步', /低風險的單檔改動可以只有 1 步/.test(skillText) && !/2–5 步/.test(skillText));
check('檢討規則涵蓋高風險（SKILL 與 retro 一致）', /中風險與高風險每次做/.test(skillText) && /中風險與高風險：每次任務完成或中止後/.test(fs.readFileSync(path.join(PLUGIN, 'skills', 'go', 'references', 'retro.md'), 'utf8')));
check('舊的「回報格式」小節已移除', !/^## 回報格式/m.test(skillText));
for (const agent of ['plan-critic', 'implementer', 'verifier', 'reviewer']) {
  check(`${agent} 規定 Bash 一次一條指令`, /Bash 一次呼叫只跑一條指令/.test(fs.readFileSync(path.join(PLUGIN, 'agents', `${agent}.md`), 'utf8')));
}
check('review.md 規定重審開新的前景呼叫、不用 SendMessage', /不用 SendMessage/.test(fs.readFileSync(path.join(PLUGIN, 'skills', 'go', 'references', 'review.md'), 'utf8')));
const askText = fs.readFileSync(path.join(PLUGIN, 'skills', 'ask', 'SKILL.md'), 'utf8');
check('ask 規定只讀、不建任務、有回答格式', /不改任何檔案/.test(askText) && /不建立 doit 任務/.test(askText) && /### 💬 doit:ask/.test(askText));
check('ask 固定欄位只有依據與不確定的地方，其餘適用時才出現', /\*\*只在適用時出現\*\*/.test(askText) && /- \*\*依據\*\*/.test(askText) && /- \*\*不確定的地方\*\*/.test(askText) && /順帶發現/.test(askText));
const qaText = fs.readFileSync(path.join(PLUGIN, 'skills', 'qa', 'SKILL.md'), 'utf8');
check('qa 規定只診斷不修改、不建任務、重現三種結果、交接 /doit:go', /不改專案檔案/.test(qaText) && /不建立 doit 任務/.test(qaText) && ['已重現', '未重現', '無法實跑'].every((s) => qaText.includes(`**${s}**`)) && /### 🐞 doit:qa/.test(qaText) && /`\/doit:go 修正 /.test(qaText));
check('qa 的驗證方法有回歸測試、QA 重測步驟、周邊回歸', ['回歸測試', 'QA 重測步驟', '周邊回歸'].every((s) => qaText.includes(`**${s}**`)));
const explainText = fs.readFileSync(path.join(PLUGIN, 'skills', 'explain', 'SKILL.md'), 'utf8');
check('explain 只讀、用 --new-report 建檔、不建任務', /只讀不改/.test(explainText) && /--new-report/.test(explainText) && /不建立 doit 任務/.test(explainText) && /disable-model-invocation: true/.test(explainText));
const retroText = fs.readFileSync(path.join(PLUGIN, 'skills', 'retro', 'SKILL.md'), 'utf8');
check('retro 跨任務：用 --timing --all 與 --lessons、教訓先問再寫、可指定單一任務', /--timing --all/.test(retroText) && /--lessons/.test(retroText) && /教訓檔先問再寫/.test(retroText) && /references\/retro\.md/.test(retroText) && /disable-model-invocation: true/.test(retroText));
const statusText = fs.readFileSync(path.join(PLUGIN, 'skills', 'status', 'SKILL.md'), 'utf8');
check('status 列出未完成計畫檔的任務進度與下一個可做的任務，沒有進行中任務時也列', /計畫檔進度/.test(statusText) && /下一個可做/.test(statusText) && /跳到第 5 步/.test(statusText));
const archiveLines = [path.join(PLUGIN, '..', 'README.md'), path.join(PLUGIN, 'README.md'), path.join(PLUGIN, 'skills', 'retro', 'SKILL.md'), path.join(PLUGIN, 'skills', 'qa', 'SKILL.md')]
  .map((f) => fs.readFileSync(f, 'utf8').split(/\r?\n/).filter((l) => l.includes('.doit/archive/')));
check('四份文件提到 .doit/archive/ 的行都寫明使用者手動搬入、doit 不會自動寫入', archiveLines.every((ls) => ls.length > 0 && ls.every((l) => l.includes('手動') && l.includes('不會自動寫入'))), JSON.stringify(archiveLines));
const rootReadmeLines = fs.readFileSync(path.join(PLUGIN, '..', 'README.md'), 'utf8').split(/\r?\n/);
const rule1Line = skillText.split(/\r?\n/).find((l) => l.startsWith('1. **未批准不動手**')) || '';
const stopLine = rootReadmeLines.find((l) => l.includes('hooks/guard-stop.js')) || '';
const editLine = rootReadmeLines.find((l) => l.includes('hooks/guard-edit.js')) || '';
check('文件寫到新 hook 行為：硬規則 1 實作中之前主目錄與 worktree 都擋、README guard-stop 只看自己 session 的任務、guard-edit 只管擁有任務的 session',
  rule1Line.includes('任務狀態在「實作中」之前，Edit/Write 主目錄的檔與任務 worktree 裡的檔都會被 hook 擋下') && rule1Line.includes('--set 狀態=實作中') && !rule1Line.includes('開分支')
  && stopLine.includes('只看這個 session 自己的任務') && stopLine.includes('寫入類 log.js') && stopLine.includes('--set')
  && editLine.includes('計畫未批准不得改主目錄與任務 worktree 的檔') && editLine.includes('實作中只能改任務的 worktree') && editLine.includes('只管擁有任務的 session') && !editLine.includes('未開分支'),
  JSON.stringify([rule1Line, stopLine, editLine]));
check('單一任務檢討也看 --timing 的耗時與審查輪數', /--timing/.test(fs.readFileSync(path.join(PLUGIN, 'skills', 'go', 'references', 'retro.md'), 'utf8')));
check('go 階段 0 讀 /doit:explain 的報告並檢查基準 SHA 後的變更', /指令提到分析報告/.test(skillText) && /基準 SHA/.test(skillText));
const planText = fs.readFileSync(path.join(PLUGIN, 'skills', 'plan', 'SKILL.md'), 'utf8');
check('plan 規定只規劃不實作、用 --new-plan 建檔、指令帶計畫檔路徑', /不改專案檔案/.test(planText) && /不建立 doit 任務/.test(planText) && /--new-plan/.test(planText) && /\/doit:go 依 \.doit\/plans\//.test(planText));
check('plan 的回報分一行回報與卡片，卡片有 N／7 進度列', /\*\*一行回報\*\*/.test(planText) && /\*\*卡片\*\*/.test(planText) && /進度 \{已完成的階段數\}／7 · 下一站/.test(planText) && !/進度清單/.test(planText));
check('go 認得計畫檔：階段 0 讀它、完成時更新任務狀態', /指令提到計畫檔/.test(skillText) && /任務來自計畫檔時/.test(skillText));
const planFmt = fs.readFileSync(path.join(PLUGIN, 'skills', 'go', 'references', 'plan-format.md'), 'utf8');
check('計畫格式有「需要你決定」與假設查證狀態', /### 需要你決定/.test(planFmt) && /已查證：/.test(planFmt) && /未查證：/.test(planFmt));
check('行為類驗收標準要寫代表性輸入與預期值，plan-critic 會檢查', /行為類的標準要寫出代表性輸入與預期值/.test(planFmt) && /代表性輸入與預期值/.test(fs.readFileSync(path.join(PLUGIN, 'agents', 'plan-critic.md'), 'utf8')));
check('plan-critic 會查證假設', /\*\*假設查證\*\*/.test(fs.readFileSync(path.join(PLUGIN, 'agents', 'plan-critic.md'), 'utf8')));
check('init 沒參數時用 AskUserQuestion 讓使用者點選', /AskUserQuestion/.test(fs.readFileSync(path.join(PLUGIN, 'skills', 'init', 'SKILL.md'), 'utf8')));
check('resume 指向 go 的主流程', fs.readFileSync(path.join(PLUGIN, 'skills', 'resume', 'SKILL.md'), 'utf8').includes('skills/go/SKILL.md'));
check('沒有殘留的 /doit:doit', !/\/doit:doit/.test(skillText + fs.readFileSync(path.join(HOOKS, 'session-start.js'), 'utf8')));
check('SKILL.md 階段 5 派 doit:implementer，不再說尚未實作', /doit:implementer/.test(skillText) && !/implementer」?尚未實作/.test(skillText));
const implRef = fs.readFileSync(path.join(PLUGIN, 'skills', 'go', 'references', 'implement.md'), 'utf8');
check('階段 5 依 implementer 設定決定中風險派不派，並帶 implementer_model', /`implementer=medium`（預設）/.test(skillText) && /`implementer=high`/.test(skillText) && /implementer_model/.test(skillText) && /implementer_model/.test(implRef) && !/只有\*\*高風險\*\*任務用/.test(implRef));
const initText = fs.readFileSync(path.join(PLUGIN, 'skills', 'init', 'SKILL.md'), 'utf8');
check('init 列出 implementer 與 implementer_model 兩個設定', /^\| `implementer` \|/m.test(initText) && /^\| `implementer_model` \|/m.test(initText) && /^argument-hint:.*implementer_model=/m.test(initText));
const initAsk = ['第 1 題 header `worktree`', '第 2 題 header `commit`', '第 3 題 header `pr`', '第 4 題 header `implementer`', '**第二次呼叫，一題**', 'header `模型`', '`維持目前（<目前值>）`'].map((s) => initText.indexOf(s));
check('init 第一輪依序問 worktree、commit、pr、implementer，第二輪只問模型且可維持目前', initAsk.every((i, n) => i >= 0 && (n === 0 || i > initAsk[n - 1])), JSON.stringify(initAsk));
check('派 subagent 前要輸出派工通知，description 要寫具體；implement.md 與 review.md 都指回這條', /\*\*派 subagent 前先輸出派工通知\*\*/.test(skillText) && /- 🤖 \*\*派 doit:implementer\*\*/.test(skillText) && /`description` 參數/.test(skillText) && /派工通知/.test(implRef) && /派工通知/.test(reviewText));
check('SKILL.md 提到 doit:plan-critic 與 doit:verifier', /doit:plan-critic/.test(skillText) && /doit:verifier/.test(skillText));
check('SKILL.md 不再說高風險關卡尚未實作', !/高風險專屬關卡（plan-critic/.test(skillText));
for (const ref of ['tiering', 'plan-format', 'implement', 'review', 'retro', 'ui-verify']) {
  check(`references/${ref}.md 存在且 SKILL.md 有引用`, fs.existsSync(path.join(PLUGIN, 'skills', 'go', 'references', `${ref}.md`)) && skillText.includes(`references/${ref}.md`));
}
textCheck('tiering.md 中風險只數會影響執行行為的檔案，純文件與測試不計入，低風險附改碼＋補測試＋README 的例子', fs.readFileSync(path.join(PLUGIN, 'skills', 'go', 'references', 'tiering.md'), 'utf8'),
  ['改動兩個以上**會影響執行行為的檔案**', '會被程式或 agent 解析執行的 skill／agent／hook／prompt', '純文件（README、說明文字、註解）與只新增或修改測試的檔案不計入檔案數', '改 1 個沒有其他呼叫者的程式碼檔＋補測試＋更新 README → 低'], ['改動跨兩個以上檔案', '- 單檔、']);
textCheck('plan-format：fix 任務重現 bug 的那一步驗證要有紅燈與綠燈兩段，探索時已重現附輸出也算', planFmt,
  ['類型 fix 的任務，重現 bug 的那一步（不限第一步；含修審查指出的行為缺陷時）', '修改前重現測試失敗（紅燈）與修改後通過（綠燈）', '寫明在哪裡重現並附輸出也算紅燈']);
textCheck('implementer「做法」：修 bug 先寫重現測試跑出失敗再改實作，回報驗證欄附紅燈與綠燈', (implText.split(/^## 做法$/m)[1] || '').split(/^## /m)[0],
  ['修 bug 或修審查指出的行為缺陷時', '先寫（或調整）重現問題的測試、實際跑出失敗，再改實作跑出通過', '回報的「驗證」欄附紅燈與綠燈兩段關鍵輸出']);
textCheck('implement.md「核對」：修 bug 步驟看紅燈輸出對得上 bug、斷言有效、自己重跑綠燈，不要求還原程式碼重跑紅燈', (implRef.split(/^## 核對/m)[1] || '').split(/^## /m)[0],
  ['修 bug 的步驟另外看回報裡的紅燈', '失敗輸出對得上這個 bug', '新測試的斷言有效', '綠燈以第 2 件你自己重跑的為準', '不要求還原程式碼去重跑紅燈']);
check('plan-format 步驟表有「依賴」欄，寫明同批條件與舊任務一律依序', planFmt.includes('| 步 | 做什麼 | 改哪些檔案 | 依賴 | 這一步的驗證 | 對應標準 |') && /^- \*\*依賴\*\*：/m.test(planFmt) && planFmt.includes('兩兩沒有交集') && planFmt.includes('沒有「依賴」欄（舊任務）時一律當成依序'));
const implResume = (implRef.split(/^## 接續/m)[1] || '').split(/^## /m)[0];
check('implement.md 有「平行派工」一節：同一則訊息派、依編號核對、合併驗證、只 add 該步檔案、單獨重派、接續；不再寫「不平行」', /^## 平行派工$/m.test(implRef) && ['**同一則訊息**', '依步驟編號逐一', '平行批次合併驗證', '只 `git -C <worktree> add` 這一步清單內的檔案', '**單獨**重派'].every((s) => implRef.includes(s)) && implResume.includes('中斷在平行批次中') && !implRef.includes('不平行'));
check('SKILL.md 階段 3、5 寫明依賴欄與平行例外，plan-critic 檢查依賴欄', !skillText.includes('一次只派一個') && skillText.includes('平行派工的同批步驟由 implementer 同時做第 1、2 拍') && skillText.includes('每步填「依賴」欄') && fs.readFileSync(path.join(PLUGIN, 'agents', 'plan-critic.md'), 'utf8').includes('「**依賴**」欄有沒有漏寫'));
check('implementer 平行時不碰別步檔案，清單外原因回報受阻', implText.includes('同批其他步驟的檔案會在你工作時被修改') && implText.includes('回報「受阻」並寫明是哪個檔案'));
const untrackedReviewer = fs.readFileSync(path.join(PLUGIN, 'agents', 'reviewer.md'), 'utf8');
check('審查模板與 reviewer／verifier 列出未追蹤新檔', reviewText.split('status --porcelain --untracked-files=all').length - 1 >= 2 && reviewText.includes('### 這次修正動到的未追蹤檔') && untrackedReviewer.includes('untracked-files=all') && untrackedReviewer.includes('在 diff 或未追蹤新檔裡找得到') && untrackedReviewer.includes('這次修正動到的未追蹤檔') && fs.readFileSync(path.join(PLUGIN, 'agents', 'verifier.md'), 'utf8').includes('untracked-files=all') && skillText.includes('列出未追蹤新檔'));
const abortText = fs.readFileSync(path.join(PLUGIN, 'skills', 'abort', 'SKILL.md'), 'utf8');
check('abort 同步計畫檔：讀來源行、進行中才改中止並寫變更紀錄、沒有來源行不動', ['來源：<計畫檔路徑> T<N>', '「進行中」：用 Edit 把它改成「中止」', '## 變更紀錄', '不動任何計畫檔'].every((s) => abortText.includes(s)));
check('status 依賴中止任務標已中止、不算可做；plan 狀態值含中止', statusText.includes('依賴 T4 已中止') && statusText.includes('依賴裡有「中止」任務的不算可做') && planText.includes('待開始／進行中／完成／中止'));
check('go 階段 8：每列都完成或中止才把計畫頂端改完成，有中止寫計畫結束，不再寫「所有任務都完成時」', skillText.includes('任務清單每一列的狀態都是「完成」或「中止」時，把計畫檔頂端的狀態也改成「完成」') && skillText.includes('計畫結束：T<N>、T<M> 中止') && !skillText.includes('所有任務都完成時'));
check('go 階段 0：頂端是草稿、已確認或完成都改回進行中', skillText.includes('頂端狀態是「草稿」「已確認」或「完成」的也改成「進行中」'));
check('abort 收尾計畫頂端並在回報提到頂端；plan 說明完成的頂端會被 go 改回進行中', ['每一列都是「完成」或「中止」', '計畫結束：T<N>、T<M> 中止', '頂端有沒有改成「完成」'].every((s) => abortText.includes(s)) && planText.includes('頂端已是「完成」時，`/doit:go` 開始那個任務時會把頂端改回「進行中」'));
const commitFail = (skillText.split('**交付 commit 失敗**')[1] || '').split('**`commit=off`**')[0];
check('階段 8 有交付 commit 失敗：改回待審查、修原因、重查門檻、改回完成再 commit、修不了停在待審查', ['`--set 狀態=待審查 --set "下一步=修交付 commit 失敗：<原因>"`', 'pre-commit 自動改了檔案時，重跑受影響步驟的驗證', '重新檢查完成門檻', '`--set 狀態=完成 --set "下一步=無（已完成）"`，**另一次呼叫**再做交付 commit', '修不了就停在「待審查」'].every((s) => commitFail.includes(s)));
const planItem = (skillText.split('- **指令提到計畫檔**')[1] || '').split('- **指令提到分析報告**')[0];
const reportItem = (skillText.split('- **指令提到分析報告**')[1] || '').split('- 建立任務檔')[0];
check('階段 0：未查證假設那條在計畫檔條目下，不在分析報告條目下', planItem.includes('計畫檔裡標「未查證」的假設') && reportItem !== '' && !reportItem.includes('計畫檔裡標「未查證」的假設'));

console.log('\n[4c] --ref：Read 被權限擋下時仍讀得到參考檔');
const refList = runLog(['--ref'], tmp);
check('--ref 不給名稱會列出可用名稱', refList.code === 0 && ['tiering', 'plan-format', 'implement', 'review', 'ui-verify', 'retro', 'go', 'status', 'abort'].every((n) => refList.out.includes(n)), refList.out + refList.err);
for (const ref of ['tiering', 'plan-format', 'implement', 'review', 'retro', 'ui-verify']) {
  const r = runLog(['--ref', ref], tmp);
  check(`--ref ${ref} 印出參考檔全文`, r.code === 0 && r.out === fs.readFileSync(path.join(PLUGIN, 'skills', 'go', 'references', `${ref}.md`), 'utf8'), r.err);
}
const refGo = runLog(['--ref', 'go'], tmp);
check('--ref go 印出主流程 SKILL.md 全文', refGo.code === 0 && refGo.out === skillText, refGo.err);
const refBad = runLog(['--ref', '../../README'], tmp);
check('--ref 不接受表外的名稱（路徑穿越被拒，錯誤訊息列出可用名稱）', refBad.code !== 0 && /可用名稱/.test(refBad.err) && !refBad.out);
const noRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'doit-noref-'));
const refNoRepo = runLog(['--ref', 'review'], noRepo);
check('--ref 不需要在 git repo 裡', refNoRepo.code === 0 && /## 完成門檻/.test(refNoRepo.out), refNoRepo.err);
fs.rmSync(noRepo, { recursive: true, force: true });
check('--help 有 --ref 的說明', /--ref \[名稱\]/.test(help.out));
check('SKILL.md 規定參考檔讀不到先用 --ref，再不行就停下', /log\.js" --ref <名稱>/.test(skillText) && /兩種方式都讀不到就停下/.test(skillText) && /不得憑印象/.test(skillText));
check('resume 與 plan 也有 --ref 的退路', /--ref go/.test(fs.readFileSync(path.join(PLUGIN, 'skills', 'resume', 'SKILL.md'), 'utf8')) && /--ref tiering/.test(planText));

console.log('\n[4d] 審查獨立性：prompt 不給任務檔路徑、審查 agent 不讀 .doit');
for (const agent of ['plan-critic', 'verifier', 'reviewer']) {
  const t = fs.readFileSync(path.join(PLUGIN, 'agents', `${agent}.md`), 'utf8');
  check(`${agent} 規定不讀 .doit/，缺內容時回報「prompt 缺」`, /\*\*不讀 `\.doit\/` 下的任何檔案\*\*/.test(t) && /prompt 缺：/.test(t));
}
check('review.md 規定審查 prompt 貼內容、不給任務檔路徑', /不給任務檔路徑/.test(reviewText) && /貼內容，不是給路徑/.test(reviewText) && !/<任務檔裡 ## 計畫 vN 的全文/.test(reviewText));
check('review.md 重審時貼修改後的計畫全文', /修改後的計畫全文/.test(reviewText) && !/附修改後的那幾節全文/.test(reviewText));
check('SKILL.md 階段 3 與階段 7 都寫明內容貼進 prompt', /貼進 prompt/.test(skillText) && /三種審查的 prompt 都把內容貼進去，不給任務檔路徑/.test(skillText));

console.log('\n[4e] verifier 通過但有 major、已定的決定、高風險審查修正');
const parallelSec = (reviewText.split(/^## 高風險：平行派 verifier 與 reviewer$/m)[1] || '').split(/^## /m)[0];
textCheck('review.md：verifier「通過但有 major」併進平行節的統一重審規則，不留專門規則', parallelSec,
  ['verifier 結論「通過」但有要修的 major 也一樣', '修正動到測試以外的檔案就**兩邊一起重審**', '只動測試檔就不重審，由主流程重跑受影響的驗證並記 `[證據 標準N]`']);
check('review.md 不再有 verifier 通過但有 major 的專門規則', !reviewText.includes('**結論「通過」但有要修的 major**') && !reviewText.includes('重送 verifier'));
check('SKILL.md 不再有 verifier 通過但有 major 的串行重送規則，改指向 review.md 平行節', !skillText.includes('結論「通過」但有要修的 major') && skillText.includes('`references/review.md`「高風險：平行派 verifier 與 reviewer」'));
check('verifier 與 reviewer 的 prompt 模板都有「已定的決定」', (reviewText.match(/^## 已定的決定$/gm) || []).length === 2);
check('implementer 的 prompt 模板有「已定的決定」', /^## 已定的決定$/m.test(implRef));
for (const agent of ['verifier', 'reviewer', 'implementer']) {
  check(`${agent} 的收件清單有「已定的決定」`, /^- 已定的決定/m.test(fs.readFileSync(path.join(PLUGIN, 'agents', `${agent}.md`), 'utf8')));
}
check('verifier 會核對已定的決定', /假設與已定的決定核對/.test(fs.readFileSync(path.join(PLUGIN, 'agents', 'verifier.md'), 'utf8')));
check('SKILL.md 階段 4 記下已定的決定、處理改選另一個選擇', /\[紀錄\] 已定的決定：/.test(skillText) && /使用者改選「另一個選擇」/.test(skillText));
const fixSec = (implRef.split(/^## 審查後的修正/m)[1] || '').split(/^## /m)[0];
check('implement.md 有「審查後的修正」一節：派新的 implementer、不做 wip commit', /派一個新的 implementer，主流程不自己改/.test(fixSec) && /不做 wip commit/.test(fixSec) && /失敗計數另起/.test(fixSec));
check('SKILL.md 與 review.md 都指向「審查後的修正」', /實作時派 implementer 的任務，審查修正也派新的 implementer/.test(skillText) && /`implement\.md`「審查後的修正」/.test(reviewText));
check('implement.md 的每步回報改用階段回報格式', !/用 3 行/.test(implRef) && /依 SKILL\.md「階段回報」的格式回報這一步/.test(implRef));

console.log('\n[4e2] 重審條件、重審模板、minor 預設記下');
check('review.md 重審條件：修了 blocker／major 且動到測試以外才重審，否則主流程重跑驗證記證據', reviewText.includes('只有修了 blocker 或 major，而且修正動到測試以外的檔案，才重送審查者') && reviewText.includes('只修 minor、或修正只動測試檔時，不重派審查者，由主流程重跑受影響步驟的驗證並記 `[證據 標準N]`'));
const reReviewTpl = (reviewText.split(/^## 重審$/m)[1] || '').split('```')[0];
check('review.md 有重審 reviewer 模板：上一輪意見原文標來源、修正前快照之後的 diff、不附處理說明', reReviewTpl.includes('### 上一輪要修的意見') && reReviewTpl.includes('每條開頭註明來源：[verifier] 或 [reviewer]；只貼意見原文，不附推理、結論與處理說明') && reReviewTpl.includes('只看這次修正：git -C <專案路徑> diff <快照 sha>') && !reReviewTpl.includes('<上次審查 sha>') && reviewText.includes('**不附你的處理說明、不附上一輪的結論與其他意見。**'));
textCheck('review.md 平行派發：同一則訊息各一個前景呼叫、各一行派工通知、兩邊都回來才處理', parallelSec,
  ['同一則訊息裡各一個前景 Agent 呼叫', '呼叫前各輸出一行派工通知', '兩邊都回來才處理結果', '同一處問題只修一次', '`[紀錄] 已修正 verifier <等級>：…` 與 `[紀錄] 已修正 reviewer <等級>：…`', '兩邊都沒有要修的 blocker／major → 進階段 8', '不論只有 verifier、只有 reviewer 或兩邊都有']);
textCheck('review.md 輪數：修正輪數最多兩輪、另一邊觸發的重審不另算、兩輪後停下', parallelSec,
  ['修正輪數最多兩輪', '一輪＝一批修正加隨後的重審，因另一邊修正而觸發的重審不另算', '`--set 狀態=待使用者 --set "下一步=使用者決定如何處理審查意見"` 停下']);
textCheck('review.md 修正前快照：每一批第一次派修正前拍一次、stash create 空輸出改 rev-parse HEAD、紀錄行、兩種 commit 設定都只看修正、找不到改全量', parallelSec,
  ['每一批修正在第一次派修正 implementer 前拍一次', '同一批之後的派工不再拍', '`git -C <worktree 絕對路徑> stash create`', '空輸出（沒有未 commit 的變更）時改跑 `git -C <worktree 絕對路徑> rev-parse HEAD`', '`[紀錄] 修正前快照 <sha>：這批要修 <每條意見的摘要，來源標記>；未追蹤：<清單或無>`', '未追蹤清單是快照當下 `git -C <worktree 絕對路徑> status --porcelain --untracked-files=all` 裡 `??` 開頭的檔案', '`commit=on` 與 `commit=off` 都只看到這次修正', 'cat-file -e <sha>` 失敗）時改用 `git -C <專案路徑> diff <起始SHA>` 全量'],
  ['記一行 `[紀錄] 修正前快照 <sha>`。']);
textCheck('review.md 中斷後接續：三個時間點、不用 SKILL.md 與 implement.md 以 git status 對照紀錄的判斷、只重派、不走 implement.md 未 commit 檔案的接續規則', parallelSec,
  ['依任務檔紀錄的順序看三個時間點；不用 SKILL.md「接續」與 `implement.md`「接續」以 `git status` 對照紀錄的判斷', '某個審查者在任務裡還沒有任何結論行 → 只重派它', '`implement.md`「核對」三件事', '不走 `implement.md`「接續」以未 commit 檔案判斷的規則'],
  ['不看 `git status`', '為空 → 修正還沒開始，重新派修正']);
textCheck('review.md 中斷後接續時間點 2：不先用 git 判斷、直接核對、快照 diff 為空且無新未追蹤檔不計失敗、範圍含未追蹤檔', parallelSec,
  ['最新一行 `[紀錄] 修正前快照 <sha>` 列的這批意見裡，有還沒對應 `[紀錄] 已修正` 行的', '不先用 git 判斷修正開始了沒，直接對這些意見做', '跑意見的重現指令與所屬步驟的驗證，通過就記已修正行；不通過就照「沒過的處理」派修正', '快照 diff 為空、而且沒有快照紀錄行沒列到的未追蹤檔時，修正其實還沒開始，這次不計入失敗次數', '範圍核對看 `git -C <worktree 絕對路徑> diff --name-only <快照 sha>` 的檔案，加上 `git -C <worktree 絕對路徑> status --porcelain --untracked-files=all` 裡快照紀錄行沒列到的未追蹤檔']);
textCheck('review.md 中斷後接續時間點 3：先確認整批已修正、依重審紀錄行判斷', parallelSec,
  ['先確認快照紀錄行列的每條意見都有對應的 `[紀錄] 已修正` 行，缺的回到第 2 點處理剩下的', '`[紀錄] 不重審：只動測試檔` → 主流程重跑受影響的驗證，記 `[證據 標準N]`', '`[紀錄] 重審：…` → 這行之後哪個審查者還沒有新的結論行，就只重派它的重審', '兩種都還沒記 → 現在依修正動到的檔案']);
textCheck('review.md 重審紀錄行與另一邊意見未修掉記成自己的意見行', parallelSec,
  ['`[紀錄] 重審：verifier、reviewer`（中風險 `[紀錄] 重審：reviewer`），或 `[紀錄] 不重審：只動測試檔`', '主流程把它記成這位審查者自己的意見行 `[審查 <這位審查者>] [<原等級>] <意見摘要>（原由 <另一位> 提出）→ 要修`']);
textCheck('SKILL.md 接續：待審查且有修正前快照時照 review.md 判斷', (skillText.split(/^## 接續$/m)[1] || '').split(/^## /m)[0],
  ['**狀態「待審查」且任務檔有 `[紀錄] 修正前快照` 行**：照 `references/review.md`「中斷後接續」判斷，不用這裡以 `git status` 對照紀錄的規則']);
const vReTpl = (reviewText.split(/^## 變更（重審 verifier）$/m)[1] || '').split('```')[0];
textCheck('review.md 重審 verifier prompt：快照 diff、只重跑由主流程依對應標準與重現輸入決定、意見標來源、附未追蹤檔', vReTpl,
  ['只看這次修正：git -C <專案路徑> diff <快照 sha>', '只重跑：<主流程決定：意見有重現指令或輸入的逐條列出，再加上這批修正動到的檔案所屬步驟在實作步驟表「對應標準」欄的標準編號>', '### 上一輪要修的意見', '每條開頭註明來源：[verifier] 或 [reviewer]', '### 這次修正動到的未追蹤檔']);
textCheck('review.md 不再寫 verifier 在 reviewer 之前', reviewText, ['## 呼叫 verifier（高風險，階段 7）'], ['在 reviewer 之前', '才呼叫 reviewer']);
const reviewerText = fs.readFileSync(path.join(PLUGIN, 'agents', 'reviewer.md'), 'utf8');
const reMode = (reviewerText.split(/^## 重審模式$/m)[1] || '').split(/^## /m)[0];
check('reviewer 有重審模式：只查上一輪意見與新 blocker／major，新 minor 不觸發下一輪，輸出有上一輪意見行', reMode.includes('逐條確認「上一輪要修的意見」是否真的修掉') && reMode.includes('有沒有引入新的 blocker 或 major') && reMode.includes('（重審，不觸發下一輪）') && /^上一輪意見：.*已修掉／未修掉/m.test(reviewerText));
textCheck('reviewer 上一輪意見含另一位審查者並標來源', reviewerText,
  ['包含另一位審查者（[verifier]）的意見，每條標來源', '上一輪意見：<重審時每條寫 [verifier|reviewer] 已修掉／未修掉']);
const minorRow = (reviewText.match(/^\| minor \|.*$/m) || [''])[0];
check('分級表 minor 列：verifier／reviewer 預設記下列進交付回報、與 blocker／major 同一批修、plan-critic 照舊', minorRow.includes('verifier／reviewer 的 minor **預設記下**') && minorRow.includes('列進交付回報') && minorRow.includes('跟要修的 blocker／major 同一批修，不單獨為 minor 開一輪') && minorRow.includes('重審（第 2 輪起）回來的 minor 一律記下') && minorRow.includes('plan-critic 的 minor 照舊可直接改進計畫') && !/minor 可修可記/.test(reviewText));
check('SKILL.md 交付回報逐條列出未修的 minor', /\*\*交付回報\*\*（階段 8）：.*記下未修的 minor 審查意見逐條一行/.test(skillText));
const designText = fs.readFileSync(path.join(PLUGIN, '..', 'workflow-design.md'), 'utf8');
const stage7 = (skillText.split(/^## 階段 7：審查$/m)[1] || '').split(/^## /m)[0];
check('SKILL.md、implement.md、workflow-design.md 沒有未分級的舊重審說法，階段 7 與 implement.md 指向「重審條件」', [skillText, implRef, designText].every((t) => !['minor 可修可記', '修完只重審改過的部分', '只重審有改的部分', 'reviewer 的意見就重送 reviewer 只看改過的部分'].some((s) => t.includes(s))) && stage7.includes('`references/review.md`「重審條件」') && fixSec.includes('`review.md`「重審條件」'));
textCheck('implement.md「審查後的修正」：兩邊意見合併去重一起派、修正行兩邊各記一行、每批第一次派前拍快照、重派附試過的改法、兩邊一起重審', fixSec,
  ['兩邊意見合併去重後一起派', '同一處問題只派一次', '修正行兩邊各記一行（`[紀錄] 已修正 verifier <等級>：…` 與 `[紀錄] 已修正 reviewer <等級>：…`）',
    '幾條意見改同一批檔案**可以併成一次派工', '每一批修正在第一次派修正 implementer 前拍一次快照，記 `[紀錄] 修正前快照 <sha>：這批要修 …；未追蹤：…`，同批其他派工不再拍', '`review.md`「修正前快照」',
    '範圍不看第 1 件的 `git -C <worktree> status --porcelain`', '改看 `git -C <worktree> diff --name-only <快照 sha>` 的檔案加上快照紀錄行沒列到的未追蹤檔，都要在意見指到的檔案內',
    '照「沒過的處理」第 1 列在 `## 上一次的結果` 附「試過的改法」，不附推理', '高風險兩邊一起重審（照 `review.md`「高風險：平行派 verifier 與 reviewer」），中風險重送 reviewer', '只動測試檔不重審，主流程重跑驗證記 `[證據 標準N]`'],
  ['verifier 的意見重送 verifier，reviewer 的意見用重審模板重送 reviewer']);
textCheck('review.md 修正動到哪些檔案：也看 implementer 回報的「改了什麼」，接續時快照列過的非測試未追蹤檔一律當成動到測試以外的檔案', parallelSec,
  ['動到哪些檔案照下面「修正動到哪些檔案」判斷', '也看修正 implementer 回報的「改了什麼」（主流程自己修時就是自己改的檔案）', '快照不含未追蹤檔，快照紀錄行列過的未追蹤檔被改到時快照 diff 看不到', '快照紀錄行列過的未追蹤檔裡只要有測試以外的檔案，就一律當成動到測試以外的檔案（要重審）', '範圍核對也把它們當成可能被改過，逐一看內容是否只動到意見指到的地方', '快照紀錄行列過的未追蹤檔照「修正動到哪些檔案」的接續規則處理', '兩種都還沒記 → 現在依修正動到的檔案（照「修正動到哪些檔案」的接續規則'],
  ['工作目錄']);
textCheck('implement.md「審查後的修正」核對範圍也看 implementer 回報的「改了什麼」', fixSec,
  ['也看 implementer 回報的「改了什麼」，快照紀錄行列過的未追蹤檔被改到時快照 diff 看不到（照 `review.md`「修正動到哪些檔案」）']);
textCheck('implement.md「接續」：審查後的修正中斷照 review.md 三個時間點判斷', implResume,
  ['中斷在審查後的修正（階段 7 回來）→ 照 `review.md`「高風險：平行派 verifier 與 reviewer」的「中斷後接續」三個時間點判斷，不用這一節以未 commit 檔案判斷的規則']);
const reviewerTpl = (reviewText.split(/^## 呼叫 reviewer/m)[1] || '').split('```')[1] || '';
textCheck('review.md reviewer 模板有高風險與 verifier 平行的提示行（reviewer.md 平行規則的觸發來源）', reviewerTpl,
  ['<高風險才加這行：>（高風險：verifier 同時在 worktree 實跑；你與 verifier 平行，以讀 diff 為主，不跑整套測試或 build）']);
const verifierText = fs.readFileSync(path.join(PLUGIN, 'agents', 'verifier.md'), 'utf8');
const vReMode = (verifierText.split(/^## 重審模式$/m)[1] || '').split(/^## /m)[0];
check('verifier 有重審模式：只重跑觸發、只跑指定項目、不重跑全部基準、邊界只對修正行為、新 minor 不觸發下一輪，輸出有上一輪意見行', ['只重跑', '沒指定的標準不重跑', '不重跑全部基準檢查', '邊界輸入只對這次修正改到的行為試', '（重審，不觸發下一輪）'].every((s) => vReMode.includes(s)) && /^上一輪意見：.*已修掉／未修掉/m.test(verifierText));
textCheck('verifier 重審模式：沒有重現輸入的意見重跑「只重跑：」列的標準、上一輪意見含另一位審查者並標來源、看快照 diff', vReMode,
  ['沒有重現指令或輸入的', '以重跑「只重跑：」列的標準確認', '包含另一位審查者（[reviewer]）的意見，每條標來源', 'diff <快照 sha>']);
textCheck('SKILL.md 階段 7：高風險同一則訊息平行派、兩邊一起重審、修正輪數最多兩輪、修正前快照', stage7,
  ['同一則訊息平行派 `doit:verifier` 與 `doit:reviewer`', '兩邊都回來才處理結果', '合併去重一起修', '兩邊一起重審', '修正輪數最多兩輪（一輪＝一批修正加隨後的重審，另一邊觸發的重審不另算）', '修正前快照', '另外加上 `review.md` reviewer 模板裡「高風險才加」的平行提示行'],
  ['verifier 過了才呼叫 reviewer', '先 `doit:verifier` 再 `doit:reviewer`']);
textCheck('SKILL.md v0.2 範圍：verifier 與 reviewer 平行派', skillText, ['`doit:verifier`（實跑）與 `doit:reviewer` 平行派']);
textCheck('tiering.md 關卡表高風險審查是平行', fs.readFileSync(path.join(PLUGIN, 'skills', 'go', 'references', 'tiering.md'), 'utf8'),
  ['| 審查 | 無 | reviewer | verifier（實跑）＋ reviewer，平行 |']);
textCheck('reviewer：與 verifier 平行時以讀 diff 為主、不跑整套測試或 build、只跑窄範圍指令', reviewerText,
  ['prompt 註明與 verifier 平行時，以讀 diff 為主，不跑整套測試或 build', '必要時只跑窄範圍指令']);
textCheck('verifier description 寫與 reviewer 平行', verifierText, ['（與 reviewer 平行）']);
const walkMd = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walkMd(path.join(d, e.name)) : e.name.endsWith('.md') ? [path.join(d, e.name)] : []);
const serialHits = walkMd(PLUGIN).flatMap((f) => ['在 reviewer 之前', '先 `doit:verifier` 再 `doit:reviewer`', 'verifier（實跑）→ reviewer', '才呼叫 reviewer']
  .filter((s) => fs.readFileSync(f, 'utf8').includes(s)).map((s) => `${path.relative(PLUGIN, f)}：${s}`));
check('doit/ 下所有 .md 都沒有 verifier 先於 reviewer 的串行說法', serialHits.length === 0, serialHits.join(', '));
const pcReMode = (fs.readFileSync(path.join(PLUGIN, 'agents', 'plan-critic.md'), 'utf8').split(/^## 重審模式$/m)[1] || '').split(/^## /m)[0];
check('plan-critic 有重審模式：這是第二輪觸發、只審修改節與牽動的需求覆蓋和步驟依賴、新 minor 不觸發下一輪', ['這是第二輪', '列出的修改節', '這些修改牽動的需求覆蓋與步驟依賴', '（重審，不觸發下一輪）'].every((s) => pcReMode.includes(s)));
check('implementer 一次派工最多 2 次驗證，implement.md 計數寫 3 次 × 至多 2 次', implText.includes('一次派工最多跑 2 次驗證') && implText.includes('第 2 次驗證仍不過') && !implText.includes('最多試 3 次') && !implText.includes('試了 3 次') && implRef.includes('主流程累計 3 次 × 每次 implementer 至多 2 次執行'));

console.log('\n[10] --help 與規則文字：改狀態會清空下一步');
check('--help 說明改狀態會清空下一步', /下一步會被清空/.test(help.out));
// 規則文字：每個 `--set 狀態=` 範例或訊息同一行都要帶 `下一步=`（--close 不在此列）
const statusFiles = [...walkMd(PLUGIN), ...fs.readdirSync(HOOKS).filter((f) => f.endsWith('.js')).map((f) => path.join(HOOKS, f))];
const missingNext = statusFiles.flatMap((f) => fs.readFileSync(f, 'utf8').split(/\r?\n/).map((l, i) => [l, i])
  .filter(([l]) => (l.match(/--set "?狀態=/g) || []).length > (l.match(/下一步=/g) || []).length)
  .map(([, i]) => `${path.relative(PLUGIN, f)}:${i + 1}`));
check('doit/ 下 .md 與 hooks/*.js 的 --set 狀態= 同一行都帶下一步=', statusFiles.length > 5 && missingNext.length === 0, missingNext.join(', '));

console.log('\n[10b] 流程文字對齊：一個 session 一個任務、每個任務一個 worktree');
const stageSec = (n) => (skillText.split(new RegExp(`^## 階段 ${n}：`, 'm'))[1] || '').split(/^## /m)[0];
const namedSec = (t, title) => (t.split(new RegExp(`^## ${title}`, 'm'))[1] || '').split(/^## /m)[0];
const [st0, st1, st2, st4, st5, st6, st7] = [0, 1, 2, 4, 5, 6, 7].map(stageSec);
const rulesSec = namedSec(skillText, '三條硬規則');
const rule2Line = rulesSec.split(/\r?\n/).find((l) => l.startsWith('2. **未達門檻不交付**')) || '';
textCheck('硬規則：實作中、待審查只能改 worktree；commit 必須做在 worktree；hooks 只管擁有任務的 session', rulesSec,
  ['實作中、待審查只能改任務 worktree 裡的檔，改主目錄的檔會被擋', 'worktree 裡的對應路徑', 'hooks 只管擁有任務的 session：沒有任務的 session 改主目錄的檔、commit、push 都不受限'], ['尚未建立']);
check('硬規則 2 寫明 git commit 必須做在任務的 worktree', rule2Line.includes('必須做在任務的 worktree（`git -C <worktree 絕對路徑> commit …`）'), rule2Line);
textCheck('任務檔與指標：.doit/sessions/<session id>、.doit/ 只在主目錄、worktree 與分支由 --new 建', namedSec(skillText, '任務檔與寫入工具'),
  ['主目錄的 `.doit/tasks/<日期>-<slug>.md`', '`.doit/sessions/<session id>`', '`.doit/` 只在主目錄，worktree 裡沒有', '都讀寫主目錄那一份', '`.doit/worktrees/<日期>-<slug>`', '分支（`<類型>/<slug>`）']);
textCheck('plan-format 任務檔結構：有 worktree 欄、分支由 --new 填、指標是 sessions、不再提 .doit/ACTIVE', planFmt,
  ['\n分支: <類型>/<slug>\nworktree: .doit/worktrees/<日期>-<slug>\n', '`.doit/sessions/<session id>`', '由 `log.js --new` 建立時填', '相對主目錄的路徑', '設定 `worktree=off`（預設），或 `auto` 而主目錄沒被佔用時，`--new` 不建 worktree，`worktree` 欄空白、`分支: 尚未建立`'],
  ['分支: 尚未建立 |', '.doit/ACTIVE']);
textCheck('Bash 指令寫法：不依賴 cd、worktree 路徑絕對路徑、git 一律 -C、cd && 是唯一例外', namedSec(skillText, 'Bash 指令寫法'),
  ['依環境而異（互動式會、headless 不會）', 'worktree 路徑一律寫絕對路徑', '**git 指令一律 `git -C <worktree 絕對路徑> …`**，含 `git add`、`git status`、`git diff`、`git commit`', '`cd <worktree 絕對路徑> && <指令>` 一條', '「一次呼叫只跑一條指令」的唯一例外', 'Read／Edit／Write 用 worktree 裡的絕對路徑'],
  ['`cd` 不會留']);
textCheck('階段 0：依設定 worktree 建 worktree，base 與起始SHA 由 --new 填，失敗換 slug，專案路徑指 worktree', st0,
  ['`log.js --new <slug> --set 類型=<type> --set "下一步=探索"`', '依設定 `worktree` 建 worktree 與分支，並印出 worktree 絕對路徑與分支名', '印「worktree: 無」時沒有建，分支到階段 5 才開', '`base` 與 `起始SHA` 沒給時由它填：主目錄被另一個未結束任務佔用而要建 worktree 時，取那個任務的 base 與它的 HEAD；其餘取主目錄目前的分支與 HEAD', '換一個 slug 重跑', '**之後所有「專案路徑」指的是 worktree 絕對路徑**', '任務檔仍在主目錄的 `.doit/tasks/`'],
  ['--set base=']);
textCheck('worktree=off：沒有 worktree 的任務主目錄必須乾淨、在主目錄裝依賴與跑基準', st0,
  ['**沒有 worktree 的任務**（設定 `off`，或 `auto` 而主目錄沒被佔用）', '主目錄 `git status --porcelain` 必須為空', '不要替使用者決定', '依賴裝在主目錄、基準在主目錄跑', '（只適用於會建 worktree 的任務）']);
textCheck('任務檔與寫入工具：worktree 設定三個值與 off 時一次一個任務', namedSec(skillText, '任務檔與寫入工具'),
  ['**要不要建 worktree 看設定 `worktree`**', '`off`（預設）不建', '`auto` 只有主目錄已被另一個未結束任務佔用時才建', '`always` 每個任務都建', '`--new` 會被拒（一個專案一次一個任務）']);
const order0 = ['log.js" --config','`log.js --show` 看有沒有未結束的任務', '- 建立任務檔：', '- **在 worktree 裡安裝依賴**', '- 在 worktree 裡跑一次基準檢查'].map((s) => st0.indexOf(s));
check('階段 0 順序：讀設定 → --show → 建任務 → 在 worktree 裝依賴 → 在 worktree 跑基準', order0.every((i, n) => i >= 0 && (n === 0 || i > order0[n - 1])), JSON.stringify(order0));
textCheck('階段 0：主目錄不乾淨不停下（D4），階段 2 重疊才列阻擋型疑問', st0 + st2,
  ['**主目錄有未 commit 的變更時不停下**', 'worktree 從起始SHA 建立（通常是主目錄的 HEAD；主目錄被另一個未結束任務佔用時是那個任務的 base），不含那些變更', '主目錄被另一個未結束任務佔用時，主目錄未 commit 的變更是那個任務的，不列給使用者、不進重疊問題', '前置回報列出這些檔案', '階段 0 記下的主目錄未 commit 檔案與影響範圍重疊', '問使用者要先 commit 再開始，還是確認從起始SHA 做；主目錄被另一個未結束任務佔用時不適用'],
  ['worktree 從 HEAD 建立', '確認從 HEAD 做']);
textCheck('go SKILL.md 全文不再有舊的起點字樣', skillText, ['worktree 接到 base 分支新的 HEAD'], ['worktree 從 HEAD 建立', '確認從 HEAD 做', '主目錄新的 HEAD']);
textCheck('plan-format 與 log.js HELP 的 base／起始SHA 預設值改成新規則', planFmt + fs.readFileSync(LOG, 'utf8'),
  ['`base` 與 `起始SHA` 沒給時也由它填：主目錄被另一個未結束任務佔用而要建 worktree 時，取那個任務的 base 與它的 HEAD', '主目錄被另一個未結束任務佔用而要建 worktree 時填那個任務的 base', '主目錄被佔用而要建 worktree 時填那個任務 base 的 HEAD'],
  ['`base` 與 `起始SHA` 沒給時也由它填主目錄目前的分支與 HEAD', '（--new 沒給時填主目錄的 HEAD）']);
textCheck('階段 0：別的 session 有未結束任務時照開並列一行', st0, ['照樣開新任務，不停下問', '「其他未結束任務：<檔名、狀態>」']);
textCheck('階段 0：安裝依賴用不改 lock 檔的指令；缺本機設定檔停下問、不自己複製', st0,
  ['依 lock 檔判斷安裝指令，用不改 lock 檔的指令', '`npm ci`', '`cd <worktree 絕對路徑> && <安裝指令>`', '記下來源', '`--set 狀態=待使用者 --set "下一步=使用者決定要不要從主目錄複製本機設定檔"`', '不要自己複製']);
textCheck('階段 0：基準產物被 guard-dirty 擋下時不記錯誤、不刪檔、列給使用者', st0,
  ['**基準產物**', 'guard-dirty 會擋下', '不記 `[錯誤]`、不刪檔', '列給使用者決定加進 `.gitignore` 或 `.git/info/exclude`'], ['處理乾淨再建任務']);
textCheck('階段 6 差分驗證：最後一步核對已跑完整基準且之後沒改檔就引用結果記 [證據 基準]，看有沒有改檔不看 HEAD，沒涵蓋的標準仍補跑', st6,
  ['最後一步核對時主 context 已跑過基準檢查的完整指令，且之後只做了紀錄與 wip commit、沒有再改任何檔案，就直接引用那次結果記 `[證據 基準]`', '寫明是步驟 N 核對時跑的', '判斷依據是之後有沒有改檔，不是 HEAD 有沒有變', '步驟驗證沒涵蓋的驗收標準仍要補跑']);
textCheck('implement.md「沒過的處理」：上一次的結果含試過的改法（diff 事實＋失敗關鍵行、不寫理由），仍不附推理，要求換改法否則受阻', namedSec(implRef, '沒過的處理'),
  ['「試過的改法」：這一步前面每次派工各一行，寫改了哪些檔案的什麼（從 diff 看得到的事實）與那次失敗輸出的關鍵行，不寫為什麼這樣改', '不附上一個 implementer 的推理', '要求新的 implementer 換一個改法，想不到別的改法就回報受阻']);
textCheck('implementer：重派時收到試過的改法，不重複同一個改法，想不到別的就回報受阻', implText,
  ['以及「試過的改法」：前面每次派工各一行', '不附理由與推理', '收到「試過的改法」時，不要重複同一個改法，換一個改法；想不到別的改法就回報「受阻」'], ['上一次的失敗摘要']);
textCheck('階段 1、6、7：讀與跑都在 worktree，審查的專案路徑填 worktree', st1 + st6 + st7,
  ['讀的是 worktree 裡的程式碼（與起始SHA 相同）', '在 worktree 裡跑計畫列的所有測試與指令（`cd <worktree 絕對路徑> && <指令>`）', '專案路徑填 worktree 絕對路徑', '`git -C <專案路徑> diff <起始SHA>`']);
textCheck('階段 4、5：批准後下一步是做步驟 1；沒有 worktree 才開分支，有 worktree 先改實作中；wip commit 帶 -C，implementer 的專案路徑是 worktree', st4 + st5,
  ['--set 狀態=已批准 --set "下一步=做步驟 1"', '沒有 worktree 的任務：開分支 `<type>/<kebab-name>`', '`--set 分支=<名稱> --set 狀態=實作中 --set "下一步=步驟 1：<這一步做什麼>"`', '有 worktree 的任務：分支與 worktree 在階段 0 建任務時已經建好', '第一件事是 `--set 狀態=實作中 --set "下一步=步驟 1：<這一步做什麼>"`', '`git -C <worktree 絕對路徑> add <這一步的檔案>`', '`git -C <worktree 絕對路徑> commit -m "wip: 步驟 N <摘要>"`', '專案路徑（填 worktree 絕對路徑）'],
  ['`git commit -m "wip:']);
const onPara = (stage8.split('**`commit=on`（預設）**')[1] || '').split('**交付 commit 失敗**')[0];
const offPara = (stage8.split('**`commit=off`**')[1] || '').split('**PR**')[0];
textCheck('階段 8 commit=on：交付 commit 做在 worktree，卡片附 git merge 與 git worktree remove，doit 不自動刪', onPara,
  ['`git -C <worktree 絕對路徑> commit -m "<type>: <摘要>"`', '`git -C <worktree 絕對路徑> commit --allow-empty`', '在主目錄執行的 `git merge <分支>`', '`git worktree remove <worktree 路徑>`（裝過依賴或有未追蹤檔時要加 `--force`）', 'doit 不自動刪 worktree'],
  ['`git commit --allow-empty`']);
textCheck('階段 8 commit=off：成果只在 worktree、移除前要先 commit、不附 merge 與 remove', offPara,
  ['成果只存在 worktree 且未 commit', 'worktree 絕對路徑', '`git -C <worktree 絕對路徑> status --porcelain`', '「移除 worktree 前要先在 worktree 裡 commit，否則成果會消失」', '不附 merge 與 remove 指令'],
  ['git merge <分支>', 'git worktree remove']);
textCheck('階段 8：完成門檻看任務的 worktree，pr=on 從 worktree push', stage8, ['任務的 worktree 沒有計畫沒提到的檔案變更', '`git -C <worktree 絕對路徑> push -u origin <分支>`'], ['工作目錄']);
const gateSec = namedSec(reviewText, '完成門檻');
textCheck('review.md 完成門檻與交付段：worktree、commit=on 附 merge 與 remove、commit=off 寫明成果只在 worktree', gateSec,
  ['| 4 | 任務的 worktree 沒有計畫沒提到的檔案變更 | `git -C <worktree 絕對路徑> status --porcelain`', '`git -C <worktree 絕對路徑> commit …`', '在主目錄執行的 `git merge <分支>`', '`git worktree remove <worktree 路徑>`（裝過依賴或有未追蹤檔時要加 `--force`）', 'doit 不自動刪 worktree', '成果只存在 worktree 且未 commit', '「移除 worktree 前要先在 worktree 裡 commit，否則成果會消失」', '不附 merge 與 remove 指令', '`git -C <worktree 絕對路徑> push …`'],
  ['工作目錄']);
const tplPath = '專案路徑：<任務的 worktree 絕對路徑；沒有 worktree 的任務填主目錄>';
check('implement.md 與 review.md 模板的專案路徑寫明填 worktree 路徑（1 個與 3 個），不再有未註明的寫法', implRef.split(tplPath).length - 1 === 1 && reviewText.split(tplPath).length - 1 === 3 && !(implRef + reviewText).includes('專案路徑：<絕對路徑>'));
textCheck('implement.md：範圍核對與 wip commit 帶 git -C <worktree>，不再寫工作目錄', implRef,
  ['`git -C <worktree> status --porcelain` 列出的檔案都在這一步的「改哪些檔案」裡', '`git -C <worktree> commit -m "wip: 步驟 N …"`', '`cd <worktree> && <指令>`', '`log.js --claim <任務檔名>`'],
  ['工作目錄', '`git status --porcelain`', '`git commit -m']);
check('review.md 不再寫工作目錄，審查 sha 從 worktree 取', !reviewText.includes('工作目錄') && reviewText.includes('`git -C <worktree 絕對路徑> rev-parse --short HEAD`'));
const claimRules = ['只有一個就直接 `log.js --claim <任務檔名>` 接手', '已從別的 session 接手，原 session 不再受限', '有多個就列出來'];
textCheck('go「接續」：自己沒有任務時先 --show 再 --claim（單一直接接手、多個才問），檢查改成對 worktree', namedSec(skillText, '接續'),
  [...claimRules, '`git worktree list`', '`git -C <worktree> branch --show-current` 等於「分支」欄', '`git -C <worktree> merge-base --is-ancestor <sha> HEAD`', '`git -C <worktree> status --porcelain`', 'worktree 不見了', '沒有 worktree 的任務（`worktree` 欄空白）在主目錄檢查'],
  ['工作目錄']);
textCheck('plan-format「接續檢查」：--claim 規則與 worktree 檢查，沒有 worktree 的任務在主目錄', namedSec(planFmt, '接續檢查'),
  [...claimRules, '`git worktree list`', '`git -C <worktree> branch --show-current`', '`git -C <worktree> merge-base --is-ancestor <起始SHA> HEAD`', '`git -C <worktree> status --porcelain`', '不見了算差異，問使用者', '沒有 worktree 的任務（`worktree` 欄空白）：第 3 到 5 項在主目錄做'],
  ['`git status --porcelain`', '`git branch --show-current`']);
const resumeText = fs.readFileSync(path.join(PLUGIN, 'skills', 'resume', 'SKILL.md'), 'utf8');
textCheck('resume：只有一個可接手就直接 --claim 並說明，多個才問，都沒有才說沒有可接續', resumeText,
  ['--claim <任務檔名>` 接手', '已從別的 session 接手，原 session 不再受限', '有多個：列出來（檔名、狀態、worktree）問使用者要接哪一個', '都沒有：告訴使用者目前沒有可接續的任務']);
textCheck('status：卡片有 worktree 一行，列出可接手任務並提示 /doit:resume', statusText,
  ['- **worktree**：', '每個任務一行（檔名、狀態、worktree）', '輸入 /doit:resume 可接手', '只列出，不要自己 `--claim`']);
textCheck('abort：自己沒任務時先 --claim 再 --close，確認與回報列 worktree 路徑，寫明 --force 會丟掉未 commit 的變更', abortText,
  ['問使用者要中止哪一個', '--claim <任務檔名>` 接手，再做第 3 步', '列出任務檔名、狀態、分支、worktree 路徑', 'worktree 絕對路徑', '`git -C <worktree> log --oneline <起始SHA>..HEAD`', '`git -C <worktree> status --porcelain`', 'worktree 與分支原樣保留，doit 不刪', '`git worktree remove <路徑>`，有未 commit 的變更或未追蹤檔時要加 `--force`，而 `--force` 會丟掉 worktree 裡未 commit 的變更'],
  ['工作目錄', '`git status --porcelain`']);
check('abort 的 --claim 寫在 --close 中止 之前', abortText.indexOf('--claim <任務檔名>') >= 0 && abortText.indexOf('--claim <任務檔名>') < abortText.indexOf('--close 中止'));
const uiText = fs.readFileSync(path.join(PLUGIN, 'skills', 'go', 'references', 'ui-verify.md'), 'utf8');
textCheck('ui-verify：dev server 從 worktree 起，收尾指 worktree', uiText, ['dev server 要從任務的 worktree 起', '`cd <worktree 絕對路徑> && <指令>`', '不留在任務的 worktree 裡變成計畫外變更'], ['工作目錄']);
check('explain、plan、retro 改成不動 .doit/sessions/', [explainText, planText, retroText].every((t) => t.includes('`.doit/sessions/`') && !t.includes('.doit/ACTIVE')));
const mdLines = ['skills', 'agents'].flatMap((d) => walkMd(path.join(PLUGIN, d))).flatMap((f) => fs.readFileSync(f, 'utf8').split(/\r?\n/)
  .map((l, i) => [l, `${path.relative(PLUGIN, f)}:${i + 1}`]));
const legacyLines = mdLines.filter(([l]) => l.includes('.doit/ACTIVE') || l.includes('舊格式任務'));
check('doit/skills、doit/agents 下沒有 .doit/ACTIVE 與「舊格式任務」', legacyLines.length === 0, legacyLines.map(([, at]) => at).join(', '));
const notYetLines = mdLines.filter(([l]) => l.includes('尚未建立'));
check('doit/skills、doit/agents 下的「尚未建立」都在沒有 worktree 的任務的說明裡', notYetLines.length > 0 && notYetLines.every(([l]) => l.includes('沒有 worktree 的任務')), notYetLines.filter(([l]) => !l.includes('沒有 worktree 的任務')).map(([, at]) => at).join(', '));

console.log('\n[10c] 文件與版號對齊 worktree 與多 session');
const rootReadme = rootReadmeLines.join('\n');
const pluginReadme = fs.readFileSync(path.join(PLUGIN, 'README.md'), 'utf8');
const subSec = (t, title) => (t.split(new RegExp(`^### ${title}`, 'm'))[1] || '').split(/^##+ /m)[0];
const limits = (rootReadme.split('剩餘限制：')[1] || '').split('```')[0];
const oldHookText = ['已批准但未開分支', '分支尚未建立', '工作目錄要乾淨', '有未完成任務時提示'];
textCheck('根 README「回退到舊版」：舊 hooks 只讀 .doit/ACTIVE 全部放行、資料不遺失、退版前後怎麼做、0.2.29 起不再讀 .doit/ACTIVE', subSec(rootReadme, '回退到舊版'),
  ['只讀 `.doit/ACTIVE`', '會被當成不存在，hooks 全部放行', '不會遺失', '先把未結束任務做完或中止', '`git worktree remove <路徑>` 後在主目錄 checkout 該分支，把任務檔名寫進 `.doit/ACTIVE`', '0.2.29 起不再讀 `.doit/ACTIVE`', '升級前先把它指向的未結束任務做完，否則升級後 hooks 不再管它'],
  ['照舊規則做完']);
const dirtyLimitText = ['指令執行期間', 'PostToolUseFailure', 'log.js --dirty-ok "<使用者原話>"', '背景指令', '有 worktree 的任務不檢查主目錄', '逾時或當掉', '指令被中斷時沒有觸發 Post', '後寫的會蓋掉先寫的'];
textCheck('根 README 剩餘限制：/clear 後接手前不受限、guard-dirty 只擋指令執行期間的變更並列出擋不到的情況、guard-commit 只查 commit 目標目錄，bash -lc 那條保留', limits,
  ['`/clear` 或重開 session 後 session id 會換新', '在 `/doit:resume` 接手之前，新 session 不受 hooks 限制，只有 session-start 的提示', ...dirtyLimitText, '`.gitignore` 或 `.git/info/exclude`', '只檢查 `git commit` 的目標目錄（`-C` 與 hook 輸入的 `cwd`），不檢查 `push`／`merge` 指向哪裡', '`--git-dir`、`--work-tree`', '`/c/Users/…`', '`bash -lc` 合寫旗標'],
  [...oldHookText, '只檢查擁有任務的 session 的任務 worktree']);
const gdTreeLine = rootReadmeLines.find((l) => l.trim().startsWith('hooks/guard-dirty.js')) || '';
check('根 README 檔案樹的 guard-dirty 說明寫明 PreToolUse 拍快照、PostToolUseFailure 比對', gdTreeLine.includes('PreToolUse 拍快照') && gdTreeLine.includes('PostToolUseFailure'), gdTreeLine);
check('workflow-design 歷史對照表保留 v0.2.10 新增 guard-dirty，並補上 PreToolUse 拍快照', designText.split(/\r?\n/).some((l) => l.includes('v0.2.10 新增 guard-dirty') && l.includes('PreToolUse 拍快照')));
textCheck('init 模型題：後三個選項依序挑出不等於目前值的前三個，沒有 inherit 特例', initText,
  ['第一個選項是 `維持目前（<目前值>）`，後三個從 `inherit`、`opus`、`sonnet`、`haiku` 依序挑出不等於目前值的前三個'], ['目前值本身是 `inherit` 時']);
textCheck('go 階段 0 基準產物：使用者確認不用處理後用 --dirty-ok 清除', (st0.split('**基準產物**')[1] || '').split('\n')[0],
  ['使用者確認不用處理後，用 `node "${CLAUDE_PLUGIN_ROOT}/tools/log.js" --dirty-ok "<使用者原話>"` 清除未解決清單']);
textCheck('根 README 使用說明與目錄結構：worktree 位置、多 session、不自動刪、merge 與 remove 指令、/clear 後 resume，沒有舊 hook 描述', rootReadme,
  ['每個 session 一個任務、每個任務一個 git worktree', '`.doit/worktrees/<任務檔名>`', '沒有任務的 session 不受 hooks 限制', '`git merge <分支>`', '`git worktree remove <路徑>`', '用 `/doit:resume` 接手', 'commit 必須做在任務的 worktree', 'PreToolUse 拍快照', '列出所有未結束任務', '`--claim` 接手'],
  oldHookText);
textCheck('doit/README：硬規則、worktree 使用說明、沙盒測試在 worktree、指向根 README 的回退說明', pluginReadme,
  ['實作中只能改任務的 worktree', 'commit 必須做在任務的 worktree', 'hooks 只管擁有任務的 session', '`.doit/worktrees/<任務檔名>`', '`git merge <分支>`', '`git worktree remove <路徑>`', '用 `/doit:resume` 接手', '不在沙盒目錄本身的分支上', '「回退到舊版」'],
  oldHookText);
for (const [name, t] of [['根 README', rootReadme], ['doit/README', pluginReadme]]) {
  textCheck(`${name} 測試說明寫明整套與單檔兩種跑法`, t, ['node doit/test/run-tests.js', 'node --test doit/test/<檔>.test.js', 'doit/test/*.test.js']);
}
check('根 README 檔案樹列出 test/*.test.js 與 test/helpers.js', ['test/*.test.js', 'test/helpers.js'].every((s) => rootReadmeLines.some((l) => l.trim().startsWith(s))));
const design0 = (designText.split(/^## 0\. /m)[1] || '').split(/^## /m)[0];
textCheck('workflow-design 第 0 節列出 sessions 指標、worktree、hooks 只管擁有任務的 session、--claim，剩餘限制與 README 一致', design0,
  ['`.doit/sessions/<session id>`', '`.doit/worktrees/<任務檔名>`', 'hooks 只管擁有任務的 session', '`log.js --claim <任務檔名>`', '在 `/doit:resume` 接手之前，新 session 不受 hooks 限制', '只檢查 `git commit` 的目標目錄', ...dirtyLimitText],
  ['分支尚未建立', '工作目錄要乾淨', '只檢查擁有任務的 session 的任務 worktree']);
const designLegacy = designText.split(/^## 0\. /m)[0].split(/\r?\n/).concat((designText.split(/^## 1\. /m)[1] || '').split(/\r?\n/))
  .filter((l) => /ACTIVE|開分支/.test(l) && !/實作現況|第 0 節/.test(l));
check('workflow-design 第 0 節以外提到 ACTIVE 或開分支的行都註明實作現況或指向第 0 節（Hooks 表由表後一句註明）',
  designLegacy.every((l) => l.startsWith('| `')) && designText.includes('表中的「ACTIVE 任務」在實作現況是「這個 session 自己的任務」'), JSON.stringify(designLegacy));
check('plugin.json 版號是 0.2.29', JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8')).version === '0.2.29');
textCheck('review.md：verifier 與 reviewer 寫明修正行格式，門檻第 3 列與設完成處指向 log.js 檢查', reviewText,
  ['`[紀錄] 已修正 verifier <blocker|major>：<意見摘要> → <怎麼改>`', '`[紀錄] 已修正 reviewer <blocker|major>：<意見摘要> → <怎麼改>`', '一條一行，不能一行帶過多條；blocker 不能不採納',
    '| `log.js` 設成完成時自動檢查（缺審查結論、待處理的 blocker／major 沒有對應修正行', '被拒時照訊息補齊 |',
    'log.js 會檢查計畫版本 ≥ 1、至少一條 `[證據 標準N]`', '被拒時 exit 1、這次帶的紀錄行不寫入', '沒有跳過旗標，不要手改任務檔繞過'],
  ['每條 blocker／major 後面都有「→ 已修正」', '處理：已修正：怎麼改']);
textCheck('go 階段 7 寫修正行格式、階段 8 寫 log.js 檢查被拒照訊息補齊', st7 + stage8,
  ['每條 blocker／major 修完各記一行 `[紀錄] 已修正 <審查者> <等級>：<意見摘要> → <怎麼改>`', 'log.js 會檢查門檻的機械部分，被拒時照訊息補齊，不要手改任務檔繞過']);
textCheck('implement.md「審查後的修正」：記修正行、只追加，不再改意見行', namedSec(implRef, '審查後的修正'),
  ['記一行 `[紀錄] 已修正 <審查者> <等級>：<意見摘要> → <怎麼改>`（紀錄只能追加，不改原本的意見行）'], ['那條意見的紀錄行寫']);
textCheck('status：--timing --all 回報合計、各階段由多到少、等使用者三行，百分比只算 agent', statusText,
  ['「合計」「各階段由多到少」「等使用者」三行（沒有等待時沒有第三行）', '百分比只算 agent 時間'], ['兩行。']);
textCheck('go 階段 2：「先 commit 再開始」先確認 worktree 乾淨且沒有自己的 commit，再 reset --hard、更新起始SHA、重跑基準；不用 merge', st2,
  ['**確認從起始SHA 做**', '`[紀錄] 使用者確認從起始SHA 做，不含主目錄未 commit 的變更`', '**先 commit 再開始**', '`git -C <worktree 絕對路徑> status --porcelain` 與 `git -C <worktree 絕對路徑> log --oneline <起始SHA>..HEAD` 都沒有輸出', '有輸出就不要 reset，列出差異問使用者', '`git -C <worktree 絕對路徑> reset --hard <base 分支>`', '不要用 `git merge`', '--set 起始SHA=<git rev-parse <base 分支> 的完整 sha>', '重跑基準檢查，重看影響範圍裡被那次 commit 改到的檔案']);
check('go 階段 2：確認乾淨寫在 reset --hard 之前', st2.indexOf('都沒有輸出') >= 0 && st2.indexOf('都沒有輸出') < st2.indexOf('reset --hard <base 分支>`。'));
const commitRow = initText.split(/\r?\n/).find((l) => l.startsWith('| `commit` |')) || '';
check('init 的 commit=off 說明寫變更留在任務的 worktree', commitRow.includes('變更留在任務的 worktree（未 commit），完成時列出 worktree 路徑與改了哪些檔案') && !commitRow.includes('工作目錄'), commitRow);

fs.rmSync(tmp, { recursive: true, force: true });
done();
