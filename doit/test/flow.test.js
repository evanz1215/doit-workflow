'use strict';
// 共用一個暫存 repo 依序跑 hooks 與 log.js 的流程：段落之間有狀態相依，不能拆開或重排。
// 單檔執行：node doit/test/flow.test.js

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { PLUGIN, HOOKS, LOG, STATE, check, done, envFor, run, runLog, git, mkRepo, denied, allowed, denyMsg, closeDone } = require('./helpers');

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
// extra 用來帶 session_id、cwd、agent_id 等欄位
const editEvent = (file, extra) => ({ hook_event_name: 'PreToolUse', tool_name: 'Edit', cwd: tmp, tool_input: { file_path: file, old_string: 'a', new_string: 'b' }, ...extra });
const bashEvent = (command, extra) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: tmp, tool_input: { command }, ...extra });
const stopEvent = (active, extra) => ({ hook_event_name: 'Stop', cwd: tmp, stop_hook_active: !!active, ...extra });
const startEvent = (extra) => ({ hook_event_name: 'SessionStart', cwd: tmp, source: 'startup', ...extra });

console.log('\n[1] 沒有任務時一律放行');
check('edit 放行', allowed(run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile), tmp)));
check('commit 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "x"'), tmp)));
check('stop 放行', allowed(run(path.join(HOOKS, 'guard-stop.js'), stopEvent(false), tmp)));
const s0 = run(path.join(HOOKS, 'session-start.js'), startEvent(), tmp);
check('session-start 無輸出', s0.code === 0 && !s0.out.trim());

