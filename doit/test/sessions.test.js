#!/usr/bin/env node
'use strict';
// session 級 hooks 隔離、--claim 接手、nosession 共用任務、symlink/junction 路徑、殘留 ACTIVE 忽略、使用者自建 git worktree 天然隔離。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { HOOKS, STATE, check, done, run, runLog, git, denied, allowed, denyMsg, closeDone, mkRepo, tname, ptr, ptrText, tfile, fieldOf } = require('./helpers');

const editEvent = (file, cwd, extra) => ({ hook_event_name: 'PreToolUse', tool_name: 'Edit', cwd, tool_input: { file_path: file, old_string: 'a', new_string: 'b' }, ...extra });
const bashEvent = (command, cwd, extra) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...extra });
const stopEvent = (active, cwd, extra) => ({ hook_event_name: 'Stop', cwd, stop_hook_active: !!active, ...extra });
const startEvent = (cwd, extra) => ({ hook_event_name: 'SessionStart', cwd, source: 'startup', ...extra });

console.log('\n[14] 一個目錄一次一個任務、session 隔離與 --claim 接手');
const mt = mkRepo('doit-sess-');
const mtHead = git(['rev-parse', 'HEAD'], mt).stdout.trim();
const mtBranch = git(['branch', '--show-current'], mt).stdout.trim();

const nA = runLog(['--new', 'a', '--set', '類型=fix', '--set', '下一步=探索'], mt, 'A');
check('A --new a 成功，分支為「尚未建立」、輸出任務目錄、無 worktree 欄',
  nA.code === 0 && nA.out.includes('分支: 尚未建立\n') && nA.out.includes('任務目錄: ') &&
  fieldOf(tfile('a', mt), '分支') === '尚未建立' && fieldOf(tfile('a', mt), 'worktree') === undefined &&
  fieldOf(tfile('a', mt), '起始SHA') === mtHead && fieldOf(tfile('a', mt), 'base') === mtBranch, nA.out + nA.err);
check('git status 乾淨（.doit/ 被排除）', git(['status', '--porcelain'], mt).stdout.trim() === '');

const nB = runLog(['--new', 'b'], mt, 'B');
check('同目錄已有 A 的未結束任務 → B --new 被拒（提示自行用 git worktree add），不留任務檔',
  nB.code === 1 && nB.err.includes(tname('a')) && nB.err.includes('git worktree add') && !fs.existsSync(tfile('b', mt)), nB.err);
check('worktree 設定鍵已被移除（--config worktree=auto 被拒）', runLog(['--config', 'worktree=auto'], mt).code === 1);
fs.writeFileSync(path.join(mt, STATE, 'config.json'), '{"commit":"on","worktree":"off"}');
check('舊版 config.json 殘留 worktree 鍵仍可正常讀取（升級不報錯）', runLog(['--config'], mt).code === 0 && !runLog(['--config'], mt).out.includes('worktree:'));
fs.rmSync(path.join(mt, STATE, 'config.json'), { force: true });

// 沒有任務的 session C 不受 hooks 限制
check('A 探索中改專案檔被擋', denied(run(path.join(HOOKS, 'guard-edit.js'), editEvent(path.join(mt, 'src', 'a.js'), mt, { session_id: 'A' }), mt)));
check('沒有任務的 C 改專案檔、commit、push 皆放行',
  allowed(run(path.join(HOOKS, 'guard-edit.js'), editEvent(path.join(mt, 'src', 'a.js'), mt, { session_id: 'C' }), mt)) &&
  allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git commit -m "feat: x"', mt, { session_id: 'C' }), mt)) &&
  allowed(run(path.join(HOOKS, 'guard-commit.js'), bashEvent('git push', mt, { session_id: 'C' }), mt)));

const trEmpty = path.join(mt, STATE, 'empty-transcript.jsonl');
fs.writeFileSync(trEmpty, '');
runLog(['--set', '狀態=待使用者'], mt, 'A');
check('A 下一步空白 → guard-stop 依自己指標擋（即使對話紀錄是空的）', (run(path.join(HOOKS, 'guard-stop.js'), stopEvent(false, mt, { session_id: 'A', transcript_path: trEmpty }), mt).json || {}).decision === 'block');
check('沒有任務的 C → guard-stop 放行', allowed(run(path.join(HOOKS, 'guard-stop.js'), stopEvent(false, mt, { session_id: 'C', transcript_path: trEmpty }), mt)));

// --show 與 --claim
const shC = runLog(['--show'], mt, 'C');
check('C --show 回「無進行中任務」並列出可接手的 a',
  shC.code === 0 && shC.out.includes('無進行中任務') && shC.out.includes(`${tname('a')}（狀態「待使用者」）`), shC.out);
