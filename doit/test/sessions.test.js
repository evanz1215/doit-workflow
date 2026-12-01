#!/usr/bin/env node
'use strict';
// 一個 session 一個任務、每個任務一個 worktree、共用任務、hooks 依 session 判斷、殘留的 ACTIVE 不再被讀（[14]–[21]）。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { HOOKS, STATE, check, done, run, runLog, git, denied, allowed, denyMsg, closeDone, mkRepo, day, tname, fieldOf } = require('./helpers');

// 只放對話紀錄檔；各段的 repo 另用 mkRepo 建
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'doit-sessions-'));
// extra 用來帶 session_id、cwd、agent_id 等欄位
const editEvent = (file, extra) => ({ hook_event_name: 'PreToolUse', tool_name: 'Edit', cwd: tmp, tool_input: { file_path: file, old_string: 'a', new_string: 'b' }, ...extra });
const bashEvent = (command, extra) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: tmp, tool_input: { command }, ...extra });
const stopEvent = (active, extra) => ({ hook_event_name: 'Stop', cwd: tmp, stop_hook_active: !!active, ...extra });
const startEvent = (extra) => ({ hook_event_name: 'SessionStart', cwd: tmp, source: 'startup', ...extra });
// 擬真 jsonl：每行一個物件，工具指令放在 tool_use 的 input.command
let transcriptN = 0;
const transcript = (lines) => {
  const p = path.join(tmp, `transcript-${++transcriptN}.jsonl`);
  fs.writeFileSync(p, lines.map((l) => JSON.stringify(typeof l === 'string'
    ? { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: l } }] } }
    : l)).join('\n') + '\n');
  return p;
};
const LJ = 'node "C:/x/doit/tools/log.js"';

console.log('\n[14] 一個 session 一個任務、每個任務一個 worktree');
const mt = mkRepo('doit-multi-');
// git 自己看到的主目錄路徑（暫存目錄可能是短檔名或連結）
const mtTop = git(['rev-parse', '--show-toplevel'], mt).stdout.trim();
const ptr = (s, d = mt) => path.join(d, STATE, 'sessions', s);
const ptrText = (s, d = mt) => (fs.existsSync(ptr(s, d)) ? fs.readFileSync(ptr(s, d), 'utf8').trim() : null);
const tfile = (slug, d = mt) => path.join(d, STATE, 'tasks', tname(slug));
const field = (slug, k, d = mt) => fieldOf(tfile(slug, d), k);
const wt = (slug, d = mt) => path.join(d, STATE, 'worktrees', `${day}-${slug}`);
const branchOf = (dir) => git(['branch', '--show-current'], dir).stdout.trim();
const hasBranch = (b, d = mt) => git(['branch', '--list', b], d).stdout.trim() !== '';
const mtHead = git(['rev-parse', 'HEAD'], mt).stdout.trim();
const mtBranch = branchOf(mt);

// --new 中途失敗：分支已存在、worktree 目錄已存在
git(['branch', 'fix/a'], mt);
const nBranch = runLog(['--new', 'a', '--set', '類型=fix'], mt, 'A');
check('--new 分支已存在 → 失敗，訊息含「換一個 slug」與 git branch -D fix/a', nBranch.code === 1 && nBranch.err.includes('換一個 slug') && nBranch.err.includes('git branch -D fix/a'), nBranch.err);
check('--new 分支已存在 → 不留任務檔、指標與 worktree 目錄', !fs.existsSync(tfile('a')) && ptrText('A') === null && !fs.existsSync(wt('a')));
git(['branch', '-D', 'fix/a'], mt);
fs.mkdirSync(wt('w'), { recursive: true });
const nDir = runLog(['--new', 'w'], mt, 'A');
check('--new worktree 目錄已存在（空目錄）→ 失敗，訊息含「換一個 slug」與 git branch -D doit/w', nDir.code === 1 && nDir.err.includes('換一個 slug') && nDir.err.includes('git branch -D doit/w'), nDir.err);
check('--new worktree 目錄已存在 → 不留任務檔、指標與分支，原目錄不動', !fs.existsSync(tfile('w')) && ptrText('A') === null && !hasBranch('doit/w') && fs.existsSync(wt('w')));
fs.rmSync(wt('w'), { recursive: true, force: true });

// --new 成功：兩個 session 各自建任務
const nA = runLog(['--new', 'a', '--set', '類型=fix'], mt, 'A');
check('A --new a --set 類型=fix 成功，輸出 worktree 絕對路徑與分支名', nA.code === 0 && nA.out.includes(`worktree: ${mtTop}/.doit/worktrees/${day}-a\n`) && nA.out.includes('分支: fix/a\n'), nA.out + nA.err);
const nB = runLog(['--new', 'b'], mt, 'B');
check('B --new b（不給類型、起始SHA）成功', nB.code === 0 && nB.out.includes('分支: doit/b\n'), nB.out + nB.err);
check('各有自己的指標 .doit/sessions/A、B', ptrText('A') === tname('a') && ptrText('B') === tname('b'), `${ptrText('A')} ${ptrText('B')}`);
check('worktree 在 .doit/worktrees/<日期>-<slug>，分支 fix/a 與 doit/b', branchOf(wt('a')) === 'fix/a' && branchOf(wt('b')) === 'doit/b', `${branchOf(wt('a'))} ${branchOf(wt('b'))}`);
check('b 的起始SHA 是主目錄 HEAD、base 是主目錄目前分支', mtHead.length === 40 && field('b', '起始SHA') === mtHead && mtBranch !== '' && field('b', 'base') === mtBranch, `${field('b', '起始SHA')} ${field('b', 'base')}`);
check('任務檔有 worktree 欄，分支欄是分支名', field('a', 'worktree') === `.doit/worktrees/${day}-a` && field('b', 'worktree') === `.doit/worktrees/${day}-b` && field('a', '分支') === 'fix/a' && field('b', '分支') === 'doit/b');
check('主目錄 git status 乾淨', git(['status', '--porcelain'], mt).stdout.trim() === '', git(['status', '--porcelain'], mt).stdout);

// --new 受阻：同一個 session 已有未結束任務
const nA2 = runLog(['--new', 'a2'], mt, 'A');
check('同 session 已有未結束任務 → --new 被拒，不留殘骸', nA2.code === 1 && nA2.err.includes(`已有進行中的任務 ${tname('a')}`) && !fs.existsSync(tfile('a2')) && !fs.existsSync(wt('a2')) && !hasBranch('doit/a2') && ptrText('A') === tname('a'), nA2.err);

// log.js 只寫自己 session 的任務
const sA = runLog(['--set', '下一步=x'], mt, 'A');
check('A --set 下一步=x 只改 a 的任務檔', sA.code === 0 && field('a', '下一步') === 'x' && field('b', '下一步') === '', sA.err);
const sC = runLog(['--set', '下一步=y'], mt, 'C');
check('沒有任務的 C --set 失敗，a、b 不變', sC.code === 1 && sC.err.includes('沒有進行中的任務') && field('a', '下一步') === 'x' && field('b', '下一步') === '', sC.err);
const shC = runLog(['--show'], mt, 'C');
check('C --show 回「無進行中任務」並列出 a、b 可接手（檔名、狀態、worktree）', shC.code === 0 && shC.out.includes('無進行中任務') &&
  shC.out.includes(`${tname('a')}（狀態「探索中」，worktree .doit/worktrees/${day}-a）`) && shC.out.includes(`${tname('b')}（狀態「探索中」，worktree .doit/worktrees/${day}-b）`), shC.out + shC.err);