console.log('\n[2] log.js --help / --new');
check('不認識的選項被拒', runLog(['--bogus'], tmp).code !== 0);
const help = runLog(['--help'], tmp).out;
check('標準 9：--help 列出 [未驗證 標準N] 與需使用者手動確認的豁免規則',
  help.includes('[未驗證 標準N]') && help.includes('需使用者手動確認') && help.includes('使用者確認「原話」'), help);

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
const n = runLog(['--new', 'Add Paging', '--set', '類型=feat', '--set', 'base=main', '--set', '下一步=探索'], tmp);
check('建立成功並輸出任務目錄', n.code === 0 && n.out.includes('任務目錄: '), n.out + n.err);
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
check('--new-report 骨架 13 節順序固定，含「具體走一遍」「可能的追問」',
  (reportText.match(/^## .+$/gm) || []).join('｜') === ['分析目標', '結論', '職責', '對外介面', '誰在用', '運作流程', '具體走一遍', '依賴', '邊界與風險', '測試', '依據', '可能的追問', '不確定的地方'].map((s) => `## ${s}`).join('｜'), reportText);
check('--new-report 不動指標，報告被 git 排除', fs.readFileSync(POINTER, 'utf8') === activeBefore && git(['status', '--porcelain'], tmp).stdout.trim() === '');
check('--new-report 重複會失敗、沒給 slug 被拒', runLog(['--new-report', 'Breakpoints Store'], tmp).code !== 0 && runLog(['--new-report'], tmp).code !== 0);
check('任務檔以「## 紀錄」結尾且有建立行', /## 紀錄\n\[[\d\- :]+\] \[紀錄\] 任務建立\n$/.test(taskText()), JSON.stringify(taskText().slice(-80)));

console.log('\n[3] 探索中：擋改檔、擋 commit、擋 stop（下一步空）');
check('edit 專案檔被擋', denied(run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile), tmp)));
check('edit 任務檔放行', allowed(run(path.join(HOOKS, 'guard-edit.js'), editEvent(taskPath()), tmp)));
check('edit 反斜線路徑也被擋', denied(run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile.replace(/\//g, '\\')), tmp)));
check('edit 專案外檔案放行', allowed(run(path.join(HOOKS, 'guard-edit.js'), editEvent(outsideFile), tmp)));
const outsideDir = path.join(os.tmpdir(), 'doit-outside-repo-' + process.pid);
check('探索中 git -C <專案外目錄> commit 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent(`git -C "${outsideDir}" commit -m "init"`), tmp)));
check('探索中 git -C <專案外目錄> push 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent(`git -C "${outsideDir}" push origin main`), tmp)));
check('探索中專案外 commit 串接專案內 push 仍被擋', denied(run(path.join(HOOKS, 'guard-commit.js'), bashEvent(`git -C "${outsideDir}" commit -m "init" && git push`), tmp)));
check('探索中專案外 commit 串接 gh pr merge 仍被擋', denied(run(path.join(HOOKS, 'guard-commit.js'), bashEvent(`git -C "${outsideDir}" commit -m "init" && gh pr merge 1`), tmp)));
check('探索中 bash -c 內專案外 commit 放行', allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent(`bash -c 'git -C "${outsideDir}" commit -m "init"'`), tmp)));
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
check('標準 16：只有 --prompt reviewer／verifier（會記派工行）→ 擋',
  stopBlockedBy([`${LJ} --prompt reviewer`]) && stopBlockedBy([`${LJ} --prompt verifier --rereview r1`]));
check('標準 16：只有 --prompt implementer／plan-critic → 放行', allowed(stopWith([`${LJ} --prompt implementer --step 1`, `${LJ} --prompt plan-critic`])));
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
runLog(['--set', '計畫版本=1', '--set', '狀態=待批准'], tmp);
check('狀態變更自動留紀錄', /\[紀錄\] 狀態 → 待批准/.test(taskText()));
const lessons = runLog(['--lessons'], tmp);
check('--lessons 印出兩個標題', lessons.code === 0 && /專案教訓/.test(lessons.out) && /全域教訓/.test(lessons.out), lessons.out);
check('[證據 基準] 是合法標籤', runLog(['[證據 基準] npm test 無新失敗'], tmp).code === 0);
check('[證據 標準1 基準側] 編號後接說明是合法標籤', runLog(['[證據 標準1 基準側] 修改前 build 出 CS0649'], tmp).code === 0);
check('[證據 標準2（修改後）] 全形括號說明是合法標籤', runLog(['[證據 標準2（修改後）] 0 個 CS0649'], tmp).code === 0);
check('[證據 隨便] 仍被拒', runLog(['[證據 隨便] x'], tmp).code !== 0);
check('[審查 plan-critic @v1] 是合法標籤', runLog(['[審查 plan-critic @v1] 結論：可送批准'], tmp).code === 0);
check('[審查 verifier @HEAD] 是合法標籤', runLog(['[審查 verifier @HEAD] 結論：通過', '[審查 verifier] [major] 邊界輸入 null 靜默吞錯 → 已修正'], tmp).code === 0);
check('[審查] 沒有審查者名稱被拒', runLog(['[審查] 結論：可合併'], tmp).code !== 0);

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
// 派工 prompt 改成讀檔指示後：讀指定的那個 prompt 檔不算碰到 .doit，其餘照算
const readHint = (p) => `先用 Read 讀 ${p}：這是 log.js 機械組裝的完整派工說明，照它做。這是 .doit/ 底下你唯一可以讀的檔；讀不到就回報受阻，不要讀 .doit/ 的其他檔案。\n`;
const toolResult = (id, text, parent) => JSON.stringify({ type: 'user', parent_tool_use_id: parent, message: { content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }] }] } });
fs.writeFileSync(fakeLog, [
  asst([{ type: 'tool_use', id: 'B1', name: 'Agent', input: { subagent_type: 'doit:reviewer', prompt: readHint('C:\\p\\.doit\\prompts\\reviewer-1.md') } }]),
  asst([{ type: 'tool_use', id: 'R1', name: 'Read', input: { file_path: 'c:/p/.doit/prompts/reviewer-1.md' } }], 'B1'),
  toolResult('R1', '計畫在 C:\\p\\.doit\\tasks\\x.md', 'B1'),
  asst([{ type: 'tool_use', id: 'R2', name: 'Read', input: { file_path: 'C:\\p\\.doit\\prompts\\reviewer-0.md' } }], 'B1'),
  asst([{ type: 'tool_use', id: 'R3', name: 'Read', input: { file_path: 'C:\\p\\.doit\\tasks\\x.md' } }], 'B1'),
  asst([{ type: 'tool_use', id: 'B2', name: 'Agent', input: { subagent_type: 'doit:verifier', prompt: readHint('C:\\p\\.doit\\prompts\\verifier-1.md') + '另外記得看 a.js' } }]),
  asst([{ type: 'tool_use', id: 'V1', name: 'Read', input: { file_path: 'C:\\p\\.doit\\prompts\\verifier-1.md' } }], 'B2'),
  toolResult('V1', '## 驗收標準\n| 1 | … |', 'B2'),
].join('\n') + '\n');
const an2 = spawnSync(process.execPath, [path.join(PLUGIN, 'test', 'analyze-log.js'), fakeLog], { encoding: 'utf8' });
check('讀檔指示：subagent 讀指定的 prompt 檔不算碰到 .doit（斜線與磁碟代號大小寫不同仍視為同檔），讀別的 prompt 檔或任務檔照算', an2.status === 0 && /subagent 碰到 \.doit：2 次（doit:reviewer:Read、doit:reviewer:Read）/.test(an2.stdout), an2.stdout + an2.stderr);
check('讀檔指示：prompt 檔內容含任務檔路徑算審查 prompt 指向任務檔，不含不算', /審查 prompt 指向任務檔：1 次（doit:reviewer）/.test(an2.stdout), an2.stdout);
check('讀檔指示後面被加字另計', /讀檔指示後被加字：1 次（doit:verifier）/.test(an2.stdout), an2.stdout);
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

// 教訓配號：另開 repo 與暫存 HOME，不碰上面的教訓檔與真實的 ~/.doit
const lrepo = mkRepo('doit-lesson-');
const lhome = fs.mkdtempSync(path.join(os.tmpdir(), 'doit-home-'));
const lessonIn = (scope, input) => {
  const r = spawnSync(process.execPath, [LOG, '--lesson', scope], { cwd: lrepo, encoding: 'utf8', input, env: envFor(null, { HOME: lhome, USERPROFILE: lhome }) });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const plFile = path.join(lrepo, STATE, 'LESSONS.md');
const glFile = path.join(lhome, '.doit', 'LESSONS.md');
lessonIn('project', '### P-001 第一條\n- 預防規則：a\n');
const plBefore = fs.readFileSync(plFile, 'utf8');
const dup = lessonIn('project', '### P-001 重複\n');
check('--lesson 同編號寫第二次被拒、給下一號與 --lesson-bump', dup.code === 1 && /P-002/.test(dup.err) && /--lesson-bump/.test(dup.err), dup.err);
check('--lesson 重複被拒時檔案不變', fs.readFileSync(plFile, 'utf8') === plBefore);
const wrongScope = lessonIn('project', '### G-005 範圍錯\n');
check('--lesson project 寫 G- 編號被拒、指出要用 P-', wrongScope.code === 1 && /P-/.test(wrongScope.err) && /G-005/.test(wrongScope.err), wrongScope.err);
lessonIn('project', '### P-003 跳號\n');
const auto1 = lessonIn('project', '### 新的坑\n- 預防規則：b\n');
check('--lesson 沒編號的標題配到最大號 +1', auto1.code === 0 && /^### P-004 新的坑$/m.test(fs.readFileSync(plFile, 'utf8')) && /P-004/.test(auto1.out), auto1.err + auto1.out);
const auto2 = lessonIn('project', '### 甲\n- x\n\n### 乙\n- y\n');
const plText = fs.readFileSync(plFile, 'utf8');
check('--lesson 一次兩個沒編號的標題連號', auto2.code === 0 && /^### P-005 甲$/m.test(plText) && /^### P-006 乙$/m.test(plText) && /P-005/.test(auto2.out) && /P-006/.test(auto2.out), auto2.err + plText.slice(-120));
lessonIn('global', '### G-007 既有\n');
const gAuto = lessonIn('global', '### 全域新坑\n');
check('--lesson global 沒編號配 G- 號', gAuto.code === 0 && /^### G-008 全域新坑$/m.test(fs.readFileSync(glFile, 'utf8')) && /G-008/.test(gAuto.out), gAuto.err + gAuto.out);
const gWrong = lessonIn('global', '### P-001 範圍錯\n');
check('--lesson global 寫 P- 編號被拒、給 G-009', gWrong.code === 1 && /G-009/.test(gWrong.err), gWrong.err);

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
check('已批准但還沒開分支 edit 被擋，訊息提示開分支與 --set 狀態=實作中', denied(apprEdit) && denyMsg(apprEdit).startsWith('[doit]') && denyMsg(apprEdit).includes('開分支') && denyMsg(apprEdit).includes('--set 狀態=實作中'), denyMsg(apprEdit));
runLog(['--set', '分支=feat/add-paging'], tmp);
const apprEdit2 = run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile), tmp);
check('已批准且已有分支但尚未改實作中 edit 仍被擋，訊息提示 --set 狀態=實作中', denied(apprEdit2) && denyMsg(apprEdit2).includes('--set 狀態=實作中'), denyMsg(apprEdit2));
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
check('實作中 edit 專案檔放行', allowed(run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile), tmp)));
runLog(['--set', '狀態=待使用者', '--set', '下一步=使用者決定步驟 1 受阻的處理方式'], tmp);
const pausedEdit = run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile), tmp);
check('實作中途停在待使用者：edit 被擋，訊息叫回到停下前的狀態、不說計畫尚未批准',
  denied(pausedEdit) && denyMsg(pausedEdit).includes('狀態=實作中') && !denyMsg(pausedEdit).includes('計畫尚未批准'), denyMsg(pausedEdit));
