#!/usr/bin/env node
'use strict';
// 完成門檻（[22]）：計畫版本、證據、審查意見與修正行。

const fs = require('fs');
const { done, check, mkGate, GATE } = require('./helpers');

console.log('\n[22] 完成門檻：設完成前機械檢查計畫版本、證據、審查');
{
const { ga, gate } = mkGate('doit-gate-');
const { PV, EV, RV, NF, MJ, NRR } = GATE;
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
gate('標準 6：一條「→ 要修」的 major 沒有修正行被拒，訊息含修正行格式', [...PV, EV, NF, MJ('a')], [], null, false, ['1 條待處理的 major', '[紀錄] 已修正 reviewer major：']);
gate('標準 6：有修正行但沒重審也沒記不重審 → 被拒', [...PV, EV, NF, MJ('a')], [['[紀錄] 已修正 reviewer major：a → 改了 a.js']], null, false, ['尚未重審', '[紀錄] 不重審：只新增測試']);
gate('標準 11：補修正行＋[紀錄] 不重審：只新增測試 → 通過', [...PV, EV, NF, MJ('a')], [['[紀錄] 已修正 reviewer major：a → 新增 a.test.js', NRR]], null, true);
gate('標準 11：舊字樣 [紀錄] 不重審：只動測試檔 不再放行 → 被擋（尚未重審）', [...PV, EV, NF, MJ('a')], [['[紀錄] 已修正 reviewer major：a → 改了 a.test.js', '[紀錄] 不重審：只動測試檔']], null, false, ['尚未重審', '[紀錄] 不重審：只新增測試']);
gate('標準 6：兩條待處理只補一行仍被拒', [...PV, EV, NF, MJ('a'), MJ('b'), '[紀錄] 已修正 reviewer major：a → 改了', NRR], [], null, false, ['2 條待處理的 major，只有 1 行修正紀錄']);
gate('標準 6：一條意見行寫「→ 已修正」、另一條「→ 要修」沒有修正行被拒（意見行不抵修正行）', [...PV, EV, NF, '[審查 reviewer] [major] a → 已修正：改了', MJ('b')], [], null, false, ['1 條待處理的 major，只有 0 行修正紀錄']);
gate('標準 6：verifier 的修正行不抵 reviewer 的 major', [...PV, EV, NF, MJ('a'), '[紀錄] 已修正 verifier major：a → 改了', NRR], [], null, false, ['[紀錄] 已修正 reviewer major：']);
gate('標準 6：blocker 的修正行不抵 major', [...PV, EV, NF, MJ('a'), '[紀錄] 已修正 reviewer blocker：a → 改了', NRR], [], null, false, ['[紀錄] 已修正 reviewer major：']);
gate('標準 6：blocker「→ 要修」＋ blocker 修正行＋不重審通過', [...PV, EV, NF, '[審查 reviewer] [blocker] a → 要修', '[紀錄] 已修正 reviewer blocker：a → 改了', NRR], [], null, true);
fs.rmSync(ga, { recursive: true, force: true });
}

done();