check('--claim 不帶名稱失敗並列出可接手任務', runLog(['--claim'], mt, 'C').err.includes(tname('a')));
check('--claim 不存在的名稱失敗', runLog(['--claim', 'nope.md'], mt, 'C').code === 1);
const cA = runLog(['--claim', tname('a')], mt, 'C');
check('C --claim a 成功：指標轉到 C，A 指標刪除', cA.code === 0 && ptrText('C', mt) === tname('a') && ptrText('A', mt) === null, cA.out + cA.err);
check('接手後 A --set 失敗、C --set 成功', runLog(['--set', '下一步=x'], mt, 'A').code === 1 && runLog(['--set', '下一步=接手後繼續'], mt, 'C').code === 0);

// 兩個指標指向同一任務（--claim 中斷）：session-start 只列一次，重跑 --claim 清掉另一個
fs.writeFileSync(ptr('A', mt), tname('a') + '\n');
const ssDup = (run(path.join(HOOKS, 'session-start.js'), startEvent(mt, { session_id: 'X' }), mt).json || { hookSpecificOutput: {} }).hookSpecificOutput.additionalContext || '';
check('兩個 sessions 指標指向同一任務時 session-start 只列一次', ssDup.split(`- ${tname('a')}：`).length === 2, ssDup);
const cRe = runLog(['--claim', tname('a')], mt, 'A');
check('重跑 --claim 後只剩 A 的指標', cRe.code === 0 && ptrText('A', mt) === tname('a') && ptrText('C', mt) === null, cRe.out + cRe.err);

// 結束後可改回待審查，且 --claim 已結束任務失敗；再 --new 可換掉自己舊指標
closeDone(mt, 'A');
check('--claim 已結束的任務失敗', runLog(['--claim', tname('a')], mt, 'C').code === 1);
check('結束後原 session 可改回待審查', runLog(['--set', '狀態=待審查', '--set', '下一步=修交付'], mt, 'A').code === 0);
closeDone(mt, 'A');
const nA2 = runLog(['--new', 'a2', '--set', '下一步=探索'], mt, 'A');
check('自己指標指向已結束任務 → --new 換掉舊指標', nA2.code === 0 && ptrText('A', mt) === tname('a2'), nA2.err);
runLog(['--close', '中止'], mt, 'A');

// session id 不合法或過長 → 落到 nosession（共用任務）
const nBad = runLog(['--new', 'c', '--set', '下一步=探索'], mt, 'a/b');
check('session id 不合法 → 指標落到 nosession，不能被 --claim', nBad.code === 0 && ptrText('nosession', mt) === tname('c') && runLog(['--claim', tname('c')], mt, 'A').code === 1);
check('nosession 共用任務對所有 session 生效（任何 session 改檔都被擋）', denied(run(path.join(HOOKS, 'guard-edit.js'), editEvent(path.join(mt, 'src', 'a.js'), mt, { session_id: 'X' }), mt)));
runLog(['--close', '中止'], mt, 'X');
fs.rmSync(mt, { recursive: true, force: true });

console.log('\n[15] 使用者自行用 git worktree add 開第二個工作目錄：兩邊 .doit/ 天生完全隔離');
const mainR = mkRepo('doit-userwt-main-');
const userWt = path.join(os.tmpdir(), `doit-userwt-sub-${process.pid}-${Date.now()}`);
const addWt = git(['worktree', 'add', '-q', '-b', 'feat/user-wt', userWt], mainR);
check('使用者自行 git worktree add 成功', addWt.status === 0, addWt.stderr);

const uMainNew = runLog(['--new', 'main-task', '--set', '下一步=探索'], mainR, 'S1');
const uWtNew = runLog(['--new', 'wt-task', '--set', '下一步=探索'], userWt, 'S2');
check('主目錄與使用者 worktree 各自 --new 都成功（互不佔用）', uMainNew.code === 0 && uWtNew.code === 0, uMainNew.err + uWtNew.err);
check('兩邊各有獨立 .doit/tasks/ 且互不包含對方任務',
  fs.existsSync(tfile('main-task', mainR)) && !fs.existsSync(tfile('wt-task', mainR)) &&
  fs.existsSync(tfile('wt-task', userWt)) && !fs.existsSync(tfile('main-task', userWt)));
check('兩邊 git status 皆乾淨（共用 info/exclude 同時排除 .doit/）',
  git(['status', '--porcelain'], mainR).stdout.trim() === '' && git(['status', '--porcelain'], userWt).stdout.trim() === '');