const pausedWip = run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "wip: x"'), tmp);
check('實作中途停在待使用者：wip commit 被擋，訊息寫任務暫停中', denied(pausedWip) && denyMsg(pausedWip).includes('任務暫停中'), denyMsg(pausedWip));
runLog(['--set', '狀態=實作中', '--set', '下一步=步驟 1'], tmp);
// 實作中改做法回階段 3：計畫 v2 待批准不算暫停，不能叫 agent 設回實作中
runLog(['--set', '計畫版本=2', '--set', '狀態=待批准', '--set', '下一步=等使用者批准計畫 v2'], tmp);
const replanEdit = run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile), tmp);
check('計畫 v2 待批准（進過實作中）：edit 被擋，訊息說計畫尚未批准、不叫設回實作中',
  denied(replanEdit) && denyMsg(replanEdit).includes('計畫尚未批准') && !denyMsg(replanEdit).includes('狀態=實作中'), denyMsg(replanEdit));
const replanWip = run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "wip: x"'), tmp);
check('計畫 v2 待批准：wip commit 被擋，訊息說計畫尚未批准', denied(replanWip) && denyMsg(replanWip).includes('計畫尚未批准'), denyMsg(replanWip));
runLog(['--set', '狀態=待使用者', '--set', '下一步=問使用者 v2 的疑問'], tmp);
check('計畫 v2 未批准時停在待使用者：edit 訊息仍是計畫尚未批准',
  denyMsg(run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile), tmp)).includes('計畫尚未批准'));
