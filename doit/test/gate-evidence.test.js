#!/usr/bin/env node
'use strict';
// 完成門檻的證據：逐條標準（[22b]、[22c]）與新鮮度（[22d]）。

const fs = require('fs');
const path = require('path');
const { STATE, check, done, runLog, mkRepo, ptrText, tfile, fieldOf } = require('./helpers');

console.log('\n[22b] 完成門檻：逐條驗收標準檢查證據（直接呼叫 gateProblems／criteriaNums）');
{
const { gateProblems } = require('../tools/gate');
const { parseSections, criteriaNums } = require('../tools/task-parser');
const F = { '計畫版本': '1', '等級': '低' };
const T = '0123456789ab';
// 證據行照 log.js 寫入的樣子附上目前指紋
const at = (...ls) => ls.map((l) => `[2026-12-02 10:00:00] ${l}${l.startsWith('[證據') ? ` @樹:${T}` : ''}`);
const evMsg = (r) => r.filter((s) => s.startsWith('缺證據')).join('｜');
const plan = parseSections(['## 計畫 v1', '### 驗收標準', '| # | 標準 | 怎麼證明 |', '|---|---|---|', '| 1 | a | x |', '| 2 | b | y |', '| 10 | c | z |', ''].join('\n')).latestPlan;
check('criteriaNums 取驗收標準表第一欄編號', JSON.stringify(criteriaNums(plan)) === '[1,2,10]', JSON.stringify(criteriaNums(plan)));
check('criteriaNums 沒有計畫時回空陣列', JSON.stringify(criteriaNums(parseSections('## 紀錄\n').latestPlan)) === '[]');
const r3a = evMsg(gateProblems(F, at('[證據 標準10] x', '[證據 標準2] y'), false, [1, 2, 10], T));
check('標準 3：只有標準10 的證據時列「標準 1」不列 10', r3a.startsWith('缺證據：標準 1 沒有對應'), r3a);
const r3b = evMsg(gateProblems(F, at('[證據 標準1] x', '[證據 標準2] y'), false, [1, 2, 10], T));
check('標準 3：只有標準1 的證據時列「標準 10」', r3b.startsWith('缺證據：標準 10 沒有對應'), r3b);
const r5a = gateProblems(F, at('[證據 標準1、2] x'), false, [1, 2], T);
check('標準 5：[證據 標準1、2] 算 1 與 2 都有證據', r5a.length === 0, r5a.join('｜'));
const r5b = gateProblems(F, at('[證據 標準1,標準2] x'), false, [1, 2], T);
check('標準 5：[證據 標準1,標準2] 算 1 與 2 都有證據', r5b.length === 0, r5b.join('｜'));
const r5c = evMsg(gateProblems(F, at('[證據 標準1 第2次] x'), false, [1, 2], T));
check('標準 5：[證據 標準1 第2次] 只算 1，缺標準 2', r5c.startsWith('缺證據：標準 2 沒有對應'), r5c);
const planFmt = parseSections(['## 計畫 v1', '### 驗收標準', '| # | 標準 | 怎麼證明 |', '|---|---|---|', '| 1 | a | x |', '| **2** | b | y |', '| 3. | c | z |', ''].join('\n')).latestPlan;
check('criteriaNums 第一欄寫成 1、**2**、3. 都取到', JSON.stringify(criteriaNums(planFmt)) === '[1,2,3]', JSON.stringify(criteriaNums(planFmt)));
const r7a = evMsg(gateProblems(F, at('[證據 標準1（重跑第2、3次）] x'), false, [1, 2, 3], T));
check('[證據 標準1（重跑第2、3次）] 只算 1，缺標準 2、3', r7a.startsWith('缺證據：標準 2、標準 3 沒有對應'), r7a);
const r7b = evMsg(gateProblems(F, at('[證據 標準1 見 2、3 的說明] x'), false, [1, 2, 3], T));
check('[證據 標準1 見 2、3 的說明] 只算 1，缺標準 2、3', r7b.startsWith('缺證據：標準 2、標準 3 沒有對應'), r7b);
const r7c = evMsg(gateProblems(F, at('[證據 標準1、2 第2次] x'), false, [1, 2, 3], T));
check('[證據 標準1、2 第2次] 算 1 與 2，缺標準 3', r7c.startsWith('缺證據：標準 3 沒有對應'), r7c);
const r7d = gateProblems(F, at('[證據 標準1，2] x'), false, [1, 2], T);
check('[證據 標準1，2]（全形逗號）算 1 與 2 都有證據', r7d.length === 0, r7d.join('｜'));
const r7e = evMsg(gateProblems(F, at('[證據 標準1、2次] x'), false, [1, 2], T));
check('[證據 標準1、2次] 數字後緊接別的字不算，缺標準 2', r7e.startsWith('缺證據：標準 2 沒有對應'), r7e);
const r7f = evMsg(gateProblems(F, at('[證據 標準1、23次] x'), false, [1, 2, 23], T));
check('[證據 標準1、23次] 只算 1，缺標準 2、23', r7f.startsWith('缺證據：標準 2、標準 23 沒有對應'), r7f);
const r7g = evMsg(gateProblems(F, at('[證據 標準1-3] x'), false, [1, 3], T));
check('[證據 標準1-3] 整段不算，缺標準 1、3', r7g.startsWith('缺證據：標準 1、標準 3 沒有對應'), r7g);
const r7h = evMsg(gateProblems(F, at('[證據 標準1(修改後、2)] x'), false, [1, 2], T));
check('[證據 標準1(修改後、2)]（半形括號）只算 1，缺標準 2', r7h.startsWith('缺證據：標準 2 沒有對應'), r7h);
check('缺證據訊息說明可接受的寫法', r7h.includes('編號後只能接空白或括號') && r7h.includes('多個編號用頓號或逗號分隔'), r7h);
const planFmt2 = parseSections(['## 計畫 v1', '### 驗收標準', '| # | 標準 | 怎麼證明 |', '|---|---|---|', '| 1 | a | x |', '| `2` | b | y |', '| 3) | c | z |', '| #4 | d | w |', ''].join('\n')).latestPlan;
check('criteriaNums 第一欄寫成 1、`2`、3)、#4 都取到', JSON.stringify(criteriaNums(planFmt2)) === '[1,2,3,4]', JSON.stringify(criteriaNums(planFmt2)));
const { parseStepsTable } = require('../tools/task-parser');
const [pipeStep] = parseStepsTable(parseSections(['## 計畫 v1', '### 實作步驟', '| 步 | 做什麼 | 改哪些檔案 | 依賴 | 驗證 | 對應標準 |', '|---|---|---|---|---|---|',
  '| 1 | 支援 `--mode a\\|b` 參數 | `src/cli.js` | 無 | `npm test` pass 10 | 1 |', ''].join('\n')).latestPlan);
check('步驟表儲存格裡的 \\| 不當分隔：檔案、驗證、對應標準欄位不錯位，內容還原成 |',
  pipeStep.what === '支援 `--mode a|b` 參數' && JSON.stringify(pipeStep.files) === '["src/cli.js"]' && pipeStep.verify === '`npm test` pass 10' && JSON.stringify(pipeStep.criteriaNums) === '[1]', JSON.stringify(pipeStep));
const critOf = (cell) => parseStepsTable(parseSections(['## 計畫 v1', '### 實作步驟', '| 步 | 做什麼 | 改哪些檔案 | 依賴 | 驗證 | 對應標準 |', '|---|---|---|---|---|---|',
  `| 1 | x | a.js | 無 | t | ${cell} |`, ''].join('\n')).latestPlan)[0].criteriaNums.join(',');
check('對應標準的範圍展開：1–7, 11／8-10／2 ~ 4 逐一列出，7–5 與 1, 2 維持原樣',
  critOf('1–7, 11') === '1,2,3,4,5,6,7,11' && critOf('8-10') === '8,9,10' && critOf('2 ~ 4') === '2,3,4' && critOf('7–5') === '7,5' && critOf('1, 2') === '1,2',
  ['1–7, 11', '8-10', '2 ~ 4', '7–5', '1, 2'].map(critOf).join(' | '));
const r5d = evMsg(gateProblems(F, at('[紀錄] x'), false, [1, 2], T));
check('多條都缺時列在同一條訊息', r5d.startsWith('缺證據：標準 1、標準 2 沒有對應'), r5d);
const r6 = evMsg(gateProblems(F, at('[紀錄] x'), false, [], T));
check('標準 6：沒傳編號時維持舊規則（缺證據、至少要一行）', r6.startsWith('缺證據：至少要一行'), r6);
check('標準 6：沒傳編號時有任一證據行即過', gateProblems(F, at('[證據 標準7] x'), false, [], T).length === 0);
const stale = (l, t) => `[2026-12-02 10:00:00] ${l}${t ? ` @樹:${t}` : ''}`;
const rSt = gateProblems(F, [stale('[證據 標準1] x', 'fedcba987654'), stale('[證據 標準2] y'), ...at('[證據 標準3] z')], false, [1, 2, 3], T);
check('指紋不符或沒有指紋的證據算過期，逐條列出標準 1、2，不列新鮮的 3',
  rSt.length === 1 && rSt[0].includes('過期') && rSt[0].includes('標準 1、標準 2') && !rSt[0].includes('標準 3') && !rSt.some((s) => s.startsWith('缺證據')), rSt.join('｜'));
const rNull = gateProblems(F, at('[證據 標準1] x'), false, [1], null);
check('算不出目前指紋（null）時回一條問題，不放行', rNull.length === 1 && rNull[0].includes('指紋') && rNull[0].includes('--set 狀態=待使用者'), rNull.join('｜'));
const rFb = gateProblems(F, [stale('[證據 標準1] x', 'fedcba987654')], false, [], T);
check('沒有驗收標準表的退回分支也只認新鮮證據：只有過期行 → 一條過期問題', rFb.length === 1 && rFb[0].includes('過期'), rFb.join('｜'));
const { manualCriteria } = require('../tools/task-parser');
const mPlan = (rows, head = '| # | 標準 | 怎麼證明 |') => parseSections(['## 計畫 v1', '### 驗收標準', head, '|---|---|---|', ...rows, ''].join('\n')).latestPlan;
check('標準 9：manualCriteria 取「怎麼證明」欄含「需使用者手動確認」的編號',
  JSON.stringify(manualCriteria(mPlan(['| 1 | a | 需使用者手動確認 |', '| 2 | b | 需使用者手動確認：看畫面 |', '| 3 | c | gate.test.js |']))) === '[1,2]');
check('標準 9：標準欄含跳脫 \\| 時 manualCriteria 仍取對欄（不把標準欄的字當怎麼證明）',
  JSON.stringify(manualCriteria(mPlan(['| 1 | `a\\|需使用者手動確認` | test.js |', '| 2 | `x\\|y` | 需使用者手動確認 |']))) === '[2]',
  JSON.stringify(manualCriteria(mPlan(['| 1 | `a\\|需使用者手動確認` | test.js |', '| 2 | `x\\|y` | 需使用者手動確認 |']))));
check('標準 9：沒有「怎麼證明」欄時 manualCriteria 回空',
  JSON.stringify(manualCriteria(mPlan(['| 1 | 需使用者手動確認 | x |'], '| # | 標準 | 備註 |'))) === '[]');
const U2 = '[未驗證 標準2] 需使用者手動確認：看畫面';
const r7m = gateProblems(F, at('[證據 標準1] x', U2), false, [1, 2], T, [2]);
check('標準 7：計畫註明標準 2 需手動確認且有 [未驗證 標準2] → 不算缺證據', r7m.length === 0, r7m.join('｜'));
const r8m = gateProblems(F, at('[證據 標準1] x', U2), false, [1, 2], T, []).join('｜');
check('標準 8：計畫沒註明手動確認時 [未驗證 標準2] 不算證據，訊息含標準 2、未驗證、使用者確認',
  ['標準 2', '未驗證', '使用者確認'].every((s) => r8m.includes(s)), r8m);
const r8n = gateProblems(F, at(U2), false, [1, 2], T, []).join('｜');
check('標準 8：只有 [未驗證 標準2]、沒有任何證據 → 被擋，列標準 1、2 且含未驗證、使用者確認',
  ['標準 1', '標準 2', '未驗證', '使用者確認'].every((s) => r8n.includes(s)), r8n);
const r8o = gateProblems(F, at(U2), false, [1, 2], T, [2]).join('｜');
check('標準 7：手動確認豁免只免標準 2，標準 1 仍缺', r8o.includes('標準 1') && !r8o.includes('標準 2'), r8o);
}

