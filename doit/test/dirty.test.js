#!/usr/bin/env node
'use strict';
// guard-dirty：實作開始前 Bash 指令期間的變更（[12]、[21]）。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { HOOKS, STATE, check, done, run, runLog, git, allowed, wtAlways, closeDone, mkRepo, day, tname, ptr, ptrText, tfile, wt } = require('./helpers');

console.log('\n[12] guard-dirty：實作開始前 Bash 指令跑完，任務的 worktree 要乾淨');
// 用獨立的乾淨 repo：既有 tmp 有測試留下的未追蹤檔
const dt = fs.mkdtempSync(path.join(os.tmpdir(), 'doit-dirty-'));
git(['init', '-q'], dt);
git(['config', 'user.email', 'test@example.com'], dt);
git(['config', 'user.name', 'test'], dt);
fs.writeFileSync(path.join(dt, 'README.md'), '# test\n');
git(['add', '.'], dt);
git(['commit', '-q', '-m', 'init'], dt);
wtAlways(dt);
const GD = path.join(HOOKS, 'guard-dirty.js');
let gdSeq = 0;
// 送 Pre、在指令期間執行 mutate、再送 Post（opts.fail 送 PostToolUseFailure）；回 Post 的結果，Pre 的結果放在 .pre
const gdRun = (sid = 'A', mutate = null, opts = {}) => {
  const cwd = opts.cwd || dt;
  const base = { tool_name: 'Bash', cwd, session_id: sid, tool_use_id: opts.id !== undefined ? opts.id : `toolu_gd${++gdSeq}`, tool_input: { command: 'x', ...(opts.bg ? { run_in_background: true } : {}) } };
  const preR = run(GD, { ...base, hook_event_name: 'PreToolUse' }, cwd);
  if (mutate) mutate();
  const post = opts.fail ? { hook_event_name: 'PostToolUseFailure', error: 'Exit code 1', is_interrupt: false } : { hook_event_name: 'PostToolUse', tool_response: {} };
  const r = run(GD, { ...base, ...post, duration_ms: opts.duration !== undefined ? opts.duration : 500 }, cwd);
  r.pre = preR;
  return r;
};
// 只送 Post（沒有對應的 Pre）
const gdPost = (sid, cwd, id = `toolu_post${++gdSeq}`) => run(GD, { hook_event_name: 'PostToolUse', tool_name: 'Bash', cwd, session_id: sid, tool_use_id: id, tool_input: { command: 'x' }, tool_response: {}, duration_ms: 500 }, cwd);
const blocked = (r) => !!(r.json && r.json.decision === 'block');
// A 目前任務的 worktree
const dtWt = () => path.join(dt, STATE, 'worktrees', fs.readFileSync(path.join(dt, STATE, 'sessions', 'A'), 'utf8').trim().replace(/\.md$/, ''));
const dirtyMain = () => fs.writeFileSync(path.join(dt, 'README.md'), '# changed\n');
const cleanMain = () => fs.writeFileSync(path.join(dt, 'README.md'), '# test\n');
let gdN = 0;
// 每次寫的內容都不同，簽章才會變，才算成指令期間的變更
const dirtyTracked = () => fs.writeFileSync(path.join(dtWt(), 'README.md'), `# changed ${++gdN}\n`);
const cleanTracked = () => fs.writeFileSync(path.join(dtWt(), 'README.md'), '# test\n');
// 清掉上一條留下的未解決清單，下一條才不會靠殘留通過
const gdOk = (sid = 'A') => { const r = runLog(['--dirty-ok', '測試'], dt, sid); if (r.code !== 0) check('--dirty-ok 清空清單', false, r.err); };
dirtyMain();
check('沒有任務 → 放行', allowed(gdRun()));
runLog(['--new', 'dirty-check', '--set', '下一步=探索'], dt, 'A');
check('探索中＋只有主目錄有變更、worktree 乾淨 → 放行', allowed(gdRun()));
cleanMain();
check('探索中＋乾淨 → 放行', allowed(gdRun()));
const gdTracked = gdRun('A', dirtyTracked);
const reason = (gdTracked.json || {}).reason || '';
check('探索中（還沒進過實作中）＋指令期間 worktree 已追蹤檔被改 → block', blocked(gdTracked), gdTracked.out);
check('block 訊息含檔名、原本的狀態與規定字樣', reason.startsWith('[doit]') && reason.includes('README.md（原本乾淨）') && reason.includes('[錯誤') && reason.includes('這個 session 的 Bash 指令執行期間') && /未追蹤[\s\S]*問使用者/.test(reason), reason);
check('block 訊息：確定是這個 session 的指令造成才記錯；主目錄的檔不還原不刪；分不出就不記錯誤不還原；--dirty-ok 要使用者明確同意', reason.includes('確定是這個 session 的指令造成的') && /主目錄的檔[^。]*不還原、不刪/.test(reason) && /分不出是誰改的[^。]*不記錯誤、不還原/.test(reason) && reason.includes('--dirty-ok') && reason.includes('只有使用者在對話中明確同意後才可以跑'), reason);
check('block 訊息含「安裝依賴或基準測試留下的產物」的處理：不記錯誤、不還原，列給使用者', /安裝依賴或基準測試留下的產物[^。]*不記錯誤、不還原，列給使用者決定加進 \.gitignore 或 \.git\/info\/exclude/.test(reason), reason);
gdOk();
check('沒有任務的 C → 放行', allowed(gdRun('C')));
check('事件的 cwd 在 worktree 裡 → 一樣 block', blocked(gdRun('A', dirtyTracked, { cwd: dtWt() })));
gdOk();
cleanTracked();
const gdNew = gdRun('A', () => fs.writeFileSync(path.join(dtWt(), 'new.js'), 'x\n'));
check('探索中＋指令期間 worktree 新建未追蹤檔 → block 且列出檔名', blocked(gdNew) && gdNew.json.reason.includes('new.js（新出現的未追蹤檔）'), gdNew.out);
// 刪掉就回到改動前的狀態，下一次 Post 自動移出清單
fs.rmSync(path.join(dtWt(), 'new.js'));
runLog(['--set', '狀態=待使用者', '--set', '下一步=等回答'], dt, 'A');
const gdWaitUser = gdRun('A', dirtyTracked);
check('待使用者（還沒進過實作中）＋有變更 → block，訊息寫計畫還沒批准', blocked(gdWaitUser) && ((gdWaitUser.json || {}).reason || '').includes('計畫還沒批准'), gdWaitUser.out);
gdOk();
runLog(['--set', '狀態=已批准', '--set', '下一步=改成實作中'], dt, 'A');
const gdApproved = gdRun('A', dirtyTracked);
const approvedReason = (gdApproved.json || {}).reason || '';
check('已批准＋有變更 → block，訊息寫已批准不寫計畫還沒批准', blocked(gdApproved) && approvedReason.includes('已批准但狀態還沒改成「實作中」') && !approvedReason.includes('計畫還沒批准'), approvedReason);
gdOk();
runLog(['--set', '狀態=實作中', '--set', '下一步=做步驟 1'], dt, 'A');
check('實作中＋有變更 → 放行', allowed(gdRun()));
runLog(['--set', '狀態=待使用者', '--set', '下一步=等回答'], dt, 'A');
check('進過實作中後回到待使用者＋有變更 → 放行', allowed(gdRun()));
runLog(['--set', '狀態=已批准', '--set', '下一步=改成實作中'], dt, 'A');
check('進過實作中後回到已批准＋有變更 → 仍 block', blocked(gdRun('A', dirtyTracked)));
gdOk();
closeDone(dt, 'A');
check('已完成＋有變更 → 放行', allowed(gdRun()));
runLog(['--new', 'dirty-auto', '--set', '等級=低', '--set', '無人看管=是', '--set', '下一步=x'], dt, 'A');
dirtyTracked();
check('無人看管＋低＋有變更 → 放行', allowed(gdRun()));
runLog(['--set', '等級=中'], dt, 'A');
check('無人看管＋中＋有變更 → block', blocked(gdRun('A', dirtyTracked)));
runLog(['--close', '中止', '[停止] 測試結束'], dt, 'A');
fs.rmSync(dt, { recursive: true, force: true });