// 在 worktree 裡執行：讀寫主目錄的同一個 .doit/
for (const a of ['--show', '--config', '--lessons', '--timing']) {
  const m = runLog([a], mt, 'A');
  const w = runLog([a], wt('a'), 'A');
  check(`在 A 的 worktree 跑 ${a} 與在主目錄跑相同`, m.code === 0 && w.code === 0 && m.out !== '' && w.out === m.out, `主目錄：${m.out}${m.err}\nworktree：${w.out}${w.err}`);
}
check('在 worktree 跑 --show 顯示 a 的任務檔', runLog(['--show'], wt('a'), 'A').out.includes(`檔案: .doit/tasks/${tname('a')}\n`));
const sW = runLog(['--set', '下一步=x2'], wt('a'), 'A');
check('在 worktree 跑 --set 寫進主目錄的任務檔', sW.code === 0 && field('a', '下一步') === 'x2', sW.err);
const pW = runLog(['--new-plan', 'p'], wt('a'), 'A');
check('在 worktree 跑 --new-plan p 建在主目錄的 .doit/plans/', pW.code === 0 && fs.existsSync(path.join(mt, STATE, 'plans', tname('p'))), pW.err);
check('跑完 worktree 裡沒有 .doit/ 目錄', !fs.existsSync(path.join(wt('a'), STATE)));

// --claim：受阻（沒指定名稱、名稱不存在）、成功、受阻（自己已有任務）
const cNone = runLog(['--claim'], mt, 'C');
check('--claim 不帶名稱 → 失敗並列出可接手的任務檔名', cNone.code === 1 && cNone.err.includes(tname('a')) && cNone.err.includes(tname('b')) && ptrText('C') === null, cNone.err);
const cBad = runLog(['--claim', 'nope.md'], mt, 'C');
check('--claim 名稱不存在 → 失敗', cBad.code === 1 && cBad.err.includes('任務檔不存在：nope.md') && ptrText('C') === null, cBad.err);
const cA = runLog(['--claim', tname('a')], mt, 'C');
check('C --claim a 成功：指標改到 C，A 的指標刪掉', cA.code === 0 && ptrText('C') === tname('a') && ptrText('A') === null, cA.out + cA.err);
check('接手後 C --show 顯示 a', runLog(['--show'], mt, 'C').out.includes(`檔案: .doit/tasks/${tname('a')}\n`));
const sA2 = runLog(['--set', '下一步=z'], mt, 'A');
check('接手後 A --set 失敗（A 已沒有任務），a 不變', sA2.code === 1 && field('a', '下一步') === 'x2', sA2.err);
const cB = runLog(['--claim', tname('b')], mt, 'C');
check('C 自己已有未結束任務 → --claim b 被拒，指標不變', cB.code === 1 && cB.err.includes(`已有進行中的任務 ${tname('a')}`) && ptrText('C') === tname('a') && ptrText('B') === tname('b'), cB.err);
// --claim 中斷後接續：兩個指標指向同一個任務，重跑後只剩自己的
fs.writeFileSync(ptr('A'), tname('a') + '\n');
const cRe = runLog(['--claim', tname('a')], mt, 'A');
check('兩個指標指向同一任務（接手中斷）→ A 重跑 --claim 後只剩 A 的指標', cRe.code === 0 && ptrText('A') === tname('a') && ptrText('C') === null, cRe.out + cRe.err);
runLog(['--close', '中止', '[停止] 測試結束'], mt, 'B');
const cClosed = runLog(['--claim', tname('b')], mt, 'C');
check('--claim 已結束的任務 → 失敗', cClosed.code === 1 && cClosed.err.includes('任務已結束') && ptrText('C') === null && ptrText('B') === tname('b'), cClosed.err);

// --new 中斷後接續：任務結束後指標仍在，改回待審查找得到；同 session 再 --new 換掉自己的舊指標
const rB = runLog(['--set', '狀態=待審查', '--set', '下一步=修交付 commit 失敗'], mt, 'B');
check('任務結束後同 session 把狀態改回待審查，寫進原任務', rB.code === 0 && field('b', '狀態') === '待審查' && ptrText('B') === tname('b'), rB.err);
closeDone(mt, 'B');
const nB2 = runLog(['--new', 'b2'], mt, 'B');
check('自己的指標指向已結束任務 → --new 換掉舊指標', nB2.code === 0 && ptrText('B') === tname('b2') && field('b', '狀態') === '完成', nB2.err);

// nosession：session id 不合法時落到固定鍵，對所有 session 生效、不能接手
const nC = runLog(['--new', 'c'], mt, 'a/b');
check('session id 不合法（a/b）→ 指標落到 .doit/sessions/nosession', nC.code === 0 && ptrText('nosession') === tname('c') && fs.readdirSync(path.join(mt, STATE, 'sessions')).sort().join(',') === 'A,B,nosession', nC.err);
const cE = runLog(['--claim'], mt, 'E');
check('可接手清單有 a、b2，沒有 nosession 的 c', cE.code === 1 && cE.err.includes(tname('a')) && cE.err.includes(tname('b2')) && !cE.err.includes(tname('c')), cE.err);
const cNo = runLog(['--claim', tname('c')], mt, 'E');
check('--claim nosession 任務被拒，指標不變', cNo.code === 1 && cNo.err.includes('不能接手') && ptrText('E') === null && ptrText('nosession') === tname('c'), cNo.err);
check('nosession 任務對所有 session 生效：沒有任務的 E --show 顯示 c', runLog(['--show'], mt, 'E').out.includes(`檔案: .doit/tasks/${tname('c')}\n`));
const nNo = runLog(['--new', 'c2'], mt);
check('沒有 session id 的 --new 被既有的 nosession 任務擋', nNo.code === 1 && nNo.err.includes(`已有進行中的任務 ${tname('c')}`) && !fs.existsSync(tfile('c2')), nNo.err);
const nE = runLog(['--new', 'e'], mt, 'E');
check('有 session id 的 E 不被 nosession 任務擋，--set 作用在自己的任務', nE.code === 0 && ptrText('E') === tname('e') && runLog(['--set', '下一步=e1'], mt, 'E').code === 0 && field('e', '下一步') === 'e1' && field('c', '下一步') === '', nE.err);
fs.rmSync(mt, { recursive: true, force: true });

