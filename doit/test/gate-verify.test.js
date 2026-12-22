#!/usr/bin/env node
'use strict';
// 完成門檻（[22g]）：最後驗證失敗後的舊證據。不重審行在 gate-noreview.test.js。

const fs = require('fs');
const { check, done, GATE, mkVerify } = require('./helpers');
const { gateProblems, openFailures } = require('../tools/gate');

const { gv, start, must, dispatch, rejected, passed } = mkVerify('doit-gatev-');
const { EV, RV } = GATE;
const CLOSE = ['--close', '完成'];
const FAIL = (s) => `[紀錄] 最後驗證失敗：${s}`;
const FAILED = '最後驗證失敗後還沒重跑通過';

console.log('\n[22g] 最後驗證失敗：失敗之前的證據不算');
start([1, 2], '[證據 標準1、2] 通過');
dispatch();
must(FAIL('標準 1 TypeError'), RV);
rejected('失敗前的證據不算：只指出標準 1，不列標準 2', CLOSE, [FAILED, '標準 1', '[證據 標準N]'], ['標準 2']);
must('[證據 標準1] 重跑通過');
passed('失敗後重跑並重記證據 → 通過');

start([1, 2, 3], '[證據 標準1、2、3] 通過', FAIL('標準 1、3 逾時'));
dispatch();
must(RV);
rejected('一行多個編號，重新派工後仍算失敗 → 列標準 1、標準 3', CLOSE, [FAILED, '標準 1、標準 3'], ['標準 2']);
must('[證據 標準1、3] 重跑通過', FAIL('標準 3 又失敗'));
rejected('重記後同一條又失敗 → 以最後一次失敗為準', CLOSE, [FAILED, '標準 3'], ['標準 1']);

start([1, 2], '[證據 標準1、2] 通過', FAIL('整套測試掛了'), RV);
rejected('失敗行沒有編號 → 之前的證據全不算', CLOSE, [FAILED, '標準 1、標準 2']);
must('[證據 標準1、2] 重跑通過');
passed('失敗行沒有編號，之後全部重記 → 通過');

start([], EV, '[證據 標準2] 通過', FAIL('標準 1 TypeError'), RV);
rejected('沒有驗收標準表：失敗的標準 1 沒重記，不能靠標準 2 的證據過關', CLOSE, [FAILED, '標準 1']);
must(EV);
passed('沒有驗收標準表：重記標準 1 → 通過');
start([], EV, FAIL('不明'), RV);
rejected('沒有驗收標準表也沒有編號：之前的證據不算', CLOSE, [FAILED]);
must(EV);
passed('沒有驗收標準表也沒有編號：之後補一行證據 → 通過');

start([1, 3], '[證據 標準1、3] ok');
dispatch();
must(FAIL('標準 1/3 掛'), RV, '[證據 標準1] 重跑通過');
rejected('編號用斜線分隔、只重記標準 1 → 指出標準 3', CLOSE, [FAILED, '標準 3'], ['標準 1']);

start([1], '[證據 標準1] ok');
dispatch();
must('[紀錄] 最後驗證失敗（標準 1）：TypeError', RV);
rejected('失敗行用括號寫編號 → 仍算失敗', CLOSE, [FAILED, '標準 1']);
must('[證據 標準1] 重跑通過', '[紀錄] 最後驗證失敗 標準 1 TypeError');
rejected('失敗行漏冒號 → 仍算失敗', CLOSE, [FAILED, '標準 1']);

{
  const T = '0123456789ab';
  const probs = (nums, manual, ...ls) => gateProblems({ '計畫版本': '1', '等級': '低' },
    ls.map((l) => `[2026-12-02 10:00:00] ${l}${l.startsWith('[證據') && !l.includes('@樹:') ? ` @樹:${T}` : ''}`), false, nums, T, manual);
  const p1 = probs([1, 2, 3], [], '[證據 標準1、2、3] x', FAIL('標準 1-3 逾時'));
  check('編號寫成範圍時不猜，之前的證據全不算', p1.length === 1 && p1[0].includes('標準 1、標準 2、標準 3'), p1.join('｜'));
  const p2 = probs([1], [], '[證據 標準1] x', FAIL('標準 1 x'), '[證據 標準1] y @樹:fedcba987654');
  check('失敗後的證據指紋不符 → 失敗前的新鮮證據也不能頂替', p2.length === 1 && p2[0].includes(FAILED), p2.join('｜'));
  const p3 = probs([1, 2], [2], FAIL('環境壞了'), '[證據 標準1] x', '[未驗證 標準2] 需使用者手動確認');
  check('需手動確認的標準在失敗後記 [未驗證] 照舊不算缺', p3.length === 0, p3.join('｜'));
  const p4 = probs([1, 3], [], '[證據 標準1、3] x', FAIL('標準 1、33 x'), '[證據 標準1] y');
  check('3 誤打成 33、只重記標準 1 → 指出標準 3', p4.length === 1 && p4[0].includes(`${FAILED}：標準 3；`), p4.join('｜'));
  const open = (l) => JSON.stringify(openFailures(['[證據 標準1、2、3] x @樹:' + T, l], T, [1, 2, 3]).map((f) => f.nums));
  for (const t of ['標準 1/3 掛', '標準 1 3', '標準 1 & 3', '標準 1；3', '標準 1+3', '標準 1 和 3', '標準 1 TypeError、3 逾時',
    '標準 1（TypeError）、3（逾時）', '標準 1 TypeError；標準 3 逾時', '標準 1 TypeError 標準 3 逾時', '標準 1~3', '整套測試掛了',
    '標準 1、33 x', '標準 99 x']) {
    check(`讀不準編號就算全部標準：${t}`, open(FAIL(t)) === '[[1,2,3]]', open(FAIL(t)));
  }
  for (const l of ['[紀錄] 最後驗證失敗（標準 1）：TypeError', '[紀錄] 最後驗證失敗 標準 1 TypeError', '[紀錄] 最後驗證失敗']) {
    check(`沒有冒號或格式不符也是失敗行：${l}`, open(l) === '[[1,2,3]]', open(l));
  }
  for (const [t, nums] of [['標準 1 cli.js:3 TypeError', [1]], ['標準 1 exit 1', [1]], ['標準 1 預期 3 實得 4', [1]], ['標準 2 TypeError: x', [2]],
    ['標準 1、3 逾時', [1, 3]], ['標準1,標準3 逾時', [1, 3]]]) {
    check(`關鍵行裡的一般數字不當編號：${t}`, open(FAIL(t)) === JSON.stringify([nums]), open(FAIL(t)));
  }
  check('半形冒號照讀編號', open('[紀錄] 最後驗證失敗: 標準 2 x') === '[[2]]', open('[紀錄] 最後驗證失敗: 標準 2 x'));
}

fs.rmSync(gv, { recursive: true, force: true });

done();
