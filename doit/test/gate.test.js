#!/usr/bin/env node
'use strict';
// 完成門檻（[22]）。

const fs = require('fs');
const path = require('path');
const { STATE, check, done, runLog, mkRepo, ptrText, tfile, fieldOf } = require('./helpers');

console.log('\n[22] 完成門檻：設完成前機械檢查計畫版本、證據、審查');
{ // 獨立區塊：變數名不和前面段落衝突
const ga = mkRepo('doit-gate-');
const gFile = () => path.join(ga, STATE, 'tasks', ptrText('G', ga));
const gText = () => fs.readFileSync(gFile(), 'utf8');
const PV = ['--set', '計畫版本=1'];
const EV = '[證據 標準1] 測試通過';
const RV = '[審查 reviewer @HEAD] 結論：可合併';
const NF = '[審查 reviewer @HEAD] 結論：需修正';
let gN = 0;
// 開新任務（newArgs 接在 --new gN 後）、依序跑 steps、再跑 closeArgs；ok 時要變成完成，否則 exit 1、訊息含 must、任務檔不變，之後中止
const gate = (name, newArgs, steps, closeArgs, ok, must = []) => {
  const n = runLog(['--new', `g${++gN}`, ...newArgs], ga, 'G');
  const st = steps.map((s) => runLog(s, ga, 'G'));
  const before = gText();
  const r = runLog(closeArgs || ['--close', '完成'], ga, 'G');
  const setup = n.code === 0 && st.every((s) => s.code === 0);
  if (ok) check(name, setup && r.code === 0 && fieldOf(gFile(), '狀態') === '完成', n.err + r.err);
  else {
    check(name, setup && r.code === 1 && gText() === before && must.every((s) => r.err.includes(s)), `${n.err}${r.err}缺：${must.filter((s) => !r.err.includes(s)).join('｜')}`);
    runLog(['--close', '中止'], ga, 'G');
  }
  return r;
};
// 標準 3
gate('標準 3：計畫版本 0 設完成被拒（含「計畫版本」）', ['--set', '等級=低', EV], [], null, false, ['計畫版本']);
gate('標準 3：沒有 [證據 標準 設完成被拒（含「證據」）', ['--set', '等級=低', ...PV], [], null, false, ['證據']);
// 標準 4
gate('標準 4：中風險沒有 reviewer 結論行被拒（含 reviewer）', [...PV, EV], [], null, false, ['reviewer']);
const g4h = gate('標準 4：高風險有 reviewer 沒有 verifier 被拒（含 verifier）', ['--set', '等級=高', ...PV, EV, RV], [], null, false, ['verifier']);
check('標準 4：高風險只缺 verifier 時不報 reviewer', !g4h.err.includes('缺 reviewer'), g4h.err);
// 標準 5
gate('標準 5：blocker 標「→ 不採納」被拒，解除方式是交使用者', [...PV, EV, NF, '[審查 reviewer] [blocker] a.js 會崩 → 不採納：不會發生'], [], null, false, ['blocker', '不採納', '--set 狀態=待使用者']);
gate('標準 5：major 標「→ 不採納：」冒號後空白被拒', [...PV, EV, NF, '[審查 reviewer] [major] 命名不清 → 不採納：  '], [], null, false, ['沒寫理由']);
gate('標準 5：major 標「→ 不採納：<理由>」通過', [...PV, EV, NF, '[審查 reviewer] [major] 命名不清 → 不採納：沿用既有命名'], [], null, true);
// 標準 6
const MJ = (s) => `[審查 reviewer] [major] ${s} → 要修`;
const NRR = '[紀錄] 不重審：只新增測試';
gate('標準 6：一條「→ 要修」的 major 沒有修正行被拒，訊息含修正行格式', [...PV, EV, NF, MJ('a')], [], null, false, ['1 條待處理的 major', '[紀錄] 已修正 reviewer major：']);
gate('標準 6：有修正行但沒重審也沒記不重審 → 被拒', [...PV, EV, NF, MJ('a')], [['[紀錄] 已修正 reviewer major：a → 改了 a.js']], null, false, ['尚未重審', '[紀錄] 不重審：只新增測試']);
gate('標準 11：補修正行＋[紀錄] 不重審：只新增測試 → 通過', [...PV, EV, NF, MJ('a')], [['[紀錄] 已修正 reviewer major：a → 新增 a.test.js', NRR]], null, true);
gate('標準 11：舊字樣 [紀錄] 不重審：只動測試檔 不再放行 → 被擋（尚未重審）', [...PV, EV, NF, MJ('a')], [['[紀錄] 已修正 reviewer major：a → 改了 a.test.js', '[紀錄] 不重審：只動測試檔']], null, false, ['尚未重審', '[紀錄] 不重審：只新增測試']);
gate('標準 6：兩條待處理只補一行仍被拒', [...PV, EV, NF, MJ('a'), MJ('b'), '[紀錄] 已修正 reviewer major：a → 改了', NRR], [], null, false, ['2 條待處理的 major，只有 1 行修正紀錄']);
gate('標準 6：一條意見行寫「→ 已修正」、另一條「→ 要修」沒有修正行被拒（意見行不抵修正行）', [...PV, EV, NF, '[審查 reviewer] [major] a → 已修正：改了', MJ('b')], [], null, false, ['1 條待處理的 major，只有 0 行修正紀錄']);
gate('標準 6：verifier 的修正行不抵 reviewer 的 major', [...PV, EV, NF, MJ('a'), '[紀錄] 已修正 verifier major：a → 改了', NRR], [], null, false, ['[紀錄] 已修正 reviewer major：']);
gate('標準 6：blocker 的修正行不抵 major', [...PV, EV, NF, MJ('a'), '[紀錄] 已修正 reviewer blocker：a → 改了', NRR], [], null, false, ['[紀錄] 已修正 reviewer major：']);
gate('標準 6：blocker「→ 要修」＋ blocker 修正行＋不重審通過', [...PV, EV, NF, '[審查 reviewer] [blocker] a → 要修', '[紀錄] 已修正 reviewer blocker：a → 改了', NRR], [], null, true);
gate('M1：blocker 同行同時含「→ 已修正」與「→ 不採納」仍被拒', [...PV, EV, NF, '[審查 reviewer] [blocker] a → 已修正 → 不採納：x'], [], null, false, ['blocker 不能不採納']);
gate('M1：宣告 [紀錄] 重審：reviewer 但未看到新結論行 → 被拒', [...PV, EV, NF, MJ('a'), '[紀錄] 已修正 reviewer major：a → 改了 a.js', '[紀錄] 重審：reviewer'], [], null, false, ['[紀錄] 重審', '尚未看到新的審查結論行']);
gate('M1：宣告 [紀錄] 重審：reviewer 後補新一輪可合併結論 → 通過', [...PV, EV, NF, MJ('a'), '[紀錄] 已修正 reviewer major：a → 改了 a.js', '[紀錄] 重審：reviewer', '[審查 reviewer @HEAD] 結論：可合併'], [], null, true);
gate('M1：高風險宣告 [紀錄] 重審：verifier、reviewer 只重審 reviewer 漏 verifier → 被拒', ['--set', '等級=高', ...PV, EV, '[審查 verifier @HEAD] 結論：通過', NF, MJ('a'), '[紀錄] 已修正 reviewer major：a → 改了 a.js', '[紀錄] 重審：verifier、reviewer', '[審查 reviewer @HEAD] 結論：可合併'], [], null, false, ['verifier 在最後一輪結論後有「[紀錄] 重審：…」']);
gate('M1：高風險宣告 [紀錄] 重審：verifier、reviewer 兩邊都補新結論 → 通過', ['--set', '等級=高', ...PV, EV, '[審查 verifier @HEAD] 結論：通過', NF, MJ('a'), '[紀錄] 已修正 reviewer major：a → 改了 a.js', '[紀錄] 重審：verifier、reviewer', '[審查 verifier @HEAD] 結論：通過', '[審查 reviewer @HEAD] 結論：可合併'], [], null, true);
// 標準 7
gate('標準 7：結論「需修正」而沒有 blocker／major 行被拒，交使用者', [...PV, EV, NF], [], null, false, ['需修正', '沒有任何 blocker／major', '--set 狀態=待使用者']);
// 「第 2 輪結論：」寫入時就被拒，直接寫進任務檔的舊行仍由門檻判讀
{
  runLog(['--new', `g${++gN}`, ...PV, EV], ga, 'G');
  const w = runLog(['[審查 reviewer @HEAD] 第 2 輪結論：未通過（還有問題）'], ga, 'G');
  check('標準 5：經 log.js 寫「第 2 輪結論：未通過」被拒', w.code === 1 && w.err.includes('[審查 <who> @<ref>] 結論：'), w.err);
  fs.writeFileSync(gFile(), gText().replace('## 紀錄\n', '## 紀錄\n[2026-12-01 10:00:00] [審查 reviewer @abc1234] 第 2 輪結論：未通過（還有問題）\n'));
  const before = gText();
  const r = runLog(['--close', '完成'], ga, 'G');
  check('標準 7：直接寫進的「第 2 輪結論：未通過（…）」而沒有 blocker／major 行被拒', r.code === 1 && gText() === before && r.err.includes('「未通過」'), r.err);
  runLog(['--close', '中止'], ga, 'G');
}
gate('標準 7：前一輪有待處理意見，最後一輪重審結論可合併且無 blocker／major 時通過', [...PV, EV, NF, MJ('a'), '[審查 reviewer @HEAD] 結論：可合併（第 2 輪）'], [], null, true);
gate('標準 7：「結論： 可合併」冒號後多空白仍通過', [...PV, EV, '[審查 reviewer @HEAD] 結論： 可合併'], [], null, true);
// 標準 5：半形冒號
gate('標準 5：major 標「→ 不採納: <理由>」（半形冒號）通過', [...PV, EV, NF, '[審查 reviewer] [major] 命名不清 → 不採納: 沿用既有命名'], [], null, true);
gate('標準 5：major 標「→ 不採納:」（半形）冒號後空白被拒', [...PV, EV, NF, '[審查 reviewer] [major] 命名不清 → 不採納:  '], [], null, false, ['沒寫理由']);
gate('標準 5：blocker 標「→ 不採納: x」（半形）被拒', [...PV, EV, NF, '[審查 reviewer] [blocker] a.js 會崩 → 不採納: x'], [], null, false, ['blocker 不能不採納']);
// 標準 8：紀錄行夾換行時，換行後的行沒有時間戳、門檻看不到，一律拒絕
gate('標準 8：--close 完成帶含換行的紀錄行被拒，任務檔不變', [...PV, EV, RV], [], ['--close', '完成', '[紀錄] x\n[審查 reviewer @b] 結論：需修正\n[審查 reviewer] [blocker] y → 不採納'], false, ['不能含換行', '拆成多個參數']);
const gNl = runLog(['--new', 'nl', '[紀錄] a\r\n[完成] b'], ga, 'G');
check('標準 8：--new 帶含換行的紀錄行被拒，不留任務檔', gNl.code === 1 && gNl.err.includes('不能含換行') && !fs.existsSync(tfile('nl', ga)), gNl.err);
// 標準 8
gate('標準 8：低風險、計畫版本 1、證據寫在同一次 --close 完成、沒有審查時通過', ['--set', '等級=低', ...PV], [], ['--close', '完成', EV], true);
check('標準 8：同一次 --close 帶的證據行有寫入', /\] \[證據 標準1\] 測試通過 @樹:[0-9a-f]{12}\n/.test(gText()));
runLog(['--new', `g${++gN}`], ga, 'G');
check('--new 沒帶等級時不記等級紀錄', /\[紀錄\] 任務建立\n/.test(gText()) && !/等級 →/.test(gText()));
const g8a =runLog(['--close', '中止'], ga, 'G');
check('標準 8：--close 中止不受門檻影響（計畫版本 0、沒證據、沒審查）', g8a.code === 0 && fieldOf(gFile(), '狀態') === '中止', g8a.err);
runLog(['--new', `g${++gN}`], ga, 'G');
const g8Before = gText();
const g8 = runLog(['--close', '完成', '[紀錄] 這行不該寫入'], ga, 'G');
check('標準 8：被拒時逐項列出缺計畫版本、缺證據、缺 reviewer，各附解除方式', g8.code === 1 &&
  ['計畫版本是 0', '--set 計畫版本=N', '缺證據', '缺 reviewer 的審查結論行', '--set 狀態=待審查 --set "下一步=…" 回階段 7'].every((s) => g8.err.includes(s)) &&
  (g8.err.match(/^ {2}\d+\. /gm) || []).length === 3, g8.err);
