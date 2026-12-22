#!/usr/bin/env node
'use strict';
// log.js --resume-check（[R8]）：派工指紋與最後驗證失敗。

const fs = require('fs');
const path = require('path');
const { check, done, runLog, mkRepo, tfile } = require('./helpers');

console.log('\n[R8] --resume-check：派工指紋與最後驗證失敗（標準 10）');
const r9 = mkRepo('doit-res9-');
let r9n = 0;
const R9 = (...a) => runLog(a, r9, 'A');
// 開一個 reviewer 已派工且可合併的中風險任務
const passedReview = (...lines) => {
  R9('--close', '中止');
  const slug = `d${++r9n}`;
  R9('--new', slug, '--set', '等級=中', '--set', '計畫版本=1', '--set', '下一步=等審查');
  fs.appendFileSync(tfile(slug, r9), '\n## 計畫 v1\n\n### 做法\n改\n');
  R9('--set', '狀態=待審查', '--set', '下一步=等審查');
  const p = R9('--prompt', 'reviewer');
  const l = R9('[審查 reviewer @HEAD] 結論：可合併', ...lines);
  check(`前置：${slug} 派工與結論已記`, p.code === 0 && l.code === 0, p.err + l.err);
};
const FAIL2 = '[紀錄] 最後驗證失敗：標準 2 TypeError: x';
const resume = (name, must, mustNot = []) => {
  const r = R9('--resume-check');
  check(name, r.code === 0 && must.every((s) => r.out.includes(s)) && !['直接進入階段 8', ...mustNot].some((s) => r.out.includes(s)), r.out + r.err);
};
const edit9 = (t) => fs.writeFileSync(path.join(r9, 'README.md'), t);

passedReview(FAIL2);
resume('有最後驗證失敗行、沒改檔 → 重跑失敗標準，仍失敗就拍快照', ['標準 2 TypeError: x', '重跑失敗的標準', '--snapshot']);
R9('[證據 標準2] 重跑通過');
resume('失敗後已重記該標準的證據 → 不再叫人重跑失敗標準', ['先補齊缺的或過期的 [證據 標準N]'], ['重跑失敗的標準']);

passedReview(FAIL2);
R9('--snapshot', 'r1');
edit9('# 修正\n');
resume('已改檔且有快照 → --diff-check 與重審', ['快照 r1 顯示需要重審（README.md）', '--diff-check r1', '[紀錄] 重審：reviewer', '--rereview r1']);

passedReview(FAIL2);
edit9('# 修正但沒拍快照\n');
resume('已改檔但沒有快照 → 全量重審', ['派工後又改了檔', '[紀錄] 重審：reviewer', '審全部變更'], ['--diff-check', '--rereview']);
R9('--snapshot', 'late');
resume('改完才拍快照（快照後沒有變更）→ 仍是全量重審，不建議不重審', ['審全部變更'], ['--diff-check', '--rereview', '不重審']);

passedReview();
resume('都通過 → 先補齊缺的或過期的證據', ['所有審查皆已通過', '先補齊缺的或過期的 [證據 標準N]']);
R9('--prompt', 'reviewer');
resume('重新派工後還沒有新結論 → 只重派 reviewer', ['尚缺新結論：reviewer', '審全部變更'], ['先補齊缺的']);

passedReview(FAIL2);
R9('--prompt', 'reviewer');
R9('[審查 reviewer @HEAD] 結論：可合併');
resume('失敗後重新派工並取得新結論，但沒重記證據 → 仍叫人重跑失敗標準', ['標準 2 TypeError: x', '重跑失敗的標準'], ['所有審查皆已通過']);

const newTest = path.join(r9, 'test', 'n.test.js');
const addTest9 = () => { fs.mkdirSync(path.dirname(newTest), { recursive: true }); fs.writeFileSync(newTest, 'test(1);\n'); };
passedReview();
edit9('# 快照前就改了\n');
R9('--snapshot', 'r1');
addTest9();
resume('快照前改了 README.md、快照後只新增測試 → 全量重審，不建議不重審也不拿快照當基準', ['[紀錄] 重審：reviewer', '審全部變更'], ['不重審：', '--rereview']);
R9('[紀錄] 重審：reviewer');
resume('同上，已宣告重審 → 仍是審全部變更', ['尚缺新結論：reviewer', '審全部變更'], ['--rereview']);

fs.rmSync(newTest);
passedReview();
addTest9();
resume('派工後只新增測試（沒拍快照）→ 建議記不重審', ['只新增測試（test/n.test.js）', '[紀錄] 不重審：只新增測試'], ['[紀錄] 重審：']);

passedReview();
R9('--snapshot', 'r1');
edit9('# 重審到一半\n');
R9('[紀錄] 重審：reviewer');
R9('--prompt', 'reviewer', '--rereview', 'r1');
resume('快照就是上次審查的內容，重審派工後中斷 → 仍用 --rereview r1', ['尚缺新結論：reviewer', '--rereview r1']);
fs.rmSync(r9, { recursive: true, force: true });
done();