console.log('\n[21] guard-dirty：只算指令執行期間的變更、未解決清單持續擋、退回路徑');
const gr = mkRepo('doit-gdsnap-');
fs.rmSync(path.join(gr, STATE, 'config.json'));
const grRun = (sid, mutate, opts = {}) => gdRun(sid, mutate, { cwd: gr, ...opts });
const grFile = (f, s) => fs.writeFileSync(path.join(gr, f), s);
const grSnap = (...p) => path.join(gr, STATE, 'snapshots', ...p);
const grPend = () => grSnap('A', 'pending.json');
const grReason = (r) => (r.json || {}).reason || '';
const ageFile = (p, sec) => { const t = new Date(Date.now() - sec * 1000); fs.utimesSync(p, t, t); };
runLog(['--new', 'a', '--set', '下一步=探索'], gr, 'A');
grFile('README.md', '# user\n');
const g7 = grRun('A');
check('標準 7：off、探索中，README 在 Pre 之前已被改、指令期間沒改檔 → 放行，Pre 沒有輸出', allowed(g7) && g7.out === '' && g7.pre.code === 0 && g7.pre.out === '', g7.out);
grFile('README.md', '# test\n');
const g8 = grRun('A', () => grFile('README.md', '# agent\n'), { id: 'toolu_c8' });
check('標準 8：README 在 Pre 與 Post 之間被改 → block，寫「原本乾淨」、不含 checkout', blocked(g8) && grReason(g8).includes('README.md（原本乾淨）') && !grReason(g8).includes('checkout'), grReason(g8));
check('標準 15：Post 後快照檔被刪', !fs.existsSync(grSnap('A', 'toolu_c8.json')) && fs.existsSync(grPend()));
const g11a = grRun('A');
check('標準 11：被擋後不處理，下一個指令期間不改檔 → 仍 block 且列出同一個檔', blocked(g11a) && grReason(g11a).includes('README.md（原本乾淨）'), grReason(g11a));
grFile('README.md', '# test\n');
check('標準 11：把檔案還原成改動前的內容 → 下一個指令放行，清單被清掉', allowed(grRun('A')) && !fs.existsSync(grPend()));
grRun('A', () => grFile('README.md', '# agent 2\n'));
const g11n = runLog(['--dirty-ok'], gr, 'A');
check('標準 11：不帶原話的 --dirty-ok → exit 1、一行 log.js:、清單不變', g11n.code === 1 && g11n.err.startsWith('log.js: ') && g11n.err.trim().split('\n').length === 1 &&
  ((p) => Array.isArray(p) && p.length === 1 && p[0].file === 'README.md')(JSON.parse(fs.readFileSync(grPend(), 'utf8'))), g11n.err);
