#!/usr/bin/env node
'use strict';
// log.js --snapshot 與 --diff-check：審查修正前快照、commit=off 未追蹤檔修改偵測、多批派工核對、與 guard-dirty 隔離。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { HOOKS, STATE, check, done, run, runLog, git, mkRepo, tfile } = require('./helpers');

console.log('\n[S1] --snapshot 與 --diff-check（含 commit=off 未追蹤檔、多批派工與 guard-dirty 隔離）');
const repo = mkRepo('doit-snap-');
// 設成 commit=off 測最難的未追蹤檔情境
runLog(['--config', 'commit=off'], repo);
runLog(['--new', 'snap-demo', '--set', '等級=高', '--set', '下一步=實作'], repo, 'S');
runLog(['--set', '狀態=待審查', '--set', '下一步=等審查'], repo, 'S');

// 模擬實作階段在 commit=off 下留下的檔案：一個修改既有檔、一個未追蹤的新原始檔、一個未追蹤測試檔
fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
fs.mkdirSync(path.join(repo, 'test'), { recursive: true });
fs.writeFileSync(path.join(repo, 'README.md'), '# v1\n');
fs.writeFileSync(path.join(repo, 'src', 'app.js'), 'exports.x = 1;\n');
fs.writeFileSync(path.join(repo, 'test', 'app.test.js'), 'test(1);\n');

// 1. 拍整批快照（自動編號 r1）
const s1 = runLog(['--snapshot', '--note', '修 verifier 與 reviewer'], repo, 'S');
check('自動編號拍快照 r1 成功並記紀錄行',
  s1.code === 0 && s1.out.includes('已建立快照 r1') &&
  fs.readFileSync(tfile('snap-demo', repo), 'utf8').includes('[紀錄] 修正前快照 r1（'), s1.out + s1.err);
check('快照存在 .doit/rev-snapshots/ 而非 .doit/snapshots/',
  fs.existsSync(path.join(repo, STATE, 'rev-snapshots')) && !fs.existsSync(path.join(repo, STATE, 'snapshots')));
check('同標籤重複拍快照被拒', runLog(['--snapshot', 'r1'], repo, 'S').code === 1);
check('不合法標籤被拒', runLog(['--snapshot', '../bad'], repo, 'S').code === 1);

// 2. 尚未修改時 --diff-check：全部為無、動到非測試為否
const d0 = runLog(['--diff-check', 'r1'], repo, 'S');
check('無變更時 --diff-check 回無且需要重審為否',
  d0.code === 0 && d0.out.includes('新增: 無') && d0.out.includes('修改: 無') && d0.out.includes('需要重審: 否（快照後沒有變更）') && !d0.out.includes('不重審'), d0.out + d0.err);

// 3. 模擬多批分開派工：派工 1 前拍 r1-p1，改「原本就已存在且未追蹤」的 src/app.js
const sp1 = runLog(['--snapshot', 'r1-p1', '--note', '意見 1'], repo, 'S');
check('自訂標籤 r1-p1 成功', sp1.code === 0 && sp1.out.includes('已建立快照 r1-p1'), sp1.out + sp1.err);
fs.writeFileSync(path.join(repo, 'src', 'app.js'), 'exports.x = 2;\n');

const dp1 = runLog(['--diff-check', 'r1-p1', '--allow', 'src/app.js'], repo, 'S');
check('commit=off 修改快照前已存在的未追蹤檔：--diff-check 精準偵測、--allow 通過、提供未追蹤 Diff 指令',
  dp1.code === 0 && dp1.out.includes('修改: src/app.js') && dp1.out.includes('未追蹤變更: src/app.js') &&
  dp1.out.includes('需要重審: 是（src/app.js）') && dp1.out.includes('未追蹤 Diff（src/app.js）: git diff --no-index'), dp1.out + dp1.err);

// 4. 派工 2 前拍 r1-p2，只改測試檔 test/app.test.js（不會把派工 1 的 src/app.js 誤判成範圍外！）
runLog(['--snapshot', 'r1-p2', '--note', '意見 2'], repo, 'S');
fs.writeFileSync(path.join(repo, 'test', 'app.test.js'), 'test(2);\n');
const dp2Ok = runLog(['--diff-check', 'r1-p2', '--allow', 'test/app.test.js'], repo, 'S');
check('同批第二次派工：--diff-check r1-p2 只看到 test/app.test.js（不誤報 src/app.js），改了既有斷言判為要重審',
  dp2Ok.code === 0 && dp2Ok.out.includes('修改: test/app.test.js') && !dp2Ok.out.includes('src/app.js') &&
  dp2Ok.out.includes('需要重審: 是（test/app.test.js）'), dp2Ok.out + dp2Ok.err);

