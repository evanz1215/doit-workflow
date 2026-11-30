#!/usr/bin/env node
'use strict';
// 用假的 stdin 事件跑每個 hook 與 log.js，確認擋／放行為正確。
// 執行：node doit/test/run-tests.js

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { PLUGIN, HOOKS, LOG, STATE, check, done, run, runLog, git, denied, allowed, denyMsg, wtAlways, closeDone, hasAll, missing, textCheck } = require('./helpers');

// ---- 建一個暫時的 git repo ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'doit-test-'));
git(['init', '-q'], tmp);
git(['config', 'user.email', 'test@example.com'], tmp);
git(['config', 'user.name', 'test'], tmp);
fs.writeFileSync(path.join(tmp, 'README.md'), '# test\n');
git(['add', '.'], tmp);
git(['commit', '-q', '-m', 'init'], tmp);
const srcFile = path.join(tmp, 'src', 'a.js');
const outsideFile = path.join(os.tmpdir(), 'doit-test-outside', 'helper.js');

const POINTER = path.join(tmp, STATE, 'sessions', 'nosession');
const taskPath = () => path.join(tmp, STATE, 'tasks', fs.readFileSync(POINTER, 'utf8').trim());
const taskText = () => fs.readFileSync(taskPath(), 'utf8');
// tmp 目前任務的 worktree（.doit/worktrees/<任務檔名去掉 .md>）；還沒有任務時是 tmp
const curWt = () => (fs.existsSync(POINTER) ? path.join(tmp, STATE, 'worktrees', path.basename(taskPath(), '.md')) : tmp);
const wtSrcFile = () => path.join(curWt(), 'src', 'a.js');
// extra 用來帶 session_id、cwd、agent_id 等欄位
const editEvent = (file, extra) => ({ hook_event_name: 'PreToolUse', tool_name: 'Edit', cwd: tmp, tool_input: { file_path: file, old_string: 'a', new_string: 'b' }, ...extra });
// Bash 事件預設在目前任務的 worktree 裡：commit 只能做在 worktree
const bashEvent = (command, extra) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: curWt(), tool_input: { command }, ...extra });
const stopEvent = (active, extra) => ({ hook_event_name: 'Stop', cwd: tmp, stop_hook_active: !!active, ...extra });
const startEvent = (extra) => ({ hook_event_name: 'SessionStart', cwd: tmp, source: 'startup', ...extra });

console.log('\n[1] 沒有任務時一律放行');
check('edit 放行', allowed(run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile), tmp)));
check('commit 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "x"'), tmp)));
check('stop 放行', allowed(run(path.join(HOOKS, 'guard-stop.js'), stopEvent(false), tmp)));
const s0 = run(path.join(HOOKS, 'session-start.js'), startEvent(), tmp);
check('session-start 無輸出', s0.code === 0 && !s0.out.trim());

console.log('\n[2] log.js --help / --new');
const help = runLog(['--help'], tmp);
check('--help 成功且有用法', help.code === 0 && /用法/.test(help.out));
check('不認識的選項被拒', runLog(['--bogus'], tmp).code !== 0);