// session id 太長當檔名會寫不進去：超過 100 字元視為不合法
const fz = mkRepo('doit-fail-');
const nLong = runLog(['--new', 'longsid'], fz, 's'.repeat(300));
check('session id 300 個字元 → --new 成功，指標落到 .doit/sessions/nosession', nLong.code === 0 && ptrText('nosession', fz) === tname('longsid') && fs.readdirSync(path.join(fz, STATE, 'sessions')).join(',') === 'nosession', nLong.err);
check('session id 100 個字元仍是合法鍵', runLog(['--new', 'len100'], fz, 's'.repeat(100)).code === 0 && ptrText('s'.repeat(100), fz) === tname('len100'));
// .doit/sessions/ 下不是一般檔案的項目被略過
fs.mkdirSync(ptr('sub', fz));
const dShow = runLog(['--show'], fz, 'X');
check('sessions/ 下有子目錄：--show 正常顯示 nosession 的任務', dShow.code === 0 && dShow.out.includes(`檔案: .doit/tasks/${tname('longsid')}\n`), dShow.out + dShow.err);
const dClaim = runLog(['--claim', tname('len100')], fz, 'X');
check('sessions/ 下有子目錄：--claim 成功，子目錄不動', dClaim.code === 0 && ptrText('X', fz) === tname('len100') && fs.statSync(ptr('sub', fz)).isDirectory(), dClaim.out + dClaim.err);
const dStart = run(path.join(HOOKS, 'session-start.js'), startEvent({ cwd: fz, session_id: 'Y' }), fz);
check('sessions/ 下有子目錄：session-start 正常列出任務', dStart.code === 0 && ((dStart.json || { hookSpecificOutput: {} }).hookSpecificOutput.additionalContext || '').includes(tname('len100')), dStart.out + dStart.err);
// 自己的指標路徑是目錄：--claim 乾淨失敗，原持有者的指標不動
const dSub = runLog(['--claim', tname('len100')], fz, 'sub');
check('自己的指標路徑是目錄：--claim exit 1、一行 log.js: 訊息、沒有 stack trace，X 的指標不變', dSub.code === 1 && dSub.err.startsWith('log.js: 寫不了指標：') && !dSub.err.includes('    at ') &&
  ptrText('X', fz) === tname('len100') && fs.statSync(ptr('sub', fz)).isDirectory(), dSub.out + dSub.err);
// 指標內容指向目錄（.）：當成沒有指到任務
fs.writeFileSync(ptr('dotp', fz), '.\n');
const pShow = runLog(['--show'], fz, 'dotp');
check('指標內容是 .：該 session 的 --show exit 0，退回顯示 nosession 的任務', pShow.code === 0 && !pShow.err.includes('    at ') && pShow.out.includes(`檔案: .doit/tasks/${tname('longsid')}\n`), pShow.out + pShow.err);
const pClaim = runLog(['--claim'], fz, 'Z');
check('指標內容是 .：別的 session 列可接手任務不 crash，清單是 len100', pClaim.code === 1 && !pClaim.err.includes('    at ') && pClaim.err.includes(`可接手的任務：${tname('len100')}`), pClaim.err);
const pStart = run(path.join(HOOKS, 'session-start.js'), startEvent({ cwd: fz, session_id: 'Y' }), fz);
check('指標內容是 .：session-start exit 0 並列出 len100', pStart.code === 0 && !pStart.err.includes('    at ') && ((pStart.json || { hookSpecificOutput: {} }).hookSpecificOutput.additionalContext || '').includes(tname('len100')), pStart.out + pStart.err);
check('指標內容是 .：指標檔內容不動', fs.readFileSync(ptr('dotp', fz), 'utf8') === '.\n');
fs.rmSync(fz, { recursive: true, force: true });

// --new 在 worktree 建好後寫入失敗：收掉 worktree、分支、任務檔，舊指標還原
const fw = mkRepo('doit-fail-');
fs.mkdirSync(path.join(fw, STATE, 'sessions'), { recursive: true });
fs.writeFileSync(ptr('A', fw), 'gone.md\n');
fs.writeFileSync(path.join(fw, STATE, 'tasks'), 'x');
const fTask = runLog(['--new', 'x'], fw, 'A');
check('--new 寫任務檔失敗（.doit/tasks 是檔案）→ exit 1，訊息含「寫不了指標或任務檔」', fTask.code === 1 && fTask.err.includes('寫不了指標或任務檔'), fTask.err);
check('--new 寫任務檔失敗 → 舊指標還原成原內容，沒有 worktree 目錄與分支', fs.readFileSync(ptr('A', fw), 'utf8') === 'gone.md\n' && !fs.existsSync(wt('x', fw)) && !hasBranch('doit/x', fw) && git(['worktree', 'list'], fw).stdout.trim().split('\n').length === 1, git(['worktree', 'list'], fw).stdout);
fs.rmSync(path.join(fw, STATE, 'tasks'));
fs.rmSync(path.join(fw, STATE, 'sessions'), { recursive: true });
fs.writeFileSync(path.join(fw, STATE, 'sessions'), 'x');
const fPtr = runLog(['--new', 'y'], fw, 'A');
check('--new 寫指標失敗（.doit/sessions 是檔案）→ exit 1，沒有任務檔、worktree 目錄與分支', fPtr.code === 1 && fPtr.err.includes('寫不了指標或任務檔') && !fs.existsSync(tfile('y', fw)) && !fs.existsSync(wt('y', fw)) && !hasBranch('doit/y', fw) && fs.readFileSync(path.join(fw, STATE, 'sessions'), 'utf8') === 'x', fPtr.err);
fs.rmSync(path.join(fw, STATE, 'sessions'));
const fOk = runLog(['--new', 'y'], fw, 'A');
check('失敗後同 slug 可以重建', fOk.code === 0 && ptrText('A', fw) === tname('y') && hasBranch('doit/y', fw), fOk.err);
fs.rmSync(fw, { recursive: true, force: true });