const dp2Bad = runLog(['--diff-check', 'r1-p2', '--allow', 'src/other.js'], repo, 'S');
check('--allow 發現範圍外檔案時 exit 1', dp2Bad.code === 1 && dp2Bad.err.includes('範圍外檔案：test/app.test.js'), dp2Bad.err);

// 5. 新增全新未追蹤檔 + 刪除檔案 + 整批比對 r1
fs.writeFileSync(path.join(repo, 'src', 'new.js'), 'exports.n = 1;\n');
fs.rmSync(path.join(repo, 'README.md'));
const dBatch = runLog(['--diff-check', 'r1'], repo, 'S');
check('整批比對 r1 同時涵蓋新增、修改（含未追蹤檔）與刪除',
  dBatch.code === 0 && dBatch.out.includes('新增: src/new.js') && dBatch.out.includes('修改: src/app.js、test/app.test.js') &&
  dBatch.out.includes('刪除: README.md') && dBatch.out.includes('需要重審: 是（README.md、src/app.js、src/new.js、test/app.test.js）'),dBatch.out + dBatch.err);

// 6. 確認 guard-dirty 24h cleanup 不會誤刪 .doit/rev-snapshots/ 裡的舊快照
const revDir = path.join(repo, STATE, 'rev-snapshots', path.basename(tfile('snap-demo', repo), '.md'));
const r1Json = path.join(revDir, 'r1.json');
const oldTime = new Date(Date.now() - 48 * 3600 * 1000);
fs.utimesSync(r1Json, oldTime, oldTime);
run(path.join(HOOKS, 'guard-dirty.js'), { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: repo, session_id: 'Z', tool_use_id: 'toolu_clean1', tool_input: { command: 'ls' } }, repo);
check('超過 48 小時的審查快照不被 guard-dirty cleanup 誤刪', fs.existsSync(r1Json));

// 7. --allow 可重複帶：每個旗標的清單接在一起
runLog(['--snapshot', 'r2-allow'], repo, 'S');
fs.writeFileSync(path.join(repo, 'src', 'app.js'), 'exports.x = 3;\n');
fs.writeFileSync(path.join(repo, 'test', 'app.test.js'), 'test(3);\n');
const aMulti = runLog(['--diff-check', 'r2-allow', '--allow', 'src/app.js', '--allow', 'test/app.test.js'], repo, 'S');
check('--allow 重複帶兩次：兩個檔都算允許，exit 0', aMulti.code === 0 && !aMulti.err.includes('範圍外檔案') && !aMulti.out.includes('範圍外檔案'), aMulti.out + aMulti.err);
const aComma = runLog(['--diff-check', 'r2-allow', '--allow', 'src/app.js,test/app.test.js'], repo, 'S');
check('--allow 單一旗標逗號分隔照舊 exit 0', aComma.code === 0, aComma.out + aComma.err);
const aOne = runLog(['--diff-check', 'r2-allow', '--allow', 'src/app.js'], repo, 'S');
check('--allow 只帶一個檔時另一個是範圍外，exit 1', aOne.code === 1 && aOne.err.includes('範圍外檔案：test/app.test.js'), aOne.err);
const aTail = runLog(['--diff-check', 'r2-allow', '--allow', 'src/app.js', '--allow'], repo, 'S');
check('--allow 尾端缺值仍 exit 1 並報原錯誤', aTail.code === 1 && aTail.err.includes('--allow 需要允許檔案清單'), aTail.err);

fs.rmSync(repo, { recursive: true, force: true });