console.log('\n[2a] log.js --config');
const cfgPath = path.join(tmp, STATE, 'config.json');
const c0 = runLog(['--config'], tmp);
check('沒有設定檔時印出預設值且不建檔', c0.code === 0 && /commit: on（預設）/.test(c0.out) && /pr: off（預設）/.test(c0.out) && !fs.existsSync(cfgPath), c0.out + c0.err);
const c1 = runLog(['--config', 'commit=off'], tmp);
check('commit=off 寫入設定檔', c1.code === 0 && JSON.parse(fs.readFileSync(cfgPath, 'utf8')).commit === 'off', c1.err);
check('commit=off 時 pr=on 被拒且設定不變', runLog(['--config', 'pr=on'], tmp).code !== 0 && JSON.parse(fs.readFileSync(cfgPath, 'utf8')).pr === 'off');
check('同一次 commit=on pr=on 可以', runLog(['--config', 'commit=on', 'pr=on'], tmp).code === 0 && /pr: on/.test(runLog(['--config'], tmp).out));
check('未知的鍵被拒', runLog(['--config', 'push=on'], tmp).code !== 0);
check('值不是 on/off 被拒', runLog(['--config', 'commit=yes'], tmp).code !== 0);
check('implementer 預設 medium、implementer_model 預設 inherit', /implementer: medium（預設）/.test(c0.out) && /implementer_model: inherit（預設）/.test(c0.out), c0.out);
const c2 = runLog(['--config', 'implementer=high', 'implementer_model=opus'], tmp);
const cfg2 = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
check('implementer=high implementer_model=opus 寫入設定檔', c2.code === 0 && cfg2.implementer === 'high' && cfg2.implementer_model === 'opus' && /implementer_model: opus\n/.test(c2.out), c2.err);
check('implementer_model 不在清單內被拒且設定不變', runLog(['--config', 'implementer_model=gpt'], tmp).code !== 0 && JSON.parse(fs.readFileSync(cfgPath, 'utf8')).implementer_model === 'opus');
check('implementer=low 被拒', runLog(['--config', 'implementer=low'], tmp).code !== 0);
check('別的鍵的值不能混用（commit=high 被拒）', runLog(['--config', 'commit=high'], tmp).code !== 0);
check('原型上的名稱（toString）不是合法的鍵，且沒寫進設定檔', runLog(['--config', 'toString=on'], tmp).code !== 0 && !Object.hasOwn(JSON.parse(fs.readFileSync(cfgPath, 'utf8')), 'toString'));
fs.writeFileSync(cfgPath, '{"toString":"on"}');
check('設定檔裡有原型上的名稱時報錯', runLog(['--config'], tmp).code !== 0);
fs.writeFileSync(cfgPath, '{"commit":"on","pr":"on"}');
check('設定檔被 git 排除', git(['status', '--porcelain'], tmp).stdout.trim() === '');
fs.writeFileSync(cfgPath, '{"commit":"maybe"}');
check('設定檔內容不合法時報錯', runLog(['--config'], tmp).code !== 0);
fs.rmSync(cfgPath);
wtAlways(tmp);
const n = runLog(['--new', 'Add Paging', '--set', '類型=feat', '--set', 'base=main', '--set', '下一步=探索'], tmp);
check('建立成功', n.code === 0, n.err);
check('指標 .doit/sessions/nosession 存在，不再寫 ACTIVE', fs.existsSync(POINTER) && !fs.existsSync(path.join(tmp, STATE, 'ACTIVE')));
check('檔名含 slug', /-add-paging\.md$/.test(taskPath()), taskPath());
const excl = fs.readFileSync(path.join(tmp, '.git', 'info', 'exclude'), 'utf8');
check('.git/info/exclude 含 .doit/', excl.includes('.doit/'));
const st = git(['status', '--porcelain'], tmp).stdout;
check('git status 乾淨（任務檔被排除）', st.trim() === '', st);
check('--new 重複會失敗', runLog(['--new', 'Add Paging'], tmp).code !== 0);
const activeBefore = fs.readFileSync(POINTER, 'utf8');
const np = runLog(['--new-plan', 'Big Feature'], tmp);
const planFiles = fs.existsSync(path.join(tmp, STATE, 'plans')) ? fs.readdirSync(path.join(tmp, STATE, 'plans')) : [];
check('--new-plan 建立計畫檔骨架', np.code === 0 && planFiles.length === 1 && /-big-feature\.md$/.test(planFiles[0]) && /## 任務清單/.test(fs.readFileSync(path.join(tmp, STATE, 'plans', planFiles[0] || 'x'), 'utf8')), np.err);
check('--new-plan 不動指標，計畫檔被 git 排除', fs.readFileSync(POINTER, 'utf8') === activeBefore && git(['status', '--porcelain'], tmp).stdout.trim() === '');
check('--new-plan 重複會失敗', runLog(['--new-plan', 'Big Feature'], tmp).code !== 0);
check('--new-plan 沒給 slug 被拒', runLog(['--new-plan'], tmp).code !== 0);
const nr = runLog(['--new-report', 'Breakpoints Store'], tmp);
const reportFiles = fs.existsSync(path.join(tmp, STATE, 'reports')) ? fs.readdirSync(path.join(tmp, STATE, 'reports')) : [];
const reportText = reportFiles.length ? fs.readFileSync(path.join(tmp, STATE, 'reports', reportFiles[0]), 'utf8') : '';
check('--new-report 建立報告骨架並記基準 SHA', nr.code === 0 && reportFiles.length === 1 && /-breakpoints-store\.md$/.test(reportFiles[0]) && /## 誰在用/.test(reportText) && /## 不確定的地方/.test(reportText) && /- 基準 SHA：[0-9a-f]{7,}/.test(reportText), nr.err);
check('--new-report 不動指標，報告被 git 排除', fs.readFileSync(POINTER, 'utf8') === activeBefore && git(['status', '--porcelain'], tmp).stdout.trim() === '');
check('--new-report 重複會失敗、沒給 slug 被拒', runLog(['--new-report', 'Breakpoints Store'], tmp).code !== 0 && runLog(['--new-report'], tmp).code !== 0);
check('任務檔以「## 紀錄」結尾且有建立行', /## 紀錄\n\[[\d\- :]+\] \[紀錄\] 任務建立\n$/.test(taskText()), JSON.stringify(taskText().slice(-80)));

console.log('\n[3] 探索中：擋改檔、擋 commit、擋 stop（下一步空）');
check('edit 專案檔被擋', denied(run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile), tmp)));
check('edit 任務檔放行', allowed(run(path.join(HOOKS, 'guard-edit.js'), editEvent(taskPath()), tmp)));
check('edit 反斜線路徑也被擋', denied(run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile.replace(/\//g, '\\')), tmp)));
check('edit 專案外檔案放行', allowed(run(path.join(HOOKS, 'guard-edit.js'), editEvent(outsideFile), tmp)));
check('wip commit 在未批准時被擋', denied(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "wip: x"'), tmp)));
check('非 git 指令放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('npm test'), tmp)));
check('git merge-base 放行（不是 merge）', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git merge-base --is-ancestor abc HEAD'), tmp)));
runLog(['--set', '下一步='], tmp);
const stopBlocked = run(path.join(HOOKS, 'guard-stop.js'), stopEvent(false), tmp);
check('下一步空 → stop 被擋', stopBlocked.json && stopBlocked.json.decision === 'block', stopBlocked.out);
check('stop_hook_active → 放行（防迴圈）', allowed(run(path.join(HOOKS, 'guard-stop.js'), stopEvent(true), tmp)));
check('block 訊息含 log.js 完整路徑', /node "[^"]*tools\/log\.js"/.test(stopBlocked.json ? stopBlocked.json.reason : ''), stopBlocked.out);
// 擬真 jsonl：每行一個物件，工具指令放在 tool_use 的 input.command
let transcriptN = 0;
const transcript = (lines) => {
  const p = path.join(tmp, `transcript-${++transcriptN}.jsonl`);
  fs.writeFileSync(p, lines.map((l) => JSON.stringify(typeof l === 'string'
    ? { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: l } }] } }
    : l)).join('\n') + '\n');
  return p;
};
const textLine = (text) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const stopWith = (lines) => run(path.join(HOOKS, 'guard-stop.js'), { ...stopEvent(false), transcript_path: transcript(lines) }, tmp);
const stopBlockedBy = (lines) => (stopWith(lines).json || {}).decision === 'block';
const LJ = 'node "C:/x/doit/tools/log.js"';
check('紀錄有 log.js --set 指令（路徑帶引號）→ 擋', stopBlockedBy([`${LJ} --set "下一步=x"`]));
check('只有唯讀 log.js 指令（--lessons/--show/--timing/--ref/--new-plan）→ 放行', allowed(stopWith([`${LJ} --lessons`, `${LJ} --show`, `${LJ} --timing`, `${LJ} --ref review`, `${LJ} --new-plan foo`])));
check('log.js --new slug → 擋', stopBlockedBy([`${LJ} --show`, `${LJ} --new slug`]));
check('log.js --close 完成 → 擋', stopBlockedBy([`${LJ} --close 完成`]));
check('log.js 紀錄行參數 "[紀錄] x" → 擋', stopBlockedBy([`${LJ} "[紀錄] x"`]));
check('只有文字提到 log.js --set（沒有 command 欄位）→ 放行', allowed(stopWith([textLine('node tools/log.js --set x=y')])));
check('文字內容含跳脫的 "command":"node log.js --set x" → 放行', allowed(stopWith([textLine('"command":"node log.js --set x"')])));
check('純問答 session（紀錄沒有 log.js）→ 放行', allowed(stopWith([textLine('src 目錄下有 3 個檔案'), 'ls src'])));
check('transcript_path 指向不存在的檔 → 維持嚴格擋下', (run(path.join(HOOKS, 'guard-stop.js'), { ...stopEvent(false), transcript_path: path.join(tmp, 'nope.jsonl') }, tmp).json || {}).decision === 'block');
runLog(['--set', '下一步=寫計畫'], tmp);
check('下一步有值 → stop 放行', allowed(run(path.join(HOOKS, 'guard-stop.js'), stopEvent(false), tmp)));
const s1 = run(path.join(HOOKS, 'session-start.js'), startEvent(), tmp);
check('session-start 提示未完成任務並指向 /doit:resume', s1.json && /未完成/.test(s1.json.hookSpecificOutput.additionalContext) && /\/doit:resume/.test(s1.json.hookSpecificOutput.additionalContext), s1.out);

console.log('\n[4] log.js 欄位驗證與紀錄行');
check('狀態不合法被拒', runLog(['--set', '狀態=隨便'], tmp).code !== 0);
check('等級不合法被拒', runLog(['--set', '等級=超高'], tmp).code !== 0);
check('標籤不合法被拒', runLog(['[亂寫] x'], tmp).code !== 0);
check('合法紀錄行', runLog(['[完成] 步驟 1：x', '[證據 標準1] npm test 通過'], tmp).code === 0);
check('錯誤標籤', runLog(['[錯誤 來源：agent 分類：實作] 忘了跑測試'], tmp).code === 0);
const show = runLog(['--show'], tmp);
check('--show 有狀態', /狀態: /.test(show.out));
check('紀錄行有時間戳（到秒）', /\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\] \[完成\] 步驟 1/.test(taskText()));
runLog(['--set', '狀態=待批准'], tmp);
check('狀態變更自動留紀錄', /\[紀錄\] 狀態 → 待批准/.test(taskText()));
const lessons = runLog(['--lessons'], tmp);
check('--lessons 印出兩個標題', lessons.code === 0 && /專案教訓/.test(lessons.out) && /全域教訓/.test(lessons.out), lessons.out);
check('[證據 基準] 是合法標籤', runLog(['[證據 基準] npm test 無新失敗'], tmp).code === 0);
check('[證據 標準1 基準側] 編號後接說明是合法標籤', runLog(['[證據 標準1 基準側] 修改前 build 出 CS0649'], tmp).code === 0);
check('[證據 標準2（修改後）] 全形括號說明是合法標籤', runLog(['[證據 標準2（修改後）] 0 個 CS0649'], tmp).code === 0);
check('[證據 隨便] 仍被拒', runLog(['[證據 隨便] x'], tmp).code !== 0);
check('[審查 plan-critic @v1] 是合法標籤', runLog(['[審查 plan-critic @v1] 結論：可送批准'], tmp).code === 0);
check('[審查 verifier @abc1234] 是合法標籤', runLog(['[審查 verifier @abc1234] 結論：通過', '[審查 verifier] [major] 邊界輸入 null 靜默吞錯 → 已修正'], tmp).code === 0);
check('[審查] 沒有審查者名稱被拒', runLog(['[審查] 結論：可合併'], tmp).code !== 0);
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
check('review.md 有 verifier「通過但有 major」的重跑規則', /結論「通過」但有要修的 major/.test(reviewText) && /重送 verifier/.test(reviewText) && /只動測試檔/.test(reviewText));
check('SKILL.md 階段 7 提到通過但有 major 的重送', /結論「通過」但有要修的 major/.test(skillText));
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
check('review.md 有重審 reviewer 模板：上一輪意見原文、上次審查 sha 之後的 diff、不附處理說明', reReviewTpl.includes('### 上一輪要修的意見') && reReviewTpl.includes('只看自上次審查後的 diff：git -C <專案路徑> diff <上次審查 sha>') && reviewText.includes('**不附你的處理說明、不附上一輪的結論與其他意見。**'));
const reviewerText = fs.readFileSync(path.join(PLUGIN, 'agents', 'reviewer.md'), 'utf8');
const reMode = (reviewerText.split(/^## 重審模式$/m)[1] || '').split(/^## /m)[0];
check('reviewer 有重審模式：只查上一輪意見與新 blocker／major，新 minor 不觸發下一輪，輸出有上一輪意見行', reMode.includes('逐條確認「上一輪要修的意見」是否真的修掉') && reMode.includes('有沒有引入新的 blocker 或 major') && reMode.includes('（重審，不觸發下一輪）') && /^上一輪意見：.*已修掉／未修掉/m.test(reviewerText));
const minorRow = (reviewText.match(/^\| minor \|.*$/m) || [''])[0];
check('分級表 minor 列：verifier／reviewer 預設記下列進交付回報、與 blocker／major 同一批修、plan-critic 照舊', minorRow.includes('verifier／reviewer 的 minor **預設記下**') && minorRow.includes('列進交付回報') && minorRow.includes('跟要修的 blocker／major 同一批修，不單獨為 minor 開一輪') && minorRow.includes('重審（第 2 輪起）回來的 minor 一律記下') && minorRow.includes('plan-critic 的 minor 照舊可直接改進計畫') && !/minor 可修可記/.test(reviewText));
check('SKILL.md 交付回報逐條列出未修的 minor', /\*\*交付回報\*\*（階段 8）：.*記下未修的 minor 審查意見逐條一行/.test(skillText));
const designText = fs.readFileSync(path.join(PLUGIN, '..', 'workflow-design.md'), 'utf8');
const stage7 = (skillText.split(/^## 階段 7：審查$/m)[1] || '').split(/^## /m)[0];
check('SKILL.md、implement.md、workflow-design.md 沒有未分級的舊重審說法，階段 7 與 implement.md 指向「重審條件」', [skillText, implRef, designText].every((t) => !['minor 可修可記', '修完只重審改過的部分', '只重審有改的部分', 'reviewer 的意見就重送 reviewer 只看改過的部分'].some((s) => t.includes(s))) && stage7.includes('`references/review.md`「重審條件」') && fixSec.includes('`review.md`「重審條件」'));
const verifierText = fs.readFileSync(path.join(PLUGIN, 'agents', 'verifier.md'), 'utf8');
const vReMode = (verifierText.split(/^## 重審模式$/m)[1] || '').split(/^## /m)[0];
check('verifier 有重審模式：只重跑觸發、只跑指定項目、不重跑全部基準、邊界只對修正行為、新 minor 不觸發下一輪，輸出有上一輪意見行', ['只重跑', '沒指定的標準不重跑', '不重跑全部基準檢查', '邊界輸入只對這次修正改到的行為試', '（重審，不觸發下一輪）'].every((s) => vReMode.includes(s)) && /^上一輪意見：.*已修掉／未修掉/m.test(verifierText));
const pcReMode = (fs.readFileSync(path.join(PLUGIN, 'agents', 'plan-critic.md'), 'utf8').split(/^## 重審模式$/m)[1] || '').split(/^## /m)[0];
check('plan-critic 有重審模式：這是第二輪觸發、只審修改節與牽動的需求覆蓋和步驟依賴、新 minor 不觸發下一輪', ['這是第二輪', '列出的修改節', '這些修改牽動的需求覆蓋與步驟依賴', '（重審，不觸發下一輪）'].every((s) => pcReMode.includes(s)));
check('implementer 一次派工最多 2 次驗證，implement.md 計數寫 3 次 × 至多 2 次', implText.includes('一次派工最多跑 2 次驗證') && implText.includes('第 2 次驗證仍不過') && !implText.includes('最多試 3 次') && !implText.includes('試了 3 次') && implRef.includes('主流程累計 3 次 × 每次 implementer 至多 2 次執行'));

console.log('\n[4f] analyze-log.js 統計審查獨立性');
const fakeLog = path.join(os.tmpdir(), `doit-analyze-${process.pid}.jsonl`);
const asst = (content, parent) => JSON.stringify({ type: 'assistant', session_id: 's1', parent_tool_use_id: parent || null, message: { content } });
fs.writeFileSync(fakeLog, [
  asst([{ type: 'tool_use', id: 'A1', name: 'Agent', input: { subagent_type: 'doit:plan-critic', prompt: '計畫全文在 C:\\p\\.doit\\tasks\\x.md，請自己讀' } }]),
  asst([{ type: 'tool_use', id: 'S1', name: 'Read', input: { file_path: 'C:\\p\\.doit\\tasks\\x.md' } }], 'A1'),
  asst([{ type: 'tool_use', id: 'S2', name: 'Read', input: { file_path: 'C:\\scratch\\doit-sandbox\\src\\a.js' } }], 'A1'),
  asst([{ type: 'tool_use', id: 'A2', name: 'Agent', input: { subagent_type: 'doit:verifier', prompt: '## 驗收標準\n| 1 | … |' } }]),
  asst([{ type: 'tool_use', id: 'S3', name: 'Bash', input: { command: 'npm test' } }], 'A2'),
  asst([{ type: 'tool_use', id: 'S4', name: 'Grep', input: { pattern: 'items', path: 'C:\\p', glob: '!.doit/**' } }], 'A2'),
  asst([{ type: 'tool_use', id: 'S5', name: 'Bash', input: { command: 'git -C "C:\\p" diff a0347a7 -- . ":(exclude).doit"' } }], 'A2'),
  asst([{ type: 'tool_use', id: 'A3', name: 'Agent', input: { subagent_type: 'doit:implementer', prompt: '不寫 `.doit/tasks` 底下的檔案' } }]),
  asst([{ type: 'text', text: '- 🧰 **前置**：基準 42 過 0 敗\n- 🤖 **派 doit:implementer**（步驟 1／2）：x\n  - 🧪 子項不算\n- **做法**：粗體欄位不算\n### ✋ 批准：等你確認計畫 v1\n- 🔨 **實作 1／2**：x → 通過' }]),
].join('\n') + '\n');
const an = spawnSync(process.execPath, [path.join(PLUGIN, 'test', 'analyze-log.js'), fakeLog], { encoding: 'utf8' });
check('審查 prompt 指向任務檔會被算到（implementer 的 prompt 不算）', an.status === 0 && /審查 prompt 指向任務檔：1 次（doit:plan-critic）/.test(an.stdout), an.stdout + an.stderr);
check('subagent 讀 .doit 會被算到（路徑裡的 doit-sandbox、排除用的 glob 與 git pathspec 不算）', /subagent 碰到 \.doit：1 次（doit:plan-critic:Read）/.test(an.stdout), an.stdout);
check('階段回報統計卡片與一行回報，不算派工通知、子項與一般欄位', /階段回報：3 份（🧰 ✋ 🔨）/.test(an.stdout), an.stdout);
fs.rmSync(fakeLog, { force: true });

const lp = spawnSync(process.execPath, [LOG, '--lesson', 'project'], { cwd: tmp, encoding: 'utf8', input: '### P-001 測試教訓\n- 預防規則：x\n' });
check('--lesson project 寫入專案教訓檔', lp.status === 0 && /P-001 測試教訓/.test(fs.readFileSync(path.join(tmp, STATE, 'LESSONS.md'), 'utf8')), lp.stderr);
const lp2 = spawnSync(process.execPath, [LOG, '--lesson', 'project'], { cwd: tmp, encoding: 'utf8', input: '### P-002 第二條\n' });
const lessonsText = fs.readFileSync(path.join(tmp, STATE, 'LESSONS.md'), 'utf8');
check('第二條追加且只有一個標題', lp2.status === 0 && (lessonsText.match(/^# 專案教訓/gm) || []).length === 1 && /P-002/.test(lessonsText));
check('--lesson 沒有 stdin 內容被拒', spawnSync(process.execPath, [LOG, '--lesson', 'project'], { cwd: tmp, encoding: 'utf8', input: '' }).status !== 0);
check('--lesson 範圍不合法被拒', runLog(['--lesson', 'team'], tmp).code !== 0);
spawnSync(process.execPath, [LOG, '--lesson', 'project'], { cwd: tmp, encoding: 'utf8', input: '### P-003 可累加\n- 犯錯次數：1\n- 遇到次數：0\n- 首次：2026-01-01 ／ 最近：2026-01-01\n- 類型：流程\n' });
const b1 = runLog(['--lesson-bump', 'project', 'P-003'], tmp);
let lt = fs.readFileSync(path.join(tmp, STATE, 'LESSONS.md'), 'utf8');
check('--lesson-bump 犯錯次數 +1', b1.code === 0 && /### P-003 可累加\n- 犯錯次數：2\n- 遇到次數：0\n/.test(lt), b1.err + lt.slice(-200));
check('--lesson-bump 更新「最近」為今天', new RegExp(`首次：2026-01-01 ／ 最近：${new Date().getFullYear()}-\\d{2}-\\d{2}`).test(lt), lt.slice(-200));
const b2 = runLog(['--lesson-bump', 'project', 'P-003', '--hit'], tmp);
lt = fs.readFileSync(path.join(tmp, STATE, 'LESSONS.md'), 'utf8');
check('--lesson-bump --hit 遇到次數 +1、犯錯不變', b2.code === 0 && /- 犯錯次數：2\n- 遇到次數：1\n/.test(lt), lt.slice(-200));
check('--lesson-bump 其他條目不受影響', /### P-001 測試教訓\n- 預防規則：x\n/.test(lt));
check('--lesson-bump 不存在的編號被拒', runLog(['--lesson-bump', 'project', 'P-099'], tmp).code !== 0);
check('--lesson-bump 編號格式不合被拒', runLog(['--lesson-bump', 'project', 'abc'], tmp).code !== 0);
check('--lesson-bump 沒有次數行被拒', runLog(['--lesson-bump', 'project', 'P-002'], tmp).code !== 0);

console.log('\n[5] 紀錄插入位置：在「## 紀錄」小節內、計畫之前，不累積空行');
fs.appendFileSync(taskPath(), '\n## 計畫 v1\n\n### 做法\n改 a.js\n');
runLog(['[紀錄] 第一行'], tmp);
runLog(['[紀錄] 第二行'], tmp);
runLog(['[紀錄] 第三行'], tmp);
const t5 = taskText();
const logIdx = t5.indexOf('## 紀錄');
const planIdx = t5.indexOf('## 計畫 v1');
const l3 = t5.indexOf('[紀錄] 第三行');
check('紀錄行在計畫之前', logIdx < l3 && l3 < planIdx, `logIdx=${logIdx} l3=${l3} planIdx=${planIdx}`);
check('計畫小節仍在檔尾', /## 計畫 v1\n\n### 做法\n改 a\.js\n$/.test(t5), JSON.stringify(t5.slice(-60)));
check('紀錄行之間沒有空行', !/第一行\n\n/.test(t5) && !/第二行\n\n/.test(t5), JSON.stringify(t5.slice(l3 - 120, l3 + 40)));
check('紀錄與計畫之間剛好一個空行', /第三行\n\n## 計畫 v1/.test(t5));
check('沒有連續空行', !/\n\n\n/.test(t5));

console.log('\n[6] commit guard 去皮：訊息或紀錄文字裡的 push/merge/commit 不算');
check('log.js 紀錄文字含 merge 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('node log.js "[紀錄] 回報分支 $(git rev-parse --short HEAD) 由使用者 merge"'), tmp)));
check('log.js 紀錄文字含 commit 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('node log.js "[紀錄] 交付 commit 已完成"'), tmp)));
runLog(['--set', '狀態=已批准', '--set', '批准=v1「照計畫做」', '[批准 v1] 「照計畫做」'], tmp);
check('批准只留 agent 手寫那一行，不自動補 [紀錄] 批准 →', /\[批准 v1\] 「照計畫做」/.test(taskText()) && !/\[紀錄\] 批准 →/.test(taskText()));
check('wip 訊息含 push 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "wip: 步驟 3 完成，之後再 push"'), tmp)));
check('heredoc 內文含 merge 的 wip 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -F - <<\'EOF\'\nwip: 步驟 2\n\n之後 merge 到 main\nEOF\n'), tmp)));
check('真正的 git push 仍被擋', denied(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git push origin HEAD'), tmp)));
check('真正的 git merge 仍被擋', denied(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git merge feat/x'), tmp)));
check('&& 串接的 git push 仍被擋', denied(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "wip: x" && git push'), tmp)));

console.log('\n[7] 已批准：狀態改成實作中之前擋改檔，放行 wip commit，擋交付 commit 與 push');
const apprEdit = run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile), tmp);
check('已批准 edit 主目錄的檔被擋，訊息提示先 --set 狀態=實作中', denied(apprEdit) && denyMsg(apprEdit).startsWith('[doit]') && denyMsg(apprEdit).includes('--set 狀態=實作中'), denyMsg(apprEdit));
check('已批准 edit worktree 的檔也被擋', denied(run(path.join(HOOKS, 'guard-edit.js'), editEvent(wtSrcFile()), tmp)));
check('wip commit 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "wip: 步驟 1"'), tmp)));
check('wip 單引號放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent("git add -A && git commit -m 'wip: 步驟 1'"), tmp)));
check('wip heredoc 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "$(cat <<\'EOF\'\nwip: 步驟 2\n\n細節\nEOF\n)"'), tmp)));
check('交付 commit 被擋', denied(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "feat: paging"'), tmp)));
check('heredoc 非 wip 被擋', denied(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "$(cat <<\'EOF\'\nfeat: paging\nEOF\n)"'), tmp)));
check('第二個 -m 才是 wip 仍被擋', denied(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "feat: paging" -m "wip: 假的"'), tmp)));
check('wip 之後再串一個交付 commit 被擋', denied(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "wip: a" && git commit -m "feat: b"'), tmp)));
check('兩個 wip commit 串接放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "wip: a" && git commit -m "wip: b"'), tmp)));
check('wip 訊息裡有 git commit 字樣放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "wip: 修 git commit hook"'), tmp)));
check('wip -am 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -am "wip: 步驟 1"'), tmp)));
check('wip --message= 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit --message="wip: 步驟 1"'), tmp)));
check('--set 值含換行被拒', runLog(['--set', '下一步=a\n狀態: 完成'], tmp).code !== 0 && /狀態: 已批准/.test(taskText()));
check('有進行中任務時 --new 被拒', runLog(['--new', 'another'], tmp).code !== 0 && /add-paging/.test(taskPath()));
for (const c of ['git switch -c fix/push-id-padding', 'git checkout -b feat/merge-helper', 'git checkout -b fix/commit-msg', 'git log --grep push', 'git branch -d old-merge', 'cat .git/config push']) {
  check(`子指令不是 push／merge／commit 就放行：${c}`, allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent(c), tmp)));
}
for (const c of ['git -C . push', 'git -c user.name=x push origin HEAD', '/usr/bin/git push', 'git.exe merge feat/x', 'git --no-pager commit -m "feat: x"']) {
  check(`帶全域選項或路徑的 git 仍被擋：${c}`, denied(run(path.join(HOOKS, 'guard-commit.js'), bashEvent(c), tmp)));
}
check('push 被擋', denied(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git push origin feat/x'), tmp)));
check('merge 被擋', denied(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git merge feat/x'), tmp)));
runLog(['--set', '狀態=實作中'], tmp);
check('實作中 edit worktree 的檔放行', allowed(run(path.join(HOOKS, 'guard-edit.js'), editEvent(wtSrcFile()), tmp)));
check('實作中 edit 主目錄的檔被擋', denied(run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile), tmp)));
runLog(['--set', '狀態=待審查'], tmp);
check('待審查 edit worktree 的檔放行（修審查意見）', allowed(run(path.join(HOOKS, 'guard-edit.js'), editEvent(wtSrcFile()), tmp)));
check('待審查 交付 commit 仍被擋', denied(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "feat: paging"'), tmp)));

console.log('\n[8] 完成：全部放行');
closeDone(tmp);
check('交付 commit 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "feat: paging"'), tmp)));
check('--allow-empty 交付 commit 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit --allow-empty -m "feat: paging"'), tmp)));
check('push 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git push'), tmp)));
check('stop 放行', allowed(run(path.join(HOOKS, 'guard-stop.js'), stopEvent(false), tmp)));
const s2 = run(path.join(HOOKS, 'session-start.js'), startEvent(), tmp);
check('session-start 無提示', s2.code === 0 && !s2.out.trim());
runLog(['--set', '狀態=待審查', '--set', '下一步=修交付 commit 失敗：pre-commit'], tmp);
check('完成後改回待審查：交付 commit 被擋', denied(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "feat: paging"'), tmp)));
runLog(['--set', '狀態=完成', '--set', '下一步=無（已完成）'], tmp);
check('再改回完成：交付 commit 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "feat: paging"'), tmp)));

console.log('\n[9] 無人看管低風險例外（v0.3 預留）');
runLog(['--new', 'auto-low', '--set', '等級=低', '--set', '無人看管=是', '--set', '下一步=x'], tmp);
check('探索中但 auto+低 → edit 放行', allowed(run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile), tmp)));
runLog(['--set', '等級=中'], tmp);
check('auto+中 → edit 被擋', denied(run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile), tmp)));
runLog(['--close', '中止', '[停止] 測試結束'], tmp);