console.log('\n[22c] 完成門檻：log.js 依最新計畫的驗收標準表逐條要求證據');
{
const gc = mkRepo('doit-gatec-');
const cFile = () => path.join(gc, STATE, 'tasks', ptrText('C', gc));
const cText = () => fs.readFileSync(cFile(), 'utf8');
const planMd = (v, nums) => ['', `## 計畫 v${v}`, '### 驗收標準', '| # | 標準 | 怎麼證明 |', '|---|---|---|', ...nums.map((n) => `| ${n} | s${n} | p${n} |`), ''].join('\n');
let cN = 0;
// 建低風險任務、把計畫節接在檔尾（紀錄行會插在計畫節之前）
const mkTask = (plans, ...lines) => {
  const r = runLog(['--new', `c${++cN}`, '--set', '等級=低', '--set', '計畫版本=1', ...lines], gc, 'C');
  fs.appendFileSync(cFile(), plans.map(([v, nums]) => planMd(v, nums)).join(''));
  return r.code === 0;
};
const ok1 = mkTask([[1, [1, 2, 3]]], '[證據 標準1] a', '[證據 標準3] c');
const before1 = cText();
const r1 = runLog(['--close', '完成'], gc, 'C');
check('標準 1：計畫 v1 有 1、2、3，只有標準1、3 的證據 → exit 1、列標準 2 不列 1、3、任務檔不變',
  ok1 && r1.code === 1 && r1.err.includes('缺證據') && r1.err.includes('標準 2') && !r1.err.includes('標準 1') && !r1.err.includes('標準 3') && cText() === before1, r1.err);
runLog(['[證據 標準2] b'], gc, 'C');
const r2 = runLog(['--close', '完成'], gc, 'C');
check('標準 2：補 [證據 標準2] 後 --close 完成成功', r2.code === 0 && fieldOf(cFile(), '狀態') === '完成', r2.err);
const ok2b = mkTask([[1, [1, 2, 3]]], '[證據 標準1] a', '[證據 標準3] c');
const r2b = runLog(['--close', '完成', '[證據 標準2] b'], gc, 'C');
check('標準 2：缺的證據寫在同一次 --close 完成的參數裡也算', ok2b && r2b.code === 0 && fieldOf(cFile(), '狀態') === '完成', r2b.err);
const ok4 = mkTask([[1, [1, 2, 3]], [2, [1, 2]]], '[證據 標準1、2] ab');
const r4 = runLog(['--close', '完成'], gc, 'C');
check('標準 4：計畫 v1（1、2、3）與 v2（1、2）並存時只要求 1、2', ok4 && r4.code === 0 && fieldOf(cFile(), '狀態') === '完成', r4.err);
const ok4b = mkTask([[1, [1, 2]], [2, [1, 2, 3]]], '[證據 標準1、2] ab');
const r4b = runLog(['--close', '完成'], gc, 'C');
check('標準 4：最新的 v2 多了標準 3 時要求 3', ok4b && r4b.code === 1 && r4b.err.includes('缺證據：標準 3 沒有對應'), r4b.err);
runLog(['--close', '中止'], gc, 'C');
const ok4c = mkTask([[1, [1, 2, 3]]], '[證據 標準3] c');
fs.appendFileSync(cFile(), '\n## 計畫 v2\n### 做法\n其餘同 v1，只改做法\n');
const r4c = runLog(['--close', '完成'], gc, 'C');
check('v2 沒寫驗收標準節時沿用 v1 的 1、2、3，不退回「至少一行證據」', ok4c && r4c.code === 1 && r4c.err.includes('缺證據：標準 1、標準 2 沒有對應'), r4c.err);
runLog(['--close', '中止'], gc, 'C');
fs.rmSync(gc, { recursive: true, force: true });
}