check('標準 8：訊息寫明這次帶的紀錄行沒有寫入、沒有跳過旗標，任務檔與呼叫前完全相同', g8.err.includes('這次帶的紀錄行沒有寫入') && g8.err.includes('沒有跳過旗標') && gText() === g8Before && !gText().includes('這行不該寫入'), g8.err);
// P-005：照訊息的解除方式做真的能成功
const g8u = runLog(['--set', '狀態=待使用者', '--set', '下一步=問使用者'], ga, 'G');
const g8i = runLog(['--set', '狀態=實作中', '--set', '下一步=補做'], ga, 'G');
runLog([...PV], ga, 'G');
const g8ok = runLog(['--close', '完成', EV, RV], ga, 'G');
check('標準 8：被拒後 --set 狀態=待使用者、回實作中都成功，補齊計畫版本、證據、審查後設完成成功', g8u.code === 0 && g8i.code === 0 && g8ok.code === 0 && fieldOf(gFile(), '狀態') === '完成', g8u.err + g8i.err + g8ok.err);
// 標準 11
gate('標準 11：修正只用舊寫法記而有待處理 major 被拒，訊息含修正行格式', [...PV, EV, NF, MJ('a'), '[審查 reviewer] [minor] 第 2 輪三條 → 已修正：x', '[紀錄] verifier 的 major → 已修正：y'], [], null, false, ['[紀錄] 已修正 reviewer major：']);
// 標準 12
gate('標準 12：中風險同一次 --set 等級=低 --set 狀態=完成被拒（含「等級」）', [...PV, EV], [], ['--set', '等級=低', '--set', '狀態=完成'], false, ['等級']);
gate('標準 12：先定成中、另一次降成低再設完成，仍依紀錄的「等級 → 中」要求 reviewer', [...PV, EV], [['--set', '等級=中'], ['--set', '等級=低']], null, false, ['reviewer']);
gate('標準 12：--new 後在階段 3 定成低（紀錄只有「等級 → 低」）可正常完成', [...PV, EV], [['--set', '等級=低']], null, true);
gate('標準 12：--new --set 等級=低 之後升成中，完成時要求 reviewer', ['--set', '等級=低', ...PV, EV], [['--set', '等級=中']], null, false, ['reviewer']);
gate('標準 12：--new --set 等級=中 之後降成低，完成時仍要求 reviewer', ['--set', '等級=中', ...PV, EV], [['--set', '等級=低']], null, false, ['reviewer']);
// 標準 13
gate('標準 13：高風險 verifier 通過、reviewer 可合併、計畫版本 1、有證據 → 完成', ['--set', '等級=高', ...PV, EV, '[審查 verifier @HEAD] 結論：通過', RV], [], null, true);
// 標準 14
const gPtr = ptrText('G', ga);
for (const s of ['完成', '中止']) {
  const r = runLog(['--new', 'x', '--set', `狀態=${s}`], ga, 'G');
  check(`標準 14：--new x --set 狀態=${s} → exit 1，沒有任務檔、指標不變`, r.code === 1 && !fs.existsSync(tfile('x', ga)) && ptrText('G', ga) === gPtr && fs.readdirSync(path.join(ga, STATE, 'tasks')).length === gN, r.err);
}
const g14 = runLog(['--new', 'y', '--set', '等級=低'], ga, 'G');
check('標準 14：--new y --set 等級=低 照常建立，紀錄含 [紀錄] 等級 → 低', g14.code === 0 && /\] \[紀錄\] 等級 → 低\n/.test(fs.readFileSync(tfile('y', ga), 'utf8')), g14.err);
runLog(['--close', '中止'], ga, 'G');
// 標準 11：沒有「計畫版本」「等級」欄的舊格式任務
const gOld = path.join(ga, STATE, 'tasks', 'old.md');
fs.writeFileSync(gOld, ['---', '狀態: 待審查', '分支: feat/old', '下一步: 收尾', '---', '', '## 紀錄', `[2026-11-25 10:00:00] ${EV}`, '[2026-11-25 10:01:00] [審查 reviewer @abc1234] 結論：可合併', ''].join('\n'));
fs.writeFileSync(path.join(ga, STATE, 'sessions', 'nosession'), 'old.md\n');
const gOldBefore = fs.readFileSync(gOld, 'utf8');
const gOldR = runLog(['--close', '完成'], ga);
check('標準 11：沒有計畫版本、等級欄的舊格式任務設完成被拒（含「計畫版本」），檔案不變', gOldR.code === 1 && gOldR.err.includes('計畫版本') && fs.readFileSync(gOld, 'utf8') === gOldBefore, gOldR.err);
fs.rmSync(ga, { recursive: true, force: true });
}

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