const g11o = runLog(['--dirty-ok', '沒關係，那是我改的'], gr, 'A');
check('標準 11：--dirty-ok "沒關係，那是我改的" → exit 0、清單清空、任務檔多一行紀錄', g11o.code === 0 && !fs.existsSync(grPend()) &&
  /\] \[紀錄\] 使用者確認 guard-dirty 列出的變更不需處理（原話「沒關係，那是我改的」）：README\.md\n/.test(fs.readFileSync(tfile('a', gr), 'utf8')), g11o.out + g11o.err);
check('標準 11：--dirty-ok 之後下一個指令 → 放行', allowed(grRun('A')));
check('沒有未解決清單也沒有背景旗標時 --dirty-ok → exit 1', runLog(['--dirty-ok', 'x'], gr, 'A').code === 1);
// README 現在是 # agent 2：原本就有未 commit 的變更
const g10a = grRun('A', () => grFile('README.md', '# agent 3\n'));
check('標準 10：原本就有變更的檔指令期間又被改 → block，寫「原本就有未 commit 的變更」、不還原、問使用者', blocked(g10a) && grReason(g10a).includes('README.md（原本就有未 commit 的變更）') && /原本就有未 commit 的變更的檔[^。]*不還原、不刪，列出來問使用者/.test(grReason(g10a)), grReason(g10a));
runLog(['--dirty-ok', '測試'], gr, 'A');
const g10b = grRun('A', () => grFile('README.md', '# test\n'));
check('標準 10：原本就有變更的檔指令期間被還原成乾淨 → block，寫「原本就有未 commit 的變更」', blocked(g10b) && grReason(g10b).includes('README.md（原本就有未 commit 的變更）'), grReason(g10b));
runLog(['--dirty-ok', '測試'], gr, 'A');
const g10c = grRun('A', () => grFile('new.txt', 'x\n'));
check('標準 10：指令期間新增未追蹤檔 → block，寫「新出現的未追蹤檔」、不刪、問使用者', blocked(g10c) && grReason(g10c).includes('new.txt（新出現的未追蹤檔）') && /未追蹤的檔[^。]*不還原、不刪，列出來問使用者/.test(grReason(g10c)), grReason(g10c));
fs.rmSync(path.join(gr, 'new.txt'));
check('新增的未追蹤檔刪掉後 → 下一個指令放行', allowed(grRun('A')));
const g12 = grRun('A', () => grFile('README.md', '# fail\n'), { fail: true });
check('標準 12：指令失敗（PostToolUseFailure）而期間有改檔 → block', blocked(g12) && grReason(g12).includes('README.md（原本乾淨）'), g12.out);
runLog(['--dirty-ok', '測試'], gr, 'A');
grFile('README.md', '# test\n');
const hj = JSON.parse(fs.readFileSync(path.join(HOOKS, 'hooks.json'), 'utf8')).hooks;
check('標準 12：hooks.json 的 PreToolUse、PostToolUse、PostToolUseFailure 都在 Bash|PowerShell 註冊 guard-dirty',
  ['PreToolUse', 'PostToolUse', 'PostToolUseFailure'].every((e) => (hj[e] || []).some((m) => m.matcher === 'Bash|PowerShell' && m.hooks.some((h) => h.args.some((a) => a.endsWith('/hooks/guard-dirty.js'))))));