console.log('\n[15] 沒有 worktree 的共用任務（nosession 指標）');
const lg = mkRepo('doit-shared-');
const oldTask = path.join(lg, STATE, 'tasks', 'old.md');
fs.mkdirSync(path.dirname(oldTask), { recursive: true });
fs.writeFileSync(oldTask, ['---', '狀態: 待批准', '等級: 中', '分支: 尚未建立', '下一步: 等批准', '---', '', '## 紀錄', '[2026-11-25 10:00:00] [紀錄] 任務建立', ''].join('\n'));
fs.mkdirSync(path.join(lg, STATE, 'sessions'), { recursive: true });
fs.writeFileSync(path.join(lg, STATE, 'sessions', 'nosession'), 'old.md\n');
check('共用任務 hooks 找得到（待批准 → guard-edit 擋）', denied(run(path.join(HOOKS, 'guard-edit.js'), { ...editEvent(path.join(lg, 'src', 'a.js')), cwd: lg }, lg)));
// nosession 任務對所有 session 生效；沒有 worktree：看主目錄、靠「分支尚未建立」判斷
// guard-dirty 只送 Post（沒有 tool_use_id、沒有快照）：當成退回路徑（看整個目錄）的回歸測試
const lgEdit = (sid) => run(path.join(HOOKS, 'guard-edit.js'), editEvent(path.join(lg, 'src', 'a.js'), { cwd: lg, session_id: sid }), lg);
const lgDirty = (sid, dir = lg) => run(path.join(HOOKS, 'guard-dirty.js'), { hook_event_name: 'PostToolUse', tool_name: 'Bash', cwd: dir, session_id: sid, tool_input: { command: 'x' }, tool_response: {} }, dir);
const lgBlocked = (r) => (r.json || {}).decision === 'block';
const lgCommit = (c, sid) => run(path.join(HOOKS, 'guard-commit.js'), bashEvent(c, { cwd: lg, session_id: sid }), lg);
check('共用任務待批准：任何 session_id（X、Y）改主目錄檔都被擋', denied(lgEdit('X')) && denied(lgEdit('Y')) && denyMsg(lgEdit('X')).includes('old.md'), denyMsg(lgEdit('X')));
check('共用任務待批准＋只有 .doit/ 下的變更 → guard-dirty 放行', allowed(lgDirty('X')));
fs.writeFileSync(path.join(lg, 'README.md'), '# changed\n');
const lgD1 = lgDirty('X');
check('共用任務待批准＋分支尚未建立＋主目錄有變更 → guard-dirty block，訊息寫計畫還沒批准', lgBlocked(lgD1) && lgD1.json.reason.includes('README.md') && lgD1.json.reason.includes('計畫還沒批准'), lgD1.out);
// 非 git 目錄：帶著同一份鎖定中的任務，git status 失敗 → 放行
const ng = fs.mkdtempSync(path.join(os.tmpdir(), 'doit-nogit-'));
fs.cpSync(path.join(lg, STATE), path.join(ng, STATE), { recursive: true });
fs.writeFileSync(path.join(ng, 'a.js'), 'x\n');
check('非 git 目錄（有鎖定的共用任務）→ guard-dirty 放行', allowed(lgDirty('X', ng)));
fs.rmSync(ng, { recursive: true, force: true });
runLog(['--set', '狀態=已批准', '--set', '下一步=開分支'], lg);
check('共用任務已批准＋分支尚未建立 edit 被擋，訊息含開分支', denied(lgEdit('X')) && denyMsg(lgEdit('X')).includes('開分支') && denyMsg(lgEdit('X')).includes('--set 分支='), denyMsg(lgEdit('X')));
const lgD2 = lgDirty('X');
check('共用任務已批准＋分支尚未建立＋有變更 → guard-dirty block，訊息寫已批准但還沒開分支', lgBlocked(lgD2) && lgD2.json.reason.includes('已批准但還沒開分支') && !lgD2.json.reason.includes('計畫還沒批准'), lgD2.out);
runLog(['--set', '分支=feat/x'], lg);
check('共用任務已批准＋有分支名：edit 放行、guard-dirty 放行', allowed(lgEdit('X')) && allowed(lgDirty('X')));
runLog(['--set', '狀態=待使用者', '--set', '下一步=等回答'], lg);
check('共用任務分支已建立＋待使用者＋有變更 → guard-dirty 放行', allowed(lgDirty('X')));
runLog(['--set', '狀態=實作中', '--set', '下一步=做步驟 1'], lg);
check('共用任務實作中：任何 session_id（X、Y）改主目錄檔都放行', allowed(lgEdit('X')) && allowed(lgEdit('Y')));
check('共用任務不做 commit 目標檢查：主目錄不帶 -C 的 wip commit 放行，交付 commit 與 push 仍擋', allowed(lgCommit('git commit -m "wip: x"', 'X')) && denied(lgCommit('git commit -m "feat: x"', 'X')) && denied(lgCommit(`git -C "${lg}" push`, 'X')));
fs.writeFileSync(path.join(lg, 'README.md'), '# test\n');
const lS =runLog(['--set', '下一步=legacy'], lg);
check('沒有 session id 的 --set 寫得進共用任務', lS.code === 0 && fieldOf(oldTask, '下一步') === 'legacy', lS.err);
const lSA = runLog(['--set', '下一步=fromA'], lg, 'A');
check('共用任務對所有 session 生效：沒有自己任務的 A --set 寫進共用任務、--show 顯示它', lSA.code === 0 && fieldOf(oldTask, '下一步') === 'fromA' && runLog(['--show'], lg, 'A').out.includes('檔案: .doit/tasks/old.md\n'), lSA.err);
const lC = runLog(['--claim', 'old.md'], lg, 'A');
check('共用任務不能接手', lC.code === 1 && lC.err.includes('不能接手') && ptrText('A', lg) === null, lC.err);
const lN0 = runLog(['--new', 'n0'], lg);
check('沒有 session id 的 --new 被共用任務擋', lN0.code === 1 && lN0.err.includes('已有進行中的任務 old.md') && !fs.existsSync(tfile('n0', lg)), lN0.err);
const lN1 = runLog(['--new', 'n1'], lg, 'A');
check('共用任務存在時 A --new 仍成功，nosession 指標仍是 old.md、A 的指標是 n1', lN1.code === 0 && ptrText('nosession', lg) === 'old.md' && ptrText('A', lg) === tname('n1') && git(['status', '--porcelain'], lg).stdout.trim() === '', lN1.err);
runLog(['--set', '下一步=mine'], lg, 'A');
check('並存時 A 的 --set 作用在 A 自己的任務', field('n1', '下一步', lg) === 'mine' && fieldOf(oldTask, '下一步') === 'fromA');
// 這時共用任務是實作中（主目錄放行）、A 的 n1 是探索中
check('並存時 A 的 hook 作用在 A 自己的任務（探索中 → 改主目錄檔被擋，訊息是 n1）', denied(lgEdit('A')) && denyMsg(lgEdit('A')).includes(tname('n1')), denyMsg(lgEdit('A')));
check('並存時沒有任務的 C 套用共用任務的規則（實作中 → 放行）', allowed(lgEdit('C')));
runLog(['--set', '狀態=待批准', '--set', '下一步=等批准'], lg);
check('並存時共用任務改回待批准 → C 被擋（訊息是 old.md），A 仍照 n1', denied(lgEdit('C')) && denyMsg(lgEdit('C')).includes('old.md') && denyMsg(lgEdit('A')).includes(tname('n1')), denyMsg(lgEdit('C')));
const lgStart = (run(path.join(HOOKS, 'session-start.js'), startEvent({ cwd: lg, session_id: 'C' }), lg).json || { hookSpecificOutput: {} }).hookSpecificOutput.additionalContext || '';
check('session-start 同時列出共用任務與 A 的任務', lgStart.includes('old.md') && lgStart.includes(tname('n1')) && lgStart.includes(`.doit/worktrees/${day}-n1`), lgStart);
closeDone(lg);
const lR = runLog(['--set', '狀態=待審查', '--set', '下一步=修交付 commit 失敗'], lg);
check('共用任務結束後仍可改回待審查', lR.code === 0 && fieldOf(oldTask, '狀態') === '待審查', lR.err);
closeDone(lg);
const lN2 = runLog(['--new', 'n2'], lg);
check('沒有 CLAUDE_CODE_SESSION_ID 時 --new 把 .doit/sessions/nosession 改指 n2', lN2.code === 0 && ptrText('nosession', lg) === tname('n2'), lN2.err);
check('nosession 任務（探索中）對任何 session_id 生效：Z 改主目錄檔被擋，訊息是 n2', denied(lgEdit('Z')) && denyMsg(lgEdit('Z')).includes(tname('n2')), denyMsg(lgEdit('Z')));
check('nosession 任務：Z 的 wip commit 被擋（計畫尚未批准）', denied(lgCommit(`git -C "${wt('n2', lg)}" commit -m "wip: x"`, 'Z')));
check('nosession 任務：有自己任務的 A 仍照自己的 n1', denyMsg(lgEdit('A')).includes(tname('n1')), denyMsg(lgEdit('A')));
runLog(['--set', '下一步='], lg);
const lgStop = (lines, sid) => run(path.join(HOOKS, 'guard-stop.js'), stopEvent(false, { cwd: lg, session_id: sid, transcript_path: transcript(lines) }), lg);
check('nosession 任務「下一步」空：寫過任務的 Z 被擋、純問答的 Z 放行（保留對話紀錄掃描）', (lgStop([`${LJ} --set "下一步=x"`], 'Z').json || {}).decision === 'block' && allowed(lgStop(['ls src'], 'Z')));