console.log('\n[22e] 審查結論行：寫入時驗格式與結論詞，@ref 換成實際短 SHA；已寫入的舊行照舊判讀');
{
const { git } = require('./helpers');
const ge = mkRepo('doit-gatee-');
const eFile = () => path.join(ge, STATE, 'tasks', ptrText('E', ge));
const eText = () => fs.readFileSync(eFile(), 'utf8');
const short = git(['rev-parse', '--short', 'HEAD'], ge).stdout.trim();
const branch = git(['branch', '--show-current'], ge).stdout.trim();
runLog(['--new', 'e1', '--set', '計畫版本=1'], ge, 'E');
const FMT = '[審查 <who> @<ref>] 結論：';
// 被拒：exit 1、任務檔不變（同一次帶的 [紀錄] 也沒寫入）、訊息含 must
const rejected = (name, line, must) => {
  const before = eText();
  const r = runLog(['[紀錄] 這行不該寫入', line], ge, 'E');
  check(name, r.code === 1 && eText() === before && must.every((s) => r.err.includes(s)), `exit ${r.code}：${r.err}缺：${must.filter((s) => !r.err.includes(s)).join('｜')}`);
};
const accepted = (name, line, expect) => {
  const r = runLog([line], ge, 'E');
  check(name, r.code === 0 && eText().includes(`] ${expect}\n`), r.err + eText().split('\n').slice(-3).join('｜'));
};
accepted('標準 3：[審查 reviewer @HEAD] 結論：可合併 → 寫成 @<git rev-parse --short HEAD>', '[審查 reviewer @HEAD] 結論：可合併', `[審查 reviewer @${short}] 結論：可合併`);
accepted('標準 3：分支名當 ref 也換成短 SHA', `[審查 reviewer @${branch}] 結論：可合併`, `[審查 reviewer @${short}] 結論：可合併`);
const full = git(['rev-parse', 'HEAD'], ge).stdout.trim();
accepted('標準 3：完整 SHA 換成短 SHA', `[審查 verifier @${full}] 結論：通過`, `[審查 verifier @${short}] 結論：通過`);
rejected('標準 4：@0000000 不存在 → 被拒、同一次的紀錄行沒寫入', '[審查 reviewer @0000000] 結論：可合併', ['不存在']);
rejected('標準 4：@zzzzzzz 不存在 → 被拒', '[審查 reviewer @zzzzzzz] 結論：可合併', ['不存在']);
rejected('標準 4：- 開頭的 ref 被拒', '[審查 reviewer @--all] 結論：可合併', ['@--all']);
rejected('標準 5：結論（重審）： 被拒，訊息含正確寫法', '[審查 reviewer @HEAD] 結論（重審）：可合併', [FMT]);
rejected('標準 5：第 2 輪結論： 被拒，訊息含正確寫法', '[審查 reviewer @HEAD] 第 2 輪結論：未通過', [FMT]);
rejected('標準 5：沒有 @ 的 [審查 reviewer] 結論： 被拒，訊息含正確寫法', '[審查 reviewer] 結論：可合併', [FMT]);
accepted('標準 5：結論： 可合併（第 2 輪）可以寫入', '[審查 reviewer @HEAD] 結論： 可合併（第 2 輪）', `[審查 reviewer @${short}] 結論： 可合併（第 2 輪）`);
accepted('標準 5：結論：需修正 可以寫入', '[審查 reviewer @HEAD] 結論：需修正', `[審查 reviewer @${short}] 結論：需修正`);
rejected('標準 6：reviewer 結論 LGTM 被拒，列出可用詞', '[審查 reviewer @HEAD] 結論：LGTM', ['可合併', '需修正', '通過', '未通過']);
rejected('標準 6：plan-critic 結論「通過」被拒，列出可用詞', '[審查 plan-critic @v1] 結論：通過', ['可送批准', '需修改']);
rejected('標準 6：plan-critic 的 ref 不是 v<數字> 被拒', '[審查 plan-critic @HEAD] 結論：可送批准', ['@v<']);
rejected('標準 6：未知審查者 security 被拒', '[審查 security @HEAD] 結論：通過', ['plan-critic', 'verifier', 'reviewer']);
accepted('標準 6：[審查 plan-critic @v2] 結論：需修改 可以寫入（ref 不換）', '[審查 plan-critic @v2] 結論：需修改', '[審查 plan-critic @v2] 結論：需修改');
accepted('標準 6：[審查 verifier @HEAD] 結論：未通過 可以寫入', '[審查 verifier @HEAD] 結論：未通過', `[審查 verifier @${short}] 結論：未通過`);
accepted('審查意見行 [審查 reviewer] [major] … 照舊可以寫入', '[審查 reviewer] [major] 邊界沒測 → 要修', '[審查 reviewer] [major] 邊界沒測 → 要修');
runLog(['--close', '中止'], ge, 'E');

// 標準 13：不經 log.js 直接寫進任務檔的舊格式行照舊由門檻判讀
let eN = 1;
const direct = (line) => {
  runLog(['--new', `e${++eN}`, '--set', '計畫版本=1', '[證據 標準1] 測試通過'], ge, 'E');
  fs.writeFileSync(eFile(), eText().replace('## 紀錄\n', `## 紀錄\n[2026-12-01 10:00:00] ${line}\n`));
  return runLog(['--close', '完成'], ge, 'E');
};
const d1 = direct('[審查 reviewer @abc1234] 結論：可合併');
check('標準 13：直接寫進的假 SHA 可合併結論行 → --close 完成照舊通過', d1.code === 0 && fieldOf(eFile(), '狀態') === '完成', d1.err);
const d2 = direct('[審查 reviewer @abc1234] 第 2 輪結論：未通過（還有問題）');
check('標準 13：直接寫進的「第 2 輪結論：未通過（…）」而沒有 blocker／major → 照舊被門檻拒（含「未通過」）', d2.code === 1 && d2.err.includes('「未通過」'), d2.err);
runLog(['--close', '中止'], ge, 'E');
fs.rmSync(ge, { recursive: true, force: true });
}

done();