// 退回路徑：每一種都在 README 有變更（Pre 之前就有）時 block、乾淨時放行
ageFile(ptr('A', gr), 60);
const fbCase = (name, text, fn, okLine = false) => {
  grFile('README.md', '# user\n');
  const d = fn();
  grFile('README.md', '# test\n');
  const c = fn();
  check(`標準 13：${name} → 看整個目錄，有變更 block（訊息寫「${text}」、${okLine ? '附' : '不附'} --dirty-ok）、乾淨放行`, blocked(d) && grReason(d).includes(text) && grReason(d).includes('M README.md') && grReason(d).includes('--dirty-ok') === okLine && allowed(c), grReason(d) + c.out);
};
fbCase('只送 Post（沒有快照，指標檔早於這個指令）', '找不到這個指令執行前的快照', () => gdPost('A', gr));
grFile('README.md', '# user\n');
const gNoSnap = gdPost('A', gr);
const gNoSnapNext = grRun('A');
check('找不到快照擋下：訊息寫只擋這一次、下一個指令重新拍快照，不含 --dirty-ok；下一個指令（有 Pre、期間不改檔）放行', blocked(gNoSnap) && grReason(gNoSnap).includes('只擋這一次') && grReason(gNoSnap).includes('下一個指令會重新拍快照') && !grReason(gNoSnap).includes('--dirty-ok') && allowed(gNoSnapNext), grReason(gNoSnap) + gNoSnapNext.out);
grFile('README.md', '# test\n');
fbCase('快照檔內容不是 JSON', '快照檔壞掉', () => grRun('A', () => fs.writeFileSync(grSnap('A', 'toolu_badjson.json'), 'not json'), { id: 'toolu_badjson' }));
fbCase('快照路徑是目錄', '快照檔壞掉', () => grRun('A', () => { fs.rmSync(grSnap('A', 'toolu_dir.json'), { recursive: true, force: true }); fs.mkdirSync(grSnap('A', 'toolu_dir.json'), { recursive: true }); }, { id: 'toolu_dir' }));
fs.rmSync(grSnap('A', 'toolu_dir.json'), { recursive: true, force: true });
fbCase('tool_use_id 不合法', 'tool_use_id 不合法', () => grRun('A', null, { id: 'bad id/..' }));
fs.mkdirSync(grSnap('A'), { recursive: true });
fbCase('pending.json 壞掉', 'pending.json 壞掉', () => { fs.writeFileSync(grPend(), '{oops'); return grRun('A'); }, true);
const gOkBad = runLog(['--dirty-ok', '測試'], gr, 'A');
check('pending.json 壞掉時 --dirty-ok 仍清掉它', gOkBad.code === 0 && !fs.existsSync(grPend()), gOkBad.err);