runLog(['--set', '批准=v2「照 v2 做」', '--set', '狀態=實作中', '--set', '下一步=步驟 1', '[批准 v2] 「照 v2 做」'], tmp);
runLog(['--set', '狀態=待審查'], tmp);
check('待審查 edit 專案檔放行（修審查意見）', allowed(run(path.join(HOOKS, 'guard-edit.js'), editEvent(srcFile), tmp)));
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

console.log('\n[12] log.js 動作選項互斥：衝突時在寫任何東西之前報錯');
const nx = runLog(['--new', 'opt-conflict', '--set', '類型=fix', '[紀錄] y'], tmp);
check('--new 可帶 --set 與紀錄行', nx.code === 0 && /\[紀錄\] y/.test(taskText()) && /^類型: fix$/m.test(taskText()), nx.err);
fs.appendFileSync(taskPath(), ['', '## 計畫 v1', '', '### 實作步驟', '| 步 | 做什麼 | 改哪些檔案 | 依賴 | 這一步的驗證 | 對應標準 |', '|---|---|---|---|---|---|',
  '| 1 | 改 a.js | `src/a.js` | 無 | `node a.js` | 1 |', ''].join('\n'));
const stateFiles = () => fs.readdirSync(path.join(tmp, STATE), { recursive: true }).map(String).sort().join('\n');
const conflicts = [
  [['--set', '下一步=X', '[紀錄] y', '--snapshot', 'p1'], ['--snapshot', '--set']],
  [['--set', '分支=feat/x', '--set', '狀態=實作中', '--prompt', 'implementer', '--step', '1'], ['--prompt', '--set']],
  [['--snapshot', 'a', '--diff-check', 'a'], ['--snapshot', '--diff-check']],
  [['--show', '--lessons'], ['--show', '--lessons']],
  [['--set', '下一步=X', '--step', '1'], ['--step', '--prompt']],
  [['--snapshot', 'r1', '--allow', 'a'], ['--allow', '--diff-check']],
  [['--lesson', 'project', '--hit'], ['--hit', '--lesson-bump']],
  [['--set', '下一步=X', '--note', 'x'], ['--note', '--snapshot']],
  [['--diff-check', 'r1', '--note', 'x'], ['--note', '--snapshot']],
];
for (const [argv, names] of conflicts) {
  const beforeText = fs.readFileSync(taskPath());
  const beforeFiles = stateFiles();
  const r = runLog(argv, tmp);
  check(`衝突 exit 1、訊息列出 ${names.join(' 與 ')}、沒有寫任何東西：${argv.join(' ')}`,
    r.code === 1 && names.every((x) => r.err.includes(x)) && fs.readFileSync(taskPath()).equals(beforeText) && stateFiles() === beforeFiles, r.code + ' ' + r.err);
}
const twoCalls = runLog(['--set', '下一步=X', '--snapshot', 'p1'], tmp);
check('動作與 --set 併用的訊息叫人分開成兩次呼叫', twoCalls.err.includes('分開成兩次呼叫'), twoCalls.err);
const onlyWith = runLog(['--snapshot', 'r1', '--allow', 'a'], tmp);
check('修飾選項搭錯的訊息指出它只能搭哪個動作', /--allow 只能搭 --diff-check/.test(onlyWith.err), onlyWith.err);
for (const argv of [['--snapshot', 'r1', '--note', 'x'], ['--diff-check', 'r1', '--allow', 'a'], ['--prompt', 'implementer', '--step', '1', '--stdout'],
  ['--config', 'commit=off'], ['--timing', '--all'], ['--lesson-bump', 'project', 'P-003', '--hit']]) {
  const r = runLog(argv, tmp);
  check(`合法組合照舊成功：${argv.join(' ')}`, r.code === 0, r.err);
}
runLog(['--close', '中止', '[停止] 測試結束'], tmp);

fs.rmSync(tmp, { recursive: true, force: true });
done();