runLog(['--set', '分支=feat/user-wt', '--set', '狀態=實作中', '--set', '下一步=實作'], userWt, 'S2');
check('主目錄探索中改檔被擋，同時使用者 worktree 實作中改檔放行',
  denied(run(path.join(HOOKS, 'guard-edit.js'), editEvent(path.join(mainR, 'src', 'a.js'), mainR, { session_id: 'S1' }), mainR)) &&
  allowed(run(path.join(HOOKS, 'guard-edit.js'), editEvent(path.join(userWt, 'src', 'a.js'), userWt, { session_id: 'S2' }), userWt)));

const ssMain = (run(path.join(HOOKS, 'session-start.js'), startEvent(mainR, { session_id: 'Z' }), mainR).json || { hookSpecificOutput: {} }).hookSpecificOutput.additionalContext || '';
const ssWt = (run(path.join(HOOKS, 'session-start.js'), startEvent(userWt, { session_id: 'Z' }), userWt).json || { hookSpecificOutput: {} }).hookSpecificOutput.additionalContext || '';
check('session-start 各自只列出自己目錄的任務',
  ssMain.includes(tname('main-task')) && !ssMain.includes(tname('wt-task')) &&
  ssWt.includes(tname('wt-task')) && !ssWt.includes(tname('main-task')), ssMain + ' || ' + ssWt);

git(['worktree', 'remove', '--force', userWt], mainR);
fs.rmSync(userWt, { recursive: true, force: true });
fs.rmSync(mainR, { recursive: true, force: true });

console.log('\n[16] symlink／junction 連結路徑與壞指標檔保護');
const jr = mkRepo('doit-link-');
runLog(['--new', 'j', '--set', '下一步=探索'], jr, 'A');
const jl = path.join(os.tmpdir(), `doit-junction-${process.pid}-${Date.now()}`);
let linked = false;
try { fs.symlinkSync(jr, jl, process.platform === 'win32' ? 'junction' : 'dir'); linked = true; } catch { /* 權限不足略過 */ }
if (linked) {
  const jEdit = (f) => run(path.join(HOOKS, 'guard-edit.js'), editEvent(f, jl, { session_id: 'A' }), jl);
  check('連結形式路徑改專案檔被擋', denied(jEdit(path.join(jl, 'src', 'a.js'))));
  check('連結形式路徑改 .doit/tasks/x.md 放行', allowed(jEdit(path.join(jl, STATE, 'tasks', 'x.md'))));
  const libT = require(path.join(HOOKS, 'lib.js'));
  check('realPath：不存在路徑解析最近既有祖先再接回', libT.realPath(path.join(jl, 'no', 'such.js')) === path.join(fs.realpathSync.native(jr), 'no', 'such.js'));
  try { fs.unlinkSync(jl); } catch { fs.rmdirSync(jl); }
}
// 不合法指標檔名（a.b）與壞指標內容（.）不 crash
fs.writeFileSync(ptr('a.b', jr), tname('j') + '\n');
fs.writeFileSync(ptr('BAD', jr), '.\n');
const libT = require(path.join(HOOKS, 'lib.js'));
check('sessions/ 下有 a.b 與內容為 . 的壞指標：listOpenTasks 只列合法的 j',
  libT.listOpenTasks(jr).map((p) => `${p.session}:${p.name}`).join(',') === `A:${tname('j')}`);
fs.rmSync(jr, { recursive: true, force: true });

console.log('\n[17] 殘留的 .doit/ACTIVE 不再被讀：沒有 sessions 指標時當成沒有任務');
const ac = mkRepo('doit-actonly-');
fs.mkdirSync(path.join(ac, STATE, 'tasks'), { recursive: true });
fs.writeFileSync(path.join(ac, STATE, 'tasks', 'old.md'), ['---', '狀態: 待批准', '等級: 中', '分支: 尚未建立', '下一步: 等批准', '---', '', '## 紀錄', ''].join('\n'));
fs.writeFileSync(path.join(ac, STATE, 'ACTIVE'), 'old.md\n');
check('只有 ACTIVE（待批准）時 X 改專案檔放行', allowed(run(path.join(HOOKS, 'guard-edit.js'), editEvent(path.join(ac, 'src', 'a.js'), ac, { session_id: 'X' }), ac)));
check('只有 ACTIVE 時 X 的 --show 印「無進行中任務」', runLog(['--show'], ac, 'X').out.includes('無進行中任務'));
check('只有 ACTIVE 時 session-start 無輸出', run(path.join(HOOKS, 'session-start.js'), startEvent(ac, { session_id: 'X' }), ac).out.trim() === '');
check('只有 ACTIVE 時 X --new 成功', runLog(['--new', 'x'], ac, 'X').code === 0 && ptrText('X', ac) === tname('x'));
fs.rmSync(ac, { recursive: true, force: true });

done();