console.log('\n[S2] --diff-check 需要重審：只有純新增測試可不重審（標準 10）');
const rr = mkRepo('doit-rerev-');
const W = (f, s) => { fs.mkdirSync(path.dirname(path.join(rr, f)), { recursive: true }); fs.writeFileSync(path.join(rr, f), s); };
for (const f of ['test/a.test.js', 'test/b.test.js', 'test/c.test.js']) W(f, 'test(1);\ntest(2);\n');
const D_TEXT = 'test(1);\ntest(2);\ntest(3);\ntest(4);\ntest(5);\n';
W('test/d.test.js', D_TEXT);
const M_TEXT = 'test(1);\ntest(2);\n';
W('test/m.test.js', M_TEXT);
W('src/x.js', 'exports.x = 1;\n');
git(['add', '-A'], rr);
git(['commit', '-q', '-m', 'base'], rr);
runLog(['--new', 'rerev', '--set', '等級=中'], rr, 'R');
// 每個情境先拍新快照再改檔，只比對這一次的變更
const reCase = (name, label, act, want) => {
  runLog(['--snapshot', label], rr, 'R');
  act();
  const r = runLog(['--diff-check', label], rr, 'R');
  check(name, r.code === 0 && r.out.includes(want), r.out + r.err);
};
const NO = '需要重審: 否（只新增測試';
reCase('只新增新測試檔 → 需要重審: 否', 'k1', () => W('test/new.test.js', 'test(9);\n'), NO);
reCase('既有測試檔尾端加一個測試（無刪除行）→ 否', 'k2', () => fs.appendFileSync(path.join(rr, 'test/a.test.js'), 'test(3);\n'), NO);
reCase('改既有測試檔一行斷言 → 是並列出該檔', 'k3', () => W('test/b.test.js', 'test(1);\ntest(99);\n'), '需要重審: 是（test/b.test.js）');
reCase('刪既有測試檔 → 是', 'k4', () => fs.rmSync(path.join(rr, 'test/c.test.js')), '需要重審: 是（test/c.test.js）');
W('test/u.test.js', 'test(1);\ntest(2);\n');
reCase('快照時未追蹤的測試檔被刪改一行 → 是', 'k5', () => W('test/u.test.js', 'test(1);\n'), '需要重審: 是（test/u.test.js）');
reCase('快照時未追蹤的測試檔只在尾端加行 → 否', 'k6', () => fs.appendFileSync(path.join(rr, 'test/u.test.js'), 'test(5);\n'), NO);
// git status 只留改名後路徑，舊路徑的刪除看不到，改名一律要重審
reCase('git mv 既有測試檔並刪一行 → 是', 'k7', () => { git(['mv', 'test/d.test.js', 'test/e.test.js'], rr); W('test/e.test.js', D_TEXT.replace('test(5);\n', '')); git(['add', 'test/e.test.js'], rr); }, '需要重審: 是（test/e.test.js）');
reCase('改非測試檔 → 是', 'k8', () => W('src/x.js', 'exports.x = 2;\n'), '需要重審: 是（src/x.js）');
// 只加行也能弱化測試：插在中段（不在檔尾）一律要重審
reCase('已 commit 的測試檔在第一個斷言前插一行 return; → 是', 'k9', () => W('test/m.test.js', 'return;\n' + M_TEXT), '需要重審: 是（test/m.test.js）');
reCase('快照時未追蹤的測試檔中段插一行 → 是', 'k10', () => W('test/u.test.js', 'test(1);\nreturn;\ntest(5);\n'), '需要重審: 是（test/u.test.js）');
reCase('既有測試檔尾端再加一個測試仍 → 否', 'k11', () => fs.appendFileSync(path.join(rr, 'test/a.test.js'), 'test(4);\n'), NO);
fs.rmSync(rr, { recursive: true, force: true });

console.log('\n[S3] treeId 對舊版 git rev-parse 的退回判斷');
const { gitPathFromRevParse } = require('../tools/snapshot.js');
const root = path.resolve(os.tmpdir(), 'doit-fake-root');
check('git < 2.31 把 --path-format=absolute 原樣印在第一行 → 當作不支援（null）',
  gitPathFromRevParse('--path-format=absolute\n.git/index\n', root) === null);
check('不帶旗標的相對路徑以 root 解析',
  gitPathFromRevParse('.git/index\n', root) === path.join(root, '.git', 'index'));
check('絕對路徑原樣採用', gitPathFromRevParse(`${path.join(root, 'x', 'index')}\n`, root) === path.join(root, 'x', 'index'));
check('rev-parse 失敗（null）或空輸出 → null', gitPathFromRevParse(null, root) === null && gitPathFromRevParse('\n', root) === null);
done();