// 標準 15：.doit/snapshots 是檔案（不能寫）
fs.rmSync(grSnap(), { recursive: true, force: true });
fs.writeFileSync(grSnap(), 'x');
grFile('README.md', '# user\n');
const g15f = grRun('A');
grFile('README.md', '# test\n');
const g15c = grRun('A');
check('標準 15：.doit/snapshots 是檔案 → Pre 放行且沒有輸出，Post 走退回路徑（有變更 block、乾淨放行）',
  g15f.pre.code === 0 && g15f.pre.out === '' && blocked(g15f) && grReason(g15f).includes('找不到這個指令執行前的快照') && allowed(g15c) && fs.readFileSync(grSnap(), 'utf8') === 'x', g15f.pre.out + g15f.pre.err + grReason(g15f));
fs.rmSync(grSnap());

// 標準 15：超過 24 小時的快照、標記檔與空的 session 目錄在下一次 Pre 被清掉；pending.json 與新的快照留著
fs.mkdirSync(grSnap('OLD'), { recursive: true });
fs.writeFileSync(grSnap('OLD', 'toolu_old.json'), '{}');
fs.writeFileSync(grSnap('OLD', 'background'), '{}');
ageFile(grSnap('OLD', 'toolu_old.json'), 25 * 3600);
ageFile(grSnap('OLD', 'background'), 25 * 3600);
fs.mkdirSync(grSnap('EMPTY'), { recursive: true });
fs.mkdirSync(grSnap('KEEP'), { recursive: true });
fs.writeFileSync(grSnap('KEEP', 'toolu_new.json'), '{}');
fs.writeFileSync(grSnap('KEEP', 'pending.json'), '[]');
ageFile(grSnap('KEEP', 'pending.json'), 25 * 3600);
grRun('Z');
check('標準 15：下一次 Pre 刪掉超過 24 小時的快照與標記檔、空的 session 目錄（含別的 session 的），留下新快照與 pending.json',
  !fs.existsSync(grSnap('OLD')) && !fs.existsSync(grSnap('EMPTY')) && fs.existsSync(grSnap('KEEP', 'toolu_new.json')) && fs.existsSync(grSnap('KEEP', 'pending.json')),
  fs.readdirSync(grSnap()).join(','));
check('標準 15：沒有任務的 session Z → Pre 與 Post 都不寫任何檔', !fs.existsSync(grSnap('Z')));
fs.rmSync(grSnap(), { recursive: true, force: true });

// 背景指令：之後的指令都走退回路徑，直到任務離開「實作還沒開始」
grRun('A', null, { bg: true });
grFile('README.md', '# user\n');
const gBg = grRun('A');
grFile('README.md', '# test\n');
const gBgC = grRun('A');
check('標準 13：Pre 帶 run_in_background: true 之後的下一個指令 → 看整個目錄，有變更 block、乾淨放行',
  blocked(gBg) && grReason(gBg).includes('背景指令') && grReason(gBg).includes('M README.md') && allowed(gBgC), grReason(gBg));
grFile('README.md', '# user\n');
const gBgD = grRun('A');
check('背景指令後退回擋下：訊息寫使用者確認後用 --dirty-ok 清除背景指令旗標、恢復逐指令比對，只有使用者明確同意後才可以跑', blocked(gBgD) && /--dirty-ok "<使用者原話>" 清除背景指令旗標、恢復逐指令比對；只有使用者在對話中明確同意後才可以跑/.test(grReason(gBgD)), grReason(gBgD));
const gBgOk = runLog(['--dirty-ok', '測試'], gr, 'A');
check('背景旗標：--dirty-ok "測試" → exit 0、旗標被清掉、紀錄行含原話與清除背景指令旗標', gBgOk.code === 0 && !fs.existsSync(grSnap('A', 'background')) &&
  /\] \[紀錄\] 使用者確認 guard-dirty 列出的變更不需處理（原話「測試」）：並恢復逐指令比對（清除背景指令旗標）\n/.test(fs.readFileSync(tfile('a', gr), 'utf8')), gBgOk.out + gBgOk.err);