console.log('\n[10] 改狀態沒帶下一步 → 下一步清空');
const nextStep = () => (taskText().match(/^下一步: ?(.*)$/m) || [])[1];
runLog(['--new', 'next-step', '--set', '下一步=探索'], tmp);
runLog(['--set', '狀態=待使用者'], tmp);
check('改狀態沒帶下一步 → 下一步變空', nextStep() === '', nextStep());
check('下一步被清空後 stop 被擋', (run(path.join(HOOKS, 'guard-stop.js'), stopEvent(false), tmp).json || {}).decision === 'block');
runLog(['--set', '狀態=待批准', '--set', '下一步=等使用者批准計畫 v1'], tmp);
check('改狀態同時帶下一步 → 保留新值', nextStep() === '等使用者批准計畫 v1', nextStep());
runLog(['--set', '下一步=開分支', '--set', '狀態=已批准'], tmp);
check('下一步寫在狀態前面也保留', nextStep() === '開分支', nextStep());
runLog(['--set', '狀態=已批准'], tmp);
check('狀態值沒變 → 不清空', nextStep() === '開分支', nextStep());
closeDone(tmp);
check('--close 完成 → 不清空', nextStep() === '開分支', nextStep());
check('--help 說明改狀態會清空下一步', /下一步會被清空/.test(help.out));
// 規則文字：每個 `--set 狀態=` 範例或訊息同一行都要帶 `下一步=`（--close 不在此列）
const walkMd = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walkMd(path.join(d, e.name)) : e.name.endsWith('.md') ? [path.join(d, e.name)] : []);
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
textCheck('plan-format 任務檔結構：有 worktree 欄、分支由 --new 填、指標是 sessions、舊格式相容一句', planFmt,
  ['\n分支: <類型>/<slug>\nworktree: .doit/worktrees/<日期>-<slug>\n', '`.doit/sessions/<session id>`', '由 `log.js --new` 建立時填', '相對主目錄的路徑', '設定 `worktree=off`（預設），或 `auto` 而主目錄沒被佔用時，`--new` 不建 worktree，`worktree` 欄空白、`分支: 尚未建立`', '`.doit/ACTIVE` 指向、沒有 `worktree` 欄的舊格式任務也照這個規則做完，差別是它對所有 session 生效'],
  ['分支: 尚未建立 |']);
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
  [...claimRules, '`git worktree list`', '`git -C <worktree> branch --show-current` 等於「分支」欄', '`git -C <worktree> merge-base --is-ancestor <sha> HEAD`', '`git -C <worktree> status --porcelain`', 'worktree 不見了', '沒有 worktree 的任務（`worktree` 欄空白，含舊格式任務）照舊在主目錄檢查'],
  ['工作目錄']);