// log.js 兩個缺口：--show 顯示已結束任務時也列可接手清單；沒有 session id 不能 --claim
runLog(['--close', '中止', '[停止] 測試結束'], lg);
const lShow = runLog(['--show'], lg, 'Q');
check('nosession 已結束時，沒有指標的新 session Q 的 --show 印「無進行中任務」並列出可接手的 n1', lShow.code === 0 && lShow.out.includes('無進行中任務') && !lShow.out.includes('檔案: ') && lShow.out.includes('--claim <任務檔名>') && lShow.out.includes(`${tname('n1')}（狀態「探索中」`), lShow.out + lShow.err);
const lShowNo = runLog(['--show'], lg);
check('沒有 session id 的 --show 顯示已結束的 n2 並列出可接手的 n1', lShowNo.code === 0 && lShowNo.out.includes(`檔案: .doit/tasks/${tname('n2')}\n`) && lShowNo.out.includes('--claim <任務檔名>') && lShowNo.out.includes(`${tname('n1')}（狀態「探索中」`), lShowNo.out + lShowNo.err);
check('--show 顯示的任務未結束時不列可接手清單', !runLog(['--show'], lg, 'A').out.includes('--claim'));
const lClaimNo = runLog(['--claim', tname('n1')], lg);
check('沒有 session id 的 --claim 被拒，訊息含 CLAUDE_CODE_SESSION_ID，指標不變', lClaimNo.code === 1 && lClaimNo.err.includes('CLAUDE_CODE_SESSION_ID') && ptrText('A', lg) === tname('n1') && ptrText('nosession', lg) === tname('n2'), lClaimNo.err);
fs.rmSync(lg, { recursive: true, force: true });

console.log('\n[16] hooks 依 session 與 worktree 位置判斷');
const hk = mkRepo('doit-hooks-');
const hkTop = git(['rev-parse', '--show-toplevel'], hk).stdout.trim();
runLog(['--new', 'a', '--set', '下一步=探索'], hk, 'A');
runLog(['--new', 'b', '--set', '下一步=探索'], hk, 'B');
// W：A 的 worktree 絕對路徑（正斜線）
const W = `${hkTop}/.doit/worktrees/${day}-a`;
const hkMain = path.join(hk, 'src', 'a.js');
const hkWt = path.join(wt('a', hk), 'src', 'a.js');
const hkEdit = (file, sid, extra) => run(path.join(HOOKS, 'guard-edit.js'), editEvent(file, { cwd: hk, session_id: sid, ...extra }), hk);
const hkCommit = (c, sid = 'A', cwd = hk) => run(path.join(HOOKS, 'guard-commit.js'), bashEvent(c, { cwd, session_id: sid }), hk);
const setA = (status) => runLog(['--set', `狀態=${status}`, '--set', '下一步=x'], hk, 'A');
const inWtCwd = { cwd: wt('a', hk) };
const sub = { agent_id: 'agent-1' };

const hkStart = (run(path.join(HOOKS, 'session-start.js'), startEvent({ cwd: hk, session_id: 'C' }), hk).json || { hookSpecificOutput: {} }).hookSpecificOutput.additionalContext || '';
check('session-start：a、b 兩個未結束任務的檔名都列出，並指向 /doit:resume', hkStart.includes(tname('a')) && hkStart.includes(tname('b')) && hkStart.includes('/doit:resume'), hkStart);

// 探索中
check('4a A 探索中改主目錄 src/a.js 被擋（計畫尚未批准）', denied(hkEdit(hkMain, 'A')) && denyMsg(hkEdit(hkMain, 'A')).includes('計畫尚未批准'), denyMsg(hkEdit(hkMain, 'A')));
check('4b A 探索中改自己 worktree 的 src/a.js 被擋', denied(hkEdit(hkWt, 'A')) && denyMsg(hkEdit(hkWt, 'A')).includes('計畫尚未批准'));
check('4e 沒有任務的 C 改主目錄檔放行', allowed(hkEdit(hkMain, 'C')));
check('4f C 改 A 探索中的 worktree 檔被擋，訊息是 A 的任務', denied(hkEdit(hkWt, 'C')) && denyMsg(hkEdit(hkWt, 'C')).includes(tname('a')), denyMsg(hkEdit(hkWt, 'C')));
check('4g 任何 session（A、C）改 .doit/tasks/x.md 放行', allowed(hkEdit(path.join(hk, STATE, 'tasks', 'x.md'), 'A')) && allowed(hkEdit(path.join(hk, STATE, 'tasks', 'x.md'), 'C')));
check('4k 探索中：事件帶 agent_id 且 session_id 是 A → 同 A（主目錄與 worktree 都擋）', denied(hkEdit(hkMain, 'A', sub)) && denied(hkEdit(hkWt, 'A', sub)));
check('13a 事件 cwd 在 A 的 worktree：A 探索中改主目錄檔仍被擋', denied(hkEdit(hkMain, 'A', inWtCwd)));
check('worktree 目錄沒有對應任務檔 → 放行', allowed(hkEdit(path.join(hk, STATE, 'worktrees', 'nope', 'a.js'), 'A')));
check('5 A 探索中 git -C W commit -m "wip: x" 被擋', denied(hkCommit(`git -C ${W} commit -m "wip: x"`)));

// 下一步空：自己指標指到的任務直接擋，不掃對話紀錄
runLog(['--set', '下一步='], hk, 'A');
const hkStop = (sid, extra) => run(path.join(HOOKS, 'guard-stop.js'), stopEvent(false, { cwd: hk, session_id: sid, ...extra }), hk);
check('7 A「下一步」空 → stop block（事件不帶 transcript_path）', (hkStop('A').json || {}).decision === 'block' && hkStop('A').json.reason.includes(tname('a')), hkStop('A').out);
check('7 A「下一步」空 → 對話紀錄是純問答也 block（不掃紀錄）', (hkStop('A', { transcript_path: transcript(['ls src']) }).json || {}).decision === 'block');
check('7 沒有任務的 C → stop 放行', allowed(hkStop('C')));
check('7 B 的「下一步」有值 → stop 放行（不受 A 影響）', allowed(hkStop('B')));

setA('已批准');
const hkAppr = hkEdit(hkWt, 'A');
check('4h A 已批准改自己 worktree 的檔被擋，訊息含「狀態=實作中」', denied(hkAppr) && denyMsg(hkAppr).includes('狀態=實作中'), denyMsg(hkAppr));
check('A 已批准改主目錄檔被擋，訊息含「狀態=實作中」', denied(hkEdit(hkMain, 'A')) && denyMsg(hkEdit(hkMain, 'A')).includes('狀態=實作中'));