check('背景旗標清掉後：指令前就有的變更不再擋（回到逐指令比對）', allowed(grRun('A')));
check('背景旗標清掉後沒有清單也沒有旗標 → --dirty-ok exit 1', runLog(['--dirty-ok', '測試'], gr, 'A').code === 1);
grFile('README.md', '# test\n');
grRun('A', null, { bg: true });
// 有背景旗標時指令期間的變更不進清單，清單直接寫一筆
fs.writeFileSync(grPend(), JSON.stringify([{ file: 'README.md', before: 'clean', after: 'sha1:x', orig: 'clean' }]));
const hadState = fs.existsSync(grPend()) && fs.existsSync(grSnap('A', 'background'));
grFile('README.md', '# test\n');
runLog(['--set', '狀態=實作中', '--set', '下一步=做'], gr, 'A');
const g15i = grRun('A');
check('標準 15：任務改成實作中後 pending.json 與背景旗標被清掉、放行', hadState && allowed(g15i) && !fs.existsSync(grPend()) && !fs.existsSync(grSnap('A', 'background')) && !fs.existsSync(grSnap('A')));
fs.rmSync(gr, { recursive: true, force: true });

// 標準 9：有 worktree 的任務，worktree 裡原本乾淨的已追蹤檔在指令期間被改
const gw = mkRepo('doit-gdwt-');
runLog(['--new', 'w', '--set', '下一步=探索'], gw, 'W');
const g9 = gdRun('W', () => fs.writeFileSync(path.join(wt('w', gw), 'README.md'), '# agent\n'), { cwd: gw });
check('標準 9：worktree 裡原本乾淨的已追蹤檔被改 → block，含 git -C <worktree> checkout -- 的還原指示與「確定是這個指令造成的」',
  blocked(g9) && grReason(g9).includes('README.md（原本乾淨）') && new RegExp(`git -C "[^"]*${day}-w" checkout -- `).test(grReason(g9)) && grReason(g9).includes('確定是這個指令造成的'), grReason(g9));
fs.rmSync(gw, { recursive: true, force: true });

// 標準 14：建任務與接手不被誤擋
const gn = mkRepo('doit-gdnew-');
fs.rmSync(path.join(gn, STATE, 'config.json'));
fs.writeFileSync(path.join(gn, 'README.md'), '# user\n');
let gnNew = null;
const g14a = gdRun('N', () => { gnNew = runLog(['--new', 'n', '--set', '下一步=探索'], gn, 'N'); }, { cwd: gn });
check('標準 14：沒有任務的 N 送 Pre（不寫檔）、跑 --new、送 Post → 放行', gnNew.code === 0 && g14a.pre.out === '' && allowed(g14a) && !fs.existsSync(path.join(gn, STATE, 'snapshots')), g14a.out + gnNew.err);
let gnClaim = null;
const g14b = gdRun('C', () => { gnClaim = runLog(['--claim', tname('n')], gn, 'C'); }, { cwd: gn });
check('標準 14：session C 用 --claim 接手 → 放行', gnClaim.code === 0 && ptrText('C', gn) === tname('n') && allowed(g14b), g14b.out + gnClaim.err);
ageFile(ptr('C', gn), 60);
const g14c = gdPost('C', gn);
check('標準 14：指標檔早於這個指令而找不到快照 → 退回路徑、block', blocked(g14c) && grReason(g14c).includes('找不到這個指令執行前的快照') && grReason(g14c).includes('M README.md'), g14c.out);
fs.rmSync(gn, { recursive: true, force: true });

// 標準 17：沒用過 doit 的 repo
const gp = fs.mkdtempSync(path.join(os.tmpdir(), 'doit-plain-'));
git(['init', '-q'], gp);
git(['config', 'user.email', 'test@example.com'], gp);
git(['config', 'user.name', 'test'], gp);
fs.writeFileSync(path.join(gp, 'README.md'), '# test\n');
git(['add', '.'], gp);
git(['commit', '-q', '-m', 'init'], gp);
const gpPre = gdRun('A', null, { cwd: gp });
const gpFail = gdRun('A', null, { cwd: gp, fail: true });
check('標準 17：沒有 .doit/ 的 repo 跑 Pre、Post、PostToolUseFailure → 都放行、沒有輸出，git status 為空、沒有 .doit/',
  [gpPre.pre, gpPre, gpFail].every((r) => r.code === 0 && r.out === '') && git(['status', '--porcelain'], gp).stdout === '' && !fs.existsSync(path.join(gp, STATE)),
  [gpPre.pre, gpPre, gpFail].map((r) => r.out).join('|'));
fs.rmSync(gp, { recursive: true, force: true });

done();
