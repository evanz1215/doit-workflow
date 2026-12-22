#!/usr/bin/env node
'use strict';
// 完成門檻（[22f]）：派工指紋與不重審行。

const fs = require('fs');
const path = require('path');
const { STATE, check, done, runLog, git, mkRepo, ptrText, fieldOf, GATE } = require('./helpers');

console.log('\n[22f] 派工指紋：最後一次派工後改過檔就要重審，只新增測試可用不重審行代替');
{
const gr = mkRepo('doit-gatef-');
const L = (...a) => runLog(a, gr, 'F');
const fFile = () => path.join(gr, STATE, 'tasks', ptrText('F', gr));
const fText = () => fs.readFileSync(fFile(), 'utf8');
const { EV, RV, NRR } = GATE;
const VV = '[審查 verifier @HEAD] 結論：通過';
const readme = (t) => fs.writeFileSync(path.join(gr, 'README.md'), t);
const testFile = path.join(gr, 'test', 'a.test.js');
const addTest = () => { fs.mkdirSync(path.dirname(testFile), { recursive: true }); fs.writeFileSync(testFile, 'test(1);\n'); };
const rmTest = () => fs.rmSync(testFile, { force: true });
let fN = 0;
const start = (tier = '中') => {
  rmTest();
  L('--new', `f${++fN}`, '--set', `等級=${tier}`, '--set', '計畫版本=1', '--set', '下一步=審查');
  fs.appendFileSync(fFile(), '\n## 計畫 v1\n\n### 做法\n改\n');
  L('--set', '狀態=待審查', '--set', '下一步=等審查');
};
const dispatch = (...who) => { for (const w of who) { const r = L('--prompt', w); if (r.code !== 0) check(`前置：派工 ${w}`, false, r.err); } };
const rejected = (name, must, mustNot = []) => {
  const before = fText();
  const r = L('--close', '完成');
  check(name, r.code === 1 && fText() === before && must.every((s) => r.err.includes(s)) && !mustNot.some((s) => r.err.includes(s)), `exit ${r.code}：${r.err}`);
};
const passed = (name) => {
  const r = L('--close', '完成');
  check(name, r.code === 0 && fieldOf(fFile(), '狀態') === '完成', r.err);
};
const abort = () => L('--close', '中止');
const STALE = '派工後又改了檔';

start();
dispatch('reviewer');
readme('# 標準4\n');
L(RV, EV);
rejected('標準 4：派工後改 README.md，記可合併與新證據 → 被拒且任務檔不變', [`reviewer ${STALE}`]);
dispatch('reviewer');
rejected('標準 5：派工行在最後結論之後 → 被拒，指出還沒有新結論', ['reviewer 最後一次派工之後還沒有結論'], [STALE]);
L(RV);
passed('標準 4：重新派工並補新結論 → 通過');

start();
dispatch('reviewer');
L(RV, EV);
passed('標準 5：派工後沒改檔 → 通過');
readme('# commit hook 改過\n');
L('--set', '狀態=待審查', '--set', '下一步=修交付 commit 失敗');
L(EV);
rejected('標準 8：完成後 commit hook 改了檔，回待審查只重記證據 → 被拒', [`reviewer ${STALE}`]);
L('[紀錄] 重審：reviewer');
dispatch('reviewer');
L(RV);
passed('標準 8：全量重審取得新結論 → 通過');

start();
L(RV);
readme('# 舊任務\n');
L(EV);
passed('標準 5：沒有任何派工行的舊任務 → 照舊通過');

start('高');
dispatch('reviewer');
L(VV, RV, EV);
rejected('標準 5：高風險只有 reviewer 的派工行 → 被拒並指出 verifier', ['缺 verifier 的派工紀錄'], ['缺 reviewer', STALE]);
abort();

start('高');
dispatch('verifier');
readme('# verifier 過期\n');
dispatch('reviewer');
L(VV, RV, EV);
rejected('標準 5：高風險只有 verifier 指紋過期 → 只報 verifier', [`verifier ${STALE}`], [`reviewer ${STALE}`]);
abort();

start();
dispatch('reviewer');
L(RV);
addTest();
L(NRR, EV);
const tree = require('../tools/snapshot').treeId(gr).slice(0, 12);
check('標準 6：不重審行由 log.js 附上目前工作樹指紋', fText().includes(`${NRR} @樹:${tree}\n`), fText());
readme('# 標準6\n');
L(EV);
rejected('標準 6：記不重審之後又改 README.md 並重記證據 → 被拒', [`reviewer ${STALE}`]);
abort();

start();
dispatch('reviewer');
L(RV);
addTest();
L(NRR, EV);
passed('標準 6：派工後只新增測試檔並記不重審與新證據 → 通過');

start();
addTest();
L(NRR);
rmTest();
dispatch('reviewer');
L(RV);
addTest();
L(EV);
rejected('標準 6：不重審行寫在最後派工之前（指紋相同）→ 不算數', [`reviewer ${STALE}`]);
abort();

start();
dispatch('reviewer');
addTest();
L(NRR);
L(RV, EV);
rejected('標準 6：不重審行寫在派工之後、結論之前 → 不算數', [`reviewer ${STALE}`]);

abort();

const BL = (s) => `[審查 reviewer] [blocker] a.js:1 空值會壞 → ${s}`;
start();
dispatch('reviewer');
L(GATE.NF, BL('待使用者決定：node a.js 印出 0'), EV);
L('--set', '狀態=待使用者', '--set', '下一步=使用者決定 blocker 是否成立');
L('--set', '狀態=待審查', '--set', '下一步=重派 reviewer', '[紀錄] 已定的決定：a.js 空值 → 維持現狀，回傳 0');
rejected('有爭議的 blocker：只記已定的決定、沒重派 → 被拒', ['reviewer 有 1 條待處理的 blocker']);
const again = L('--prompt', 'reviewer', '--stdout');
check('有爭議的 blocker：重派的 prompt 帶已定的決定', again.code === 0 && again.out.includes('a.js 空值 → 維持現狀，回傳 0'), again.out + again.err);
rejected('有爭議的 blocker：重派後還沒有新結論 → 被拒', ['reviewer 最後一次派工之後還沒有結論']);
L(RV);
passed('有爭議的 blocker：重派並取得可合併 → 通過，不用改檔也不用重記證據');

start();
dispatch('reviewer');
L(GATE.NF, BL('不採納：重現不出來'), EV);
rejected('blocker 寫不採納 → 仍被拒', ['blocker 不能不採納']);

for (const line of [`[紀錄] 派工 reviewer @樹:${tree}`, `[紀錄] 派工 verifier @樹:${tree}`, `${NRR} @樹:${tree}`]) {
  const before = fText();
  const r = L('[紀錄] 這行不該寫入', line);
  check(`標準 7：自己寫「${line.slice(0, 18)}… @樹:」被拒且任務檔不變`, r.code === 1 && r.err.includes('不能自己寫') && fText() === before, r.err);
}
const ok7 = L('[紀錄] 派工紀錄的 @樹: 由工具附上');
check('標準 7：一般 [紀錄] 提到 @樹: 仍可寫', ok7.code === 0 && fText().includes('[紀錄] 派工紀錄的 @樹: 由工具附上\n'), ok7.err);
abort();
check('前置：測試沒有動到暫存 repo 的 index', git(['diff', '--cached', '--name-only'], gr).stdout === '');
fs.rmSync(gr, { recursive: true, force: true });
}

done();