console.log('\n[22d] 證據新鮮度：log.js 自動附工作樹指紋，完成時只認指紋等於目前工作樹的證據');
{
const crypto = require('crypto');
const { git } = require('./helpers');
const gd = mkRepo('doit-gated-');
fs.writeFileSync(path.join(gd, '.gitignore'), '*.log\n');
git(['add', '.gitignore'], gd);
git(['commit', '-q', '-m', 'ignore'], gd);
const dFile = (d = gd) => path.join(d, STATE, 'tasks', ptrText('D', d));
const dText = (d = gd) => fs.readFileSync(dFile(d), 'utf8');
const TREE_RE = / @樹:([0-9a-f]{12})$/;
const evTrees = (d = gd) => dText(d).split('\n').filter((l) => /\] \[證據 /.test(l)).map((l) => (l.match(TREE_RE) || [])[1] || null);
let dN = 0;
// 低風險、計畫版本 1；withPlan 時在檔尾接只有標準 1 的驗收標準表
const mkD = (withPlan, lines, d = gd) => {
  const r = runLog(['--new', `d${++dN}`, '--set', '等級=低', '--set', '計畫版本=1', ...lines], d, 'D');
  if (withPlan) fs.appendFileSync(dFile(d), ['', '## 計畫 v1', '### 驗收標準', '| # | 標準 | 怎麼證明 |', '|---|---|---|', '| 1 | s1 | p1 |', ''].join('\n'));
  return r;
};
const closeD = (d = gd) => runLog(['--close', '完成'], d, 'D');
const isDone = (r, d = gd) => r.code === 0 && fieldOf(dFile(d), '狀態') === '完成';
// 把沒有指紋的證據行直接寫進任務檔（模擬舊行或手改）
const injectStale = (d = gd) => fs.writeFileSync(dFile(d), dText(d).replace('## 紀錄\n', '## 紀錄\n[2026-12-01 10:00:00] [證據 標準1] 舊證據\n'));

// 標準 1：--new 與一般寫入兩個入口都附指紋，同一工作樹兩次同值
const n1 = mkD(true, ['[證據 標準1] 新建時'], gd);
const w1 = runLog(['[證據 標準1] 一般寫入'], gd, 'D');
const t1 = evTrees();
check('標準 1：--new 與一般寫入的 [證據] 行結尾都是 @樹:<12 碼小寫十六進位>，同一工作樹兩次同值',
  n1.code === 0 && w1.code === 0 && t1.length === 2 && t1.every((t) => t && t === t1[0]), n1.err + w1.err + JSON.stringify(t1));

// 標準 6：寫證據前後 git status 與 index 檔雜湊不變
fs.writeFileSync(path.join(gd, 'README.md'), '# test changed\n');
fs.writeFileSync(path.join(gd, 'u.txt'), 'untracked\n');
const idxHash = () => crypto.createHash('sha1').update(fs.readFileSync(path.join(gd, '.git', 'index'))).digest('hex');
const st0 = git(['status', '--porcelain'], gd).stdout;
const h0 = idxHash();
const w6 = runLog(['[證據 標準1] 改檔後'], gd, 'D');
const h1 = idxHash();
const st1 = git(['status', '--porcelain'], gd).stdout;
check('標準 6：寫證據前後 git status --porcelain 與 .git/index 雜湊相同，且有附指紋',
  w6.code === 0 && st0 === st1 && st0.includes('README.md') && st0.includes('u.txt') && h0 === h1 && evTrees().length === 3 && evTrees()[2] !== null, w6.err + st0 + st1);
check('標準 1：工作樹內容改了之後指紋跟著變', evTrees()[2] !== t1[0], JSON.stringify(evTrees()));
const c6 = closeD();
check('標準 6：最後一行證據是新鮮的 → 完成成功', isDone(c6), c6.err);
git(['add', '-A'], gd);
git(['commit', '-q', '-m', 'c6'], gd);

// 標準 2：記證據後只改 .doit 內的檔仍可完成
mkD(true, ['[證據 標準1] x']);
fs.writeFileSync(path.join(gd, STATE, 'other.txt'), 'doit 內的檔\n');
runLog(['[紀錄] 只改任務檔'], gd, 'D');
const c2 = closeD();
check('標準 2：記證據後只改 .doit/ 內的檔（任務檔、其他檔）→ 完成成功', isDone(c2), c2.err);

// 標準 3：改已追蹤檔 → 擋下、任務檔不變；重記後成功
mkD(true, ['[證據 標準1] x']);
fs.writeFileSync(path.join(gd, 'README.md'), '# test changed again\n');
const b3 = dText();
const c3 = closeD();
check('標準 3：記證據後改已追蹤檔 → exit 1、任務檔不變，訊息含「標準 1」「過期」與重跑後重記',
  c3.code === 1 && dText() === b3 && ['標準 1', '過期', '重跑', '[證據 標準N]'].every((s) => c3.err.includes(s)), c3.err);
runLog(['[證據 標準1] 重跑'], gd, 'D');
const c3b = closeD();
check('標準 3：重記一行證據後完成成功', isDone(c3b), c3b.err);

// 標準 4：新增未忽略的未追蹤檔被擋；git add＋commit 內容不變可過；被忽略的檔可過
mkD(true, ['[證據 標準1] x']);
fs.writeFileSync(path.join(gd, 'new.txt'), 'new\n');
const c4a = closeD();
check('標準 4：記證據後新增未被忽略的未追蹤檔 → 完成被擋（過期）', c4a.code === 1 && c4a.err.includes('過期'), c4a.err);
runLog(['--close', '中止'], gd, 'D');
mkD(true, ['[證據 標準1] x']);
git(['add', '-A'], gd);
git(['commit', '-q', '-m', 'c4'], gd);
const c4b = closeD();
check('標準 4：記證據後 git add＋git commit（內容不變）→ 完成成功', isDone(c4b), c4b.err);
mkD(true, ['[證據 標準1] x']);
fs.writeFileSync(path.join(gd, 'debug.log'), 'ignored\n');
const c4c = closeD();
check('標準 4：記證據後新增被 .gitignore 忽略的檔 → 完成成功', isDone(c4c), c4c.err);

// 標準 5：不能自帶指紋；沒有指紋的舊行算過期；退回分支也只認新鮮證據；非證據行提到 @樹: 可以
const f5n = runLog(['--new', 'd-forge', '[證據 標準1] x @樹:abc'], gd, 'D');
check('標準 5：--new 帶自寫 @樹: 的 [證據] 行 → exit 1、不留任務檔', f5n.code === 1 && f5n.err.includes('@樹:') && !fs.existsSync(tfile('d-forge', gd)), f5n.err);
mkD(true, []);
const f5 = runLog(['[證據 標準1] x @樹:abc'], gd, 'D');
check('標準 5：[證據] 行自己寫 @樹: → exit 1、沒寫入', f5.code === 1 && f5.err.includes('@樹:') && !dText().includes('@樹:abc'), f5.err);
const k5 = runLog(['[紀錄] 說明 @樹: 的格式'], gd, 'D');
check('標準 5：[紀錄] 行提到 @樹: → 接受', k5.code === 0 && dText().includes('[紀錄] 說明 @樹: 的格式'), k5.err);
injectStale();
const c5 = closeD();
check('標準 5：直接寫進任務檔、沒有 @樹: 的 [證據 標準1] → 完成被擋（過期）', c5.code === 1 && c5.err.includes('過期') && c5.err.includes('標準 1'), c5.err);
runLog(['--close', '中止'], gd, 'D');
mkD(false, []);
injectStale();
const c5b = closeD();
check('標準 5：沒有驗收標準表、只有過期證據行 → 完成被擋', c5b.code === 1 && c5b.err.includes('過期'), c5b.err);
runLog(['[證據 標準1] 新鮮'], gd, 'D');
const c5c = closeD();
check('標準 5：沒有驗收標準表、補一行新鮮證據 → 完成成功', isDone(c5c), c5c.err);

// 標準 6：git worktree 開出的目錄（.git 是檔案）也能附指紋並完成
const wt = path.join(path.dirname(gd), path.basename(gd) + '-wt');
const wa = git(['worktree', 'add', '-q', wt, '-b', 'wt-branch'], gd);
const isGitFile = fs.existsSync(path.join(wt, '.git')) && fs.statSync(path.join(wt, '.git')).isFile();
const nw = mkD(true, ['[證據 標準1] worktree 裡'], wt);
const tw = nw.code === 0 ? evTrees(wt) : [];
const cw = closeD(wt);
check('標準 6：git worktree 目錄寫證據成功並附指紋，之後完成成功',
  wa.status === 0 && isGitFile && nw.code === 0 && tw.length === 1 && tw[0] !== null && isDone(cw, wt), wa.stderr + nw.err + cw.err + JSON.stringify(tw));
git(['worktree', 'remove', '--force', wt], gd);

// 標準 7–9：未驗證標籤經 log.js 寫入與完成門檻
const mkU = (proof2, lines) => {
  const r = runLog(['--new', `d${++dN}`, '--set', '等級=低', '--set', '計畫版本=1', ...lines], gd, 'D');
  fs.appendFileSync(dFile(), ['', '## 計畫 v1', '### 驗收標準', '| # | 標準 | 怎麼證明 |', '|---|---|---|', '| 1 | s1 | p1 |', `| 2 | s2 | ${proof2} |`, ''].join('\n'));
  return r;
};
const u7 = mkU('需使用者手動確認：看畫面', ['[證據 標準1] x', '[未驗證 標準2] 需使用者手動確認：看畫面']);
const c7 = closeD();
check('標準 7：log.js 接受 [未驗證 標準2]，計畫第 2 列需手動確認 → 完成成功',
  u7.code === 0 && /\] \[未驗證 標準2\] 需使用者手動確認：看畫面\n/.test(dText()) && isDone(c7), u7.err + c7.err);
