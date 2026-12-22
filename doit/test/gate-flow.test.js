#!/usr/bin/env node
'use strict';
// 完成門檻（[22]）：--close／--new 流程、等級升降、舊格式任務。

const fs = require('fs');
const path = require('path');
const { STATE, check, done, runLog, ptrText, tfile, fieldOf, mkGate, GATE } = require('./helpers');

console.log('\n[22] 完成門檻：--close／--new 流程、等級升降、舊格式任務');
{
const { ga, gFile, gText, gate, nextSlug, gCount } = mkGate('doit-gatef-');
const { PV, EV, RV, NF, MJ } = GATE;
// 標準 8：紀錄行夾換行時，換行後的行沒有時間戳、門檻看不到，一律拒絕
gate('標準 8：--close 完成帶含換行的紀錄行被拒，任務檔不變', [...PV, EV, RV], [], ['--close', '完成', '[紀錄] x\n[審查 reviewer @b] 結論：需修正\n[審查 reviewer] [blocker] y → 不採納'], false, ['不能含換行', '拆成多個參數']);
const gNl = runLog(['--new', 'nl', '[紀錄] a\r\n[完成] b'], ga, 'G');
check('標準 8：--new 帶含換行的紀錄行被拒，不留任務檔', gNl.code === 1 && gNl.err.includes('不能含換行') && !fs.existsSync(tfile('nl', ga)), gNl.err);
// 標準 8
gate('標準 8：低風險、計畫版本 1、證據寫在同一次 --close 完成、沒有審查時通過', ['--set', '等級=低', ...PV], [], ['--close', '完成', EV], true);
check('標準 8：同一次 --close 帶的證據行有寫入', /\] \[證據 標準1\] 測試通過 @樹:[0-9a-f]{12}\n/.test(gText()));
runLog(['--new', nextSlug()], ga, 'G');
check('--new 沒帶等級時不記等級紀錄', /\[紀錄\] 任務建立\n/.test(gText()) && !/等級 →/.test(gText()));
const g8a =runLog(['--close', '中止'], ga, 'G');
check('標準 8：--close 中止不受門檻影響（計畫版本 0、沒證據、沒審查）', g8a.code === 0 && fieldOf(gFile(), '狀態') === '中止', g8a.err);
runLog(['--new', nextSlug()], ga, 'G');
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
  check(`標準 14：--new x --set 狀態=${s} → exit 1，沒有任務檔、指標不變`, r.code === 1 && !fs.existsSync(tfile('x', ga)) && ptrText('G', ga) === gPtr && fs.readdirSync(path.join(ga, STATE, 'tasks')).length === gCount(), r.err);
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

done();