setA('實作中');
const hkMainMsg = denyMsg(hkEdit(hkMain, 'A'));
check('4c A 實作中改自己 worktree 的檔放行', allowed(hkEdit(hkWt, 'A')));
check('4d A 實作中改主目錄 src/a.js 被擋，訊息含 worktree 裡的對應路徑', denied(hkEdit(hkMain, 'A')) && hkMainMsg.includes(`${W}/src/a.js`), hkMainMsg);
check('4k 實作中：事件帶 agent_id 且 session_id 是 A → 同 A（worktree 放行、主目錄擋）', allowed(hkEdit(hkWt, 'A', sub)) && denied(hkEdit(hkMain, 'A', sub)));
check('13c 事件 cwd 在 A 的 worktree：A 實作中改自己 worktree 的檔放行', allowed(hkEdit(hkWt, 'A', inWtCwd)));
check('13d 事件 cwd 在 A 的 worktree：A 實作中改主目錄檔被擋，訊息含 worktree 路徑', denied(hkEdit(hkMain, 'A', inWtCwd)) && denyMsg(hkEdit(hkMain, 'A', inWtCwd)).includes(`${W}/src/a.js`));
check('C 改 A 實作中的 worktree 檔放行、改 B 探索中的 worktree 檔被擋', allowed(hkEdit(hkWt, 'C')) && denied(hkEdit(path.join(wt('b', hk), 'src', 'a.js'), 'C')));