const u8 = mkU('gate.test.js', ['[證據 標準1] x', '[未驗證 標準2] 需使用者手動確認：看畫面']);
const c8 = closeD();
check('標準 8：計畫第 2 列沒註明手動確認 → 完成被擋，訊息含標準 2、未驗證、使用者確認',
  u8.code === 0 && c8.code === 1 && ['標準 2', '未驗證', '使用者確認'].every((s) => c8.err.includes(s)), u8.err + c8.err);
const b9 = dText();
const e9 = runLog(['[證據 標準2] 需使用者手動確認：看畫面'], gd, 'D');
check('標準 9：[證據 標準2] 需使用者手動確認… → exit 1、訊息指向 [未驗證 標準N]、沒寫入',
  e9.code === 1 && e9.err.includes('[未驗證 標準N]') && dText() === b9, e9.err);
const k9 = runLog(['[證據 標準2] 使用者確認「OK」：需使用者手動確認的畫面正確'], gd, 'D');
const c9 = closeD();
check('標準 9：[證據 標準2] 使用者確認「OK」… → 接受、附指紋、算證據（完成成功）',
  k9.code === 0 && /\] \[證據 標準2\] 使用者確認「OK」：需使用者手動確認的畫面正確 @樹:[0-9a-f]{12}\n/.test(dText()) && isDone(c9), k9.err + c9.err);
fs.rmSync(wt, { recursive: true, force: true });
fs.rmSync(gd, { recursive: true, force: true });
}

done();