textCheck('plan-format「接續檢查」：--claim 規則與 worktree 檢查，舊格式照舊', namedSec(planFmt, '接續檢查'),
  [...claimRules, '`git worktree list`', '`git -C <worktree> branch --show-current`', '`git -C <worktree> merge-base --is-ancestor <起始SHA> HEAD`', '`git -C <worktree> status --porcelain`', '不見了算差異，問使用者', '沒有 worktree 的任務（`worktree` 欄空白，含舊格式任務）'],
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
const legacyLines = ['skills', 'agents'].flatMap((d) => walkMd(path.join(PLUGIN, d))).flatMap((f) => fs.readFileSync(f, 'utf8').split(/\r?\n/)
  .map((l, i) => [l, `${path.relative(PLUGIN, f)}:${i + 1}`]).filter(([l]) => l.includes('尚未建立') || l.includes('.doit/ACTIVE')));
check('doit/skills、doit/agents 下的「尚未建立」與 .doit/ACTIVE 只出現在舊格式相容說明', legacyLines.length > 0 && legacyLines.every(([l]) => l.includes('舊格式')), legacyLines.filter(([l]) => !l.includes('舊格式')).map(([, at]) => at).join(', '));

console.log('\n[10c] 文件與版號對齊 worktree 與多 session');
const rootReadme = rootReadmeLines.join('\n');
const pluginReadme = fs.readFileSync(path.join(PLUGIN, 'README.md'), 'utf8');
const subSec = (t, title) => (t.split(new RegExp(`^### ${title}`, 'm'))[1] || '').split(/^##+ /m)[0];
const limits = (rootReadme.split('剩餘限制：')[1] || '').split('```')[0];
const oldHookText = ['已批准但未開分支', '分支尚未建立', '工作目錄要乾淨', '有未完成任務時提示'];
textCheck('根 README「回退到舊版」：舊 hooks 只讀 .doit/ACTIVE 全部放行、資料不遺失、退版前後與升級各怎麼做', subSec(rootReadme, '回退到舊版'),
  ['只讀 `.doit/ACTIVE`', '會被當成不存在，hooks 全部放行', '不會遺失', '先把未結束任務做完或中止', '`git worktree remove <路徑>` 後在主目錄 checkout 該分支，把任務檔名寫進 `.doit/ACTIVE`', '照舊規則做完（對所有 session 生效、在主目錄的分支上做）']);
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
const design0 = (designText.split(/^## 0\. /m)[1] || '').split(/^## /m)[0];
textCheck('workflow-design 第 0 節列出 sessions 指標、worktree、hooks 只管擁有任務的 session、--claim，剩餘限制與 README 一致', design0,
  ['`.doit/sessions/<session id>`', '`.doit/worktrees/<任務檔名>`', 'hooks 只管擁有任務的 session', '`log.js --claim <任務檔名>`', '在 `/doit:resume` 接手之前，新 session 不受 hooks 限制', '只檢查 `git commit` 的目標目錄', ...dirtyLimitText],
  ['分支尚未建立', '工作目錄要乾淨', '只檢查擁有任務的 session 的任務 worktree']);
const designLegacy = designText.split(/^## 0\. /m)[0].split(/\r?\n/).concat((designText.split(/^## 1\. /m)[1] || '').split(/\r?\n/))
  .filter((l) => /ACTIVE|開分支/.test(l) && !/實作現況|第 0 節/.test(l));
check('workflow-design 第 0 節以外提到 ACTIVE 或開分支的行都註明實作現況或指向第 0 節（Hooks 表由表後一句註明）',
  designLegacy.every((l) => l.startsWith('| `')) && designText.includes('表中的「ACTIVE 任務」在實作現況是「這個 session 自己的任務」'), JSON.stringify(designLegacy));
check('plugin.json 版號是 0.2.25', JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8')).version === '0.2.25');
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

console.log('\n[11] commit guard：gh pr merge 與 bash -c／pwsh -Command 內的 git');
const gc = (c) => run(path.join(HOOKS, 'guard-commit.js'), bashEvent(c), tmp);
runLog(['--new', 'shell-wrap', '--set', '下一步=x'], tmp);
runLog(['--set', '狀態=待批准', '--set', '下一步=等批准'], tmp);
check('鎖定狀態 bash -c 內的 wip commit 被擋', denied(gc(`bash -c "git commit -m 'wip: x'"`)));
runLog(['--set', '狀態=已批准', '--set', '下一步=實作'], tmp);
for (const c of ['gh pr merge 12', 'bash -c "git push"', "sh -c 'git merge x'", 'pwsh -Command "git push"', `bash -c "git commit -m 'feat: x'"`,
  'bash -l -c "git push"', "powershell.exe -NoProfile -Command 'git push'", 'bash -c "sh -c \\"git push\\""',
  // 帶引號的選項值不能把後面的子指令吃掉或擋住
  'git --git-dir "x/.git" push', 'gh --repo "o/r" pr merge 12', 'bash --rcfile "x" -c "git push"']) {
  check(`未完成時被擋：${c}`, denied(gc(c)));
}
for (const c of [`bash -c "git commit -m 'wip: x'"`, 'bash -c "git status"', 'gh pr view', 'gh pr create --fill', `node log.js "[紀錄] 擋 bash -c 'git push' 與 gh pr merge"`]) {
  check(`已批准時放行：${c}`, allowed(gc(c)));
}
check('gh pr merge 的拒絕訊息是 [doit] 開頭', /^\[doit\].*gh pr merge/.test(((gc('gh pr merge 12').json || {}).hookSpecificOutput || {}).permissionDecisionReason || ''));
closeDone(tmp);
check('任務完成後 gh pr merge 放行', allowed(gc('gh pr merge 12')));
check('任務完成後 bash -c "git push" 放行', allowed(gc('bash -c "git push"')));

fs.rmSync(tmp, { recursive: true, force: true });
done();