// guard-commit：A 實作中
const Wflip = W.replace(/\//g, '\\').replace(/^[a-zA-Z]:/, (d) => (d === d.toUpperCase() ? d.toLowerCase() : d.toUpperCase()));
check('5 git -C W commit -m "wip: x" 放行', allowed(hkCommit(`git -C ${W} commit -m "wip: x"`)));
check('5 git -C "W"（路徑帶雙引號）wip commit 放行', allowed(hkCommit(`git -C "${W}" commit -m "wip: x"`)));
check('5 git -C "W" commit -m "feat: x" 被擋', denied(hkCommit(`git -C "${W}" commit -m "feat: x"`)));
check('5 git -C "W" push 被擋', denied(hkCommit(`git -C "${W}" push`)));
check('5 git -C "W" merge x 被擋', denied(hkCommit(`git -C "${W}" merge x`)));
check('5 cwd 在主目錄、-C 是相對路徑 .doit/worktrees/<任務> 的 wip commit 放行', allowed(hkCommit(`git -C .doit/worktrees/${day}-a commit -m "wip: x"`)));
check('5 W 改成反斜線、磁碟代號換大小寫仍放行', Wflip !== W && allowed(hkCommit(`git -C "${Wflip}" commit -m "wip: x"`)), Wflip);
const hkNoC = hkCommit('git commit -m "wip: x"');
check('5 不帶 -C 且 cwd 在主目錄的 wip commit 被擋，訊息含 git -C 與 W', denied(hkNoC) && denyMsg(hkNoC).includes(`git -C "${W}"`), denyMsg(hkNoC));
check('5 -C <主目錄絕對路徑> 的 wip commit 被擋', denied(hkCommit(`git -C "${hkTop}" commit -m "wip: x"`)));
check('5 -C <B 的 worktree> 的 wip commit 被擋', denied(hkCommit(`git -C "${hkTop}/.doit/worktrees/${day}-b" commit -m "wip: x"`)));
check('5 cwd 是 W、不帶 -C 的 wip commit 放行', allowed(hkCommit('git commit -m "wip: x"', 'A', wt('a', hk))));
check('5 cwd 是 W 且 -C ../../..（解析後是主目錄）的 wip commit 被擋', denied(hkCommit('git -C ../../.. commit -m "wip: x"', 'A', wt('a', hk))));
check('5 bash -c 內不帶 -C 的 wip commit（cwd 在主目錄）被擋，帶 -C W 放行', denied(hkCommit(`bash -c "git commit -m 'wip: x'"`)) && allowed(hkCommit(`bash -c "git -C '${W}' commit -m 'wip: x'"`)));
check('5 沒有任務的 C：git commit -m "feat: x" 與 git push 放行', allowed(hkCommit('git commit -m "feat: x"', 'C')) && allowed(hkCommit('git push', 'C')));

setA('待審查');
check('4i A 待審查改自己 worktree 的檔放行、改主目錄檔被擋', allowed(hkEdit(hkWt, 'A')) && denied(hkEdit(hkMain, 'A')));
closeDone(hk, 'A');
check('4j A 完成後改主目錄檔放行', allowed(hkEdit(hkMain, 'A')));
fs.rmSync(hk, { recursive: true, force: true });

console.log('\n[17] 連結形式的路徑、主目錄 merge worktree 的分支、不合法的指標檔名');
const jr = mkRepo('doit-link-');
const jl = `${jr}-link`;
let linked = true;
try { fs.symlinkSync(jr, jl, process.platform === 'win32' ? 'junction' : 'dir'); } catch (e) {
  linked = false;
  console.log(`  skip 建不了指向暫存 repo 的連結（${e.code || e.message}），略過連結形式的案例`);
}
const jNew = runLog(['--new', 'j', '--set', '下一步=探索'], jr, 'A');
check('A --new j 成功', jNew.code === 0 && ptrText('A', jr) === tname('j'), jNew.err);
const jEdit = (file) => run(path.join(HOOKS, 'guard-edit.js'), editEvent(file, { cwd: jl, session_id: 'A' }), jl);
const jCommit = (c) => run(path.join(HOOKS, 'guard-commit.js'), bashEvent(c, { cwd: jl, session_id: 'A' }), jl);
const jMain = path.join(jl, 'src', 'a.js');
const jWtLink = path.join(jl, STATE, 'worktrees', `${day}-j`);
if (linked) {
  const jE = jEdit(jMain);
  check('A 探索中，cwd 與 file_path 都是連結形式 → guard-edit 擋，訊息是 j 的任務', denied(jE) && denyMsg(jE).includes(tname('j')) && denyMsg(jE).includes('計畫尚未批准'), jE.out + jE.err);
  check('A 探索中，連結形式改 .doit/tasks/x.md 放行', allowed(jEdit(path.join(jl, STATE, 'tasks', 'x.md'))));
}
runLog(['--set', '狀態=已批准', '--set', '下一步=x'], jr, 'A');
runLog(['--set', '狀態=實作中', '--set', '下一步=x'], jr, 'A');
if (linked) {
  const jC = jCommit(`git -C "${jWtLink}" commit -m "wip: x"`);
  check('A 實作中，git -C <連結形式的 worktree> commit -m "wip: x" → guard-commit 放行', allowed(jC), jC.out + jC.err);
  check('A 實作中，-C <連結形式的主目錄> 的 wip commit 被擋', denied(jCommit(`git -C "${jl}" commit -m "wip: x"`)));
  check('A 實作中，連結形式改自己 worktree 的檔放行', allowed(jEdit(path.join(jWtLink, 'src', 'a.js'))));
  const jM = jEdit(jMain);
  check('A 實作中，連結形式改主目錄檔被擋，訊息含 worktree 裡的對應路徑', denied(jM) && denyMsg(jM).includes(`.doit/worktrees/${day}-j/src/a.js`), jM.out + jM.err);
  const libT = require(path.join(HOOKS, 'lib.js'));
  check('realPath：不存在的路徑解析最近的既有祖先後接回剩下的部分', libT.realPath(path.join(jl, 'no', 'such.js')) === path.join(fs.realpathSync.native(jr), 'no', 'such.js'), libT.realPath(path.join(jl, 'no', 'such.js')));
  // 連結本身用 unlink／rmdir 拿掉，不能遞迴刪到目標
  try { fs.unlinkSync(jl); } catch { fs.rmdirSync(jl); }
}

// 分支被 worktree checkout 時，主目錄仍可 merge 它（不經 hook）
fs.writeFileSync(path.join(wt('j', jr), 'merged.txt'), 'from worktree\n');
spawnSync('git', ['add', 'merged.txt'], { cwd: wt('j', jr), encoding: 'utf8' });
const jCi = spawnSync('git', ['commit', '-q', '-m', 'wip: merged.txt'], { cwd: wt('j', jr), encoding: 'utf8' });
const jMerge = spawnSync('git', ['merge', 'doit/j'], { cwd: jr, encoding: 'utf8' });
check('分支 doit/j 被 worktree checkout 時，主目錄 git merge doit/j exit 0 且檔案出現在主目錄', jCi.status === 0 && jMerge.status === 0 &&
  // core.autocrlf=true 時主目錄 checkout 出來是 CRLF，只比內容
  fs.existsSync(path.join(jr, 'merged.txt')) && fs.readFileSync(path.join(jr, 'merged.txt'), 'utf8').trim() === 'from worktree', `${jCi.status} ${jMerge.status} ${jCi.stderr}${jMerge.stdout}${jMerge.stderr}`);

// sessions/ 下檔名不是合法鍵（a.b）：不當成 nosession 再讀一次
const jN = runLog(['--new', 'n', '--set', '下一步=探索'], jr);
fs.writeFileSync(ptr('a.b', jr), tname('j') + '\n');
const jOpen = require(path.join(HOOKS, 'lib.js')).listOpenTasks(jr).map((p) => `${p.session}:${p.name}`).join(',');
check('sessions/ 下有 a.b：listOpenTasks 只有 A 的 j 與 nosession 的 n 各一筆', jN.code === 0 && jOpen === `A:${tname('j')},nosession:${tname('n')}`, jOpen + jN.err);
const jClaim = runLog(['--claim'], jr, 'C');
check('sessions/ 下有 a.b：可接手清單只有 j，nosession 的 n 不出現', jClaim.code === 1 && jClaim.err.endsWith(`可接手的任務：${tname('j')}\n`), jClaim.err);
const jStart = (run(path.join(HOOKS, 'session-start.js'), startEvent({ cwd: jr, session_id: 'C' }), jr).json || { hookSpecificOutput: {} }).hookSpecificOutput.additionalContext || '';
check('sessions/ 下有 a.b：session-start 的清單裡 n 只出現一次', jStart.split(`- ${tname('n')}：`).length === 2, jStart);
fs.rmSync(jr, { recursive: true, force: true });

console.log('\n[18] 設定 worktree=off（預設）／auto');
const wo = mkRepo('doit-wtoff-');
fs.rmSync(path.join(wo, STATE, 'config.json'));
check('--config 印出 worktree: off（預設）', /worktree: off（預設）/.test(runLog(['--config'], wo).out));
const woA = runLog(['--new', 'a', '--set', '下一步=探索'], wo, 'A');
check('off：A --new a 成功，不建 worktree，分支「尚未建立」、worktree 欄空白', woA.code === 0 && woA.out.includes('worktree: 無') &&
  !fs.existsSync(path.join(wo, STATE, 'worktrees')) && fieldOf(tfile('a', wo), '分支') === '尚未建立' && fieldOf(tfile('a', wo), 'worktree') === '' &&
  git(['status', '--porcelain'], wo).stdout.trim() === '', woA.out + woA.err);
const woB = runLog(['--new', 'b'], wo, 'B');
check('off：主目錄已被 A 的任務佔用，B --new 被拒，訊息提示 worktree=auto，沒有任務檔', woB.code === 1 && woB.err.includes(tname('a')) && woB.err.includes('worktree=auto') && !fs.existsSync(tfile('b', wo)), woB.err);
const woEdit = (sid) => run(path.join(HOOKS, 'guard-edit.js'), editEvent(path.join(wo, 'src', 'a.js'), { cwd: wo, session_id: sid }), wo);
check('off：A 探索中改主目錄檔被擋', denied(woEdit('A')));
check('off：沒有任務的 C 改主目錄檔放行', allowed(woEdit('C')));
runLog(['--set', '狀態=待使用者'], wo, 'A');
// 空的對話紀錄：只靠掃紀錄判斷時會放行，靠自己的指標判斷才會擋
const woTr = path.join(wo, STATE, 'empty-transcript.jsonl');
fs.writeFileSync(woTr, '');
const woStop = (sid) => run(path.join(HOOKS, 'guard-stop.js'), stopEvent(false, { cwd: wo, session_id: sid, transcript_path: woTr }), wo);
check('off：A 下一步空白 → guard-stop 依自己的指標擋（對話紀錄裡沒有 log.js 也擋）', (woStop('A').json || {}).decision === 'block');
check('off：C → guard-stop 放行', allowed(woStop('C')));
check('auto：--config worktree=auto 寫入', runLog(['--config', 'worktree=auto'], wo).code === 0);
const woB2 = runLog(['--new', 'b'], wo, 'B');
check('auto：主目錄被佔用時 B --new 建 worktree 與分支 doit/b', woB2.code === 0 && fs.existsSync(wt('b', wo)) && fieldOf(tfile('b', wo), '分支') === 'doit/b' && fieldOf(tfile('b', wo), 'worktree') === `${STATE}/worktrees/${day}-b`, woB2.out + woB2.err);
runLog(['--close', '中止'], wo, 'A');
const woC = runLog(['--new', 'c'], wo, 'C');
check('auto：A 的任務結束後主目錄沒被佔用，C --new 不建 worktree', woC.code === 0 && fieldOf(tfile('c', wo), 'worktree') === '' && !fs.existsSync(wt('c', wo)), woC.out + woC.err);
check('worktree=maybe 被拒', runLog(['--config', 'worktree=maybe'], wo).code !== 0);
fs.rmSync(wo, { recursive: true, force: true });

console.log('\n[19] 主目錄被佔用時 --new 的起點取佔用任務的 base，不取主目錄目前的分支');
const ob = mkRepo('doit-occbase-');
git(['branch', '-m', 'main'], ob);
fs.writeFileSync(path.join(ob, 'a.txt'), 'main\n');
git(['add', 'a.txt'], ob);
git(['commit', '-q', '-m', 'a'], ob);
runLog(['--config', 'worktree=auto'], ob);
const obMain = git(['rev-parse', 'main'], ob).stdout.trim();
check('auto：A --new a 在主目錄做（base main）', runLog(['--new', 'a'], ob, 'A').code === 0 && fieldOf(tfile('a', ob), 'worktree') === '' && fieldOf(tfile('a', ob), 'base') === 'main');
git(['switch', '-q', '-c', 'feat/a'], ob);
fs.writeFileSync(path.join(ob, 'a.txt'), 'feat\n');
git(['commit', '-q', '-am', 'feat a'], ob);
const obFeat = git(['rev-parse', 'feat/a'], ob).stdout.trim();
const obB = runLog(['--new', 'b'], ob, 'B');
const obBText = fs.existsSync(path.join(wt('b', ob), 'a.txt')) ? fs.readFileSync(path.join(wt('b', ob), 'a.txt'), 'utf8').trim() : null;
check('A 開 feat/a 並 commit 後，B --new b 的 base 是 main、起始SHA 是 main 的 sha、worktree 裡 a.txt 是 main 的內容',
  obB.code === 0 && fieldOf(tfile('b', ob), 'base') === 'main' && fieldOf(tfile('b', ob), '起始SHA') === obMain && obBText === 'main', `${obB.out}${obB.err} base=${fs.existsSync(tfile('b', ob)) && fieldOf(tfile('b', ob), 'base')} a.txt=${obBText}`);
const obC = runLog(['--new', 'c', '--set', 'base=feat/a', '--set', `起始SHA=${obFeat}`], ob, 'C');
check('--set base=feat/a --set 起始SHA=<feat/a sha> 照給的值，worktree 裡 a.txt 是 feat/a 的內容',
  obC.code === 0 && fieldOf(tfile('c', ob), 'base') === 'feat/a' && fieldOf(tfile('c', ob), '起始SHA') === obFeat && fs.readFileSync(path.join(wt('c', ob), 'a.txt'), 'utf8').trim() === 'feat', obC.out + obC.err);
const obF = runLog(['--new', 'f', '--set', 'base=feat/a'], ob, 'F');
check('佔用中只給 --set base=feat/a → 起始SHA 是 feat/a 的 sha、worktree 裡 a.txt 是 feat/a 的內容',
  obF.code === 0 && fieldOf(tfile('f', ob), 'base') === 'feat/a' && fieldOf(tfile('f', ob), '起始SHA') === obFeat && fs.readFileSync(path.join(wt('f', ob), 'a.txt'), 'utf8').trim() === 'feat', obF.out + obF.err);
runLog(['--set', 'base=gone'], ob, 'A');
const obD = runLog(['--new', 'd'], ob, 'D');
check('佔用任務的 base 分支不存在 → --new exit 1、一行 log.js: 訊息含 --set base 與 --set 起始SHA，不留任務檔、指標、worktree、分支',
  obD.code === 1 && obD.err.startsWith('log.js: ') && obD.err.includes('--set base') && obD.err.includes('--set 起始SHA') && !fs.existsSync(tfile('d', ob)) && ptrText('D', ob) === null && !fs.existsSync(wt('d', ob)) && !hasBranch('doit/d', ob), obD.err);
runLog(['--set', 'base=HEAD'], ob, 'A');
const obE = runLog(['--new', 'e'], ob, 'E');
check('佔用任務的 base 是 HEAD → 沿用主目錄目前的分支與 HEAD', obE.code === 0 && fieldOf(tfile('e', ob), 'base') === 'feat/a' && fieldOf(tfile('e', ob), '起始SHA') === obFeat, obE.out + obE.err);
fs.rmSync(ob, { recursive: true, force: true });

console.log('\n[20] session-start：沒有 worktree 的任務標「無（在主目錄）」，同一個任務只列一次');
const ss = mkRepo('doit-ssmain-');
fs.rmSync(path.join(ss, STATE, 'config.json'));
runLog(['--new', 'a'], ss, 'A');
const ssCtx = () => (run(path.join(HOOKS, 'session-start.js'), startEvent({ cwd: ss, session_id: 'C' }), ss).json || { hookSpecificOutput: {} }).hookSpecificOutput.additionalContext || '';
const ss1 = ssCtx();
check('off 模式的新任務標「無（在主目錄）」', ss1.includes(`- ${tname('a')}：狀態「探索中」，worktree「無（在主目錄）」\n`), ss1);
// --claim 中斷時兩個指標會指向同一個任務
fs.writeFileSync(ptr('B', ss), `${tname('a')}\n`);
const ss2 = ssCtx();
check('兩個 sessions 指標（A、B）指向同一個任務：只列一次',
  ss2.split(`- ${tname('a')}：`).length === 2 && ss2.includes(`- ${tname('a')}：狀態「探索中」，worktree「無（在主目錄）」\n`), ss2);
fs.rmSync(ss, { recursive: true, force: true });

console.log('\n[21] 殘留的 .doit/ACTIVE 不再被讀：沒有 sessions 指標時當成沒有任務');
// worktree 用預設 off；ACTIVE 指向待批准任務，以前會鎖住主目錄
const mkActiveOnly = (prefix) => {
  const d = mkRepo(prefix);
  fs.rmSync(path.join(d, STATE, 'config.json'));
  fs.mkdirSync(path.join(d, STATE, 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(d, STATE, 'tasks', 'old.md'), ['---', '狀態: 待批准', '等級: 中', '分支: 尚未建立', '下一步: 等批准', '---', '', '## 紀錄', ''].join('\n'));
  fs.writeFileSync(path.join(d, STATE, 'ACTIVE'), 'old.md\n');
  return d;
};
const ac = mkActiveOnly('doit-actonly-');
check('只有 ACTIVE（待批准）時 X 的 guard-edit 改主目錄 src/a.js 放行', allowed(run(path.join(HOOKS, 'guard-edit.js'), editEvent(path.join(ac, 'src', 'a.js'), { cwd: ac, session_id: 'X' }), ac)));
const acShow = runLog(['--show'], ac, 'X');
check('只有 ACTIVE 時 X 的 --show 印「無進行中任務」', acShow.code === 0 && acShow.out.includes('無進行中任務') && !acShow.out.includes('old.md'), acShow.out + acShow.err);
const acStart = run(path.join(HOOKS, 'session-start.js'), startEvent({ cwd: ac, session_id: 'X' }), ac);
check('只有 ACTIVE 時 session-start 沒有輸出任務清單', acStart.code === 0 && acStart.out.trim() === '', acStart.out);
const acNew = runLog(['--new', 'x'], ac, 'X');
check('只有 ACTIVE 時 off 模式 X 的 --new 成功（不算主目錄已佔用）', acNew.code === 0 && ptrText('X', ac) === tname('x') && fieldOf(tfile('x', ac), 'worktree') === '', acNew.out + acNew.err);
fs.rmSync(ac, { recursive: true, force: true });
const ac2 = mkActiveOnly('doit-actonly2-');
const ac2New = runLog(['--new', 'y'], ac2);
check('另一個只有 ACTIVE 的 off 模式 repo：沒有 session id 的 --new 成功', ac2New.code === 0 && ptrText('nosession', ac2) === tname('y'), ac2New.out + ac2New.err);
fs.rmSync(ac2, { recursive: true, force: true });

fs.rmSync(tmp, { recursive: true, force: true });

done();
