#!/usr/bin/env node
'use strict';
// log.js --resume-check：確定性中斷接續狀態機測試（session 接手、worktree/分支異常、實作單步/平行/commit=off、待審查三時間點）。

const fs = require('fs');
const path = require('path');
const { STATE, check, done, runLog, git, mkRepo, tname, tfile } = require('./helpers');

console.log('\n[R1] --resume-check：無任務、單一可接手、分支異常');
const r1 = mkRepo('doit-res1-');
const none = runLog(['--resume-check'], r1, 'A');
check('無任務時回「無可接續的任務」', none.code === 0 && none.out.includes('無可接續的任務'), none.out + none.err);

runLog(['--new', 't1', '--set', '下一步=探索'], r1, 'A');
const oneClaim = runLog(['--resume-check'], r1, 'B');
check('別的 session 有 1 個未結束任務 → 建議直接 --claim',
  oneClaim.code === 0 && oneClaim.out.includes(`log.js --claim ${tname('t1')}`), oneClaim.out + oneClaim.err);

// 分支不符異常
git(['checkout', '-q', '-b', 'wrong/branch'], r1);
const badBr = runLog(['--resume-check'], r1, 'A');
check('目前分支與 base 不符（尚未開分支）→ 回異常差異並要求問使用者',
  badBr.code === 0 && badBr.out.includes('異常差異') && badBr.out.includes('wrong/branch') && badBr.out.includes('狀態=待使用者'), badBr.out + badBr.err);
fs.rmSync(r1, { recursive: true, force: true });

console.log('\n[R2] --resume-check：實作中（單步、平行、計畫外檔案、commit=off）');
const r2 = mkRepo('doit-res2-');
runLog(['--config', 'commit=on'], r2);
runLog(['--new', 'impl-t', '--set', '類型=feat', '--set', '下一步=寫計畫'], r2, 'A');
const tf2 = tfile('impl-t', r2);
fs.appendFileSync(tf2, [
  '',
  '## 計畫 v1',
  '',
  '### 做法',
  '加兩個模組',
  '',
  '### 驗收標準',
  '| # | 標準 | 怎麼證明 | 對應需求 |',
  '|---|---|---|---|',
  '| 1 | a 正常 | node a.test.js | a |',
  '| 2 | b 正常 | node b.test.js | b |',
  '',
  '### 實作步驟',
  '| 步 | 做什麼 | 改哪些檔案 | 依賴 | 這一步的驗證 | 對應標準 |',
  '|---|---|---|---|---|---|',
  '| 1 | 做 a | `src/a.js`、`test/a.test.js` | 無 | node test/a.test.js | 1 |',
  '| 2 | 做 b | `src/b.js`、`test/b.test.js` | 無 | node test/b.test.js | 2 |',
  '',
].join('\n'));
runLog(['--set', '計畫版本=1', '--set', '狀態=待批准', '--set', '下一步=等批准'], r2, 'A');
const waitAppr = runLog(['--resume-check'], r2, 'A');
check('待批准 → 提示重新提交批准請求、不可開工', waitAppr.code === 0 && waitAppr.out.includes('等待批准計畫 v1') && waitAppr.out.includes('不可直接開工'), waitAppr.out);

git(['switch', '-q', '-c', 'feat/impl-t'], r2);
runLog(['--set', '分支=feat/impl-t', '--set', '狀態=實作中', '--set', '下一步=步驟 1：做 a'], r2, 'A');
fs.mkdirSync(path.join(r2, 'src'), { recursive: true });
fs.writeFileSync(path.join(r2, 'src', 'a.js'), 'a\n');
const midStep1 = runLog(['--resume-check'], r2, 'A');
check('實作中步驟 1 有清單內未 commit 檔 → 建議從第 2 拍核對繼續',
  midStep1.code === 0 && midStep1.out.includes('步驟 1') && midStep1.out.includes('第 2 拍'), midStep1.out);

fs.writeFileSync(path.join(r2, 'src', 'stray.js'), 'oops\n');
const stray = runLog(['--resume-check'], r2, 'A');
check('實作中有計畫外檔案 → 標異常差異並要求問使用者',
  stray.code === 0 && stray.out.includes('異常差異') && stray.out.includes('src/stray.js'), stray.out);
fs.rmSync(path.join(r2, 'src', 'stray.js'));

// 平行批次中斷：步驟 1、2 檔案都在聯集內
runLog(['--set', '下一步=步驟 1、2（平行）：等 implementer 回報後核對'], r2, 'A');
fs.writeFileSync(path.join(r2, 'src', 'b.js'), 'b\n');
const par = runLog(['--resume-check'], r2, 'A');
check('平行批次中斷且檔案都在聯集內 → 識別為平行批次並建議依編號核對與合併驗證',
  par.code === 0 && par.out.includes('平行批次中斷') && par.out.includes('合併驗證'), par.out);

// commit=off 時已完成步驟 1 的檔案仍在工作目錄：不誤判為計畫外
runLog(['--config', 'commit=off'], r2);
runLog(['--set', '下一步=步驟 2：做 b', '[完成] 步驟 1：做 a'], r2, 'A');
const offMid = runLog(['--resume-check'], r2, 'A');
check('commit=off 時已完成步驟 1 的未 commit 檔不被當異常，正確指向步驟 2',
  offMid.code === 0 && !offMid.out.includes('異常差異') && offMid.out.includes('步驟 2'), offMid.out);

console.log('\n[R3] --resume-check：待審查三時間點');
runLog(['--set', '等級=高', '--set', '狀態=待審查', '--set', '下一步=等審查'], r2, 'A');
const rev1a = runLog(['--resume-check'], r2, 'A');
check('時間點 1：兩邊都缺結論 → 建議派 verifier、reviewer',
  rev1a.code === 0 && rev1a.out.includes('時間點 1') && rev1a.out.includes('verifier、reviewer'), rev1a.out);

runLog(['[審查 verifier @abc1234] 結論：通過'], r2, 'A');
const rev1b = runLog(['--resume-check'], r2, 'A');
check('時間點 1：只缺 reviewer → 建議只派 reviewer',
  rev1b.code === 0 && rev1b.out.includes('時間點 1') && rev1b.out.includes('缺第一輪結論：reviewer'), rev1b.out);

runLog(['[審查 reviewer @abc1234] 結論：需修正', '[審查 reviewer] [blocker] src/a.js:1 漏判空值 → 要修'], r2, 'A');
runLog(['--snapshot', 'r1', '--note', '修 reviewer blocker'], r2, 'A');
const rev2a = runLog(['--resume-check'], r2, 'A');
check('時間點 2：有快照但檔案未改 → 判為修正尚未開始（重派不計失敗次數）',
  rev2a.code === 0 && rev2a.out.includes('時間點 2') && rev2a.out.includes('修正尚未開始'), rev2a.out);

fs.writeFileSync(path.join(r2, 'src', 'a.js'), 'a fixed\n');
const rev2b = runLog(['--resume-check'], r2, 'A');
check('時間點 2：快照後已有檔案變更 → 判為修正進行中',
  rev2b.code === 0 && rev2b.out.includes('時間點 2') && rev2b.out.includes('修正進行中') && rev2b.out.includes('src/a.js'), rev2b.out);

runLog(['[紀錄] 已修正 reviewer blocker：漏判空值 → 補空值檢查'], r2, 'A');
const rev3a = runLog(['--resume-check'], r2, 'A');
check('時間點 3（未記重審行）：自動依快照判出動到非測試檔 src/a.js，建議記 [紀錄] 重審並重審',
  rev3a.code === 0 && rev3a.out.includes('時間點 3') && rev3a.out.includes('動到非測試檔') && rev3a.out.includes('verifier、reviewer'), rev3a.out);

runLog(['[紀錄] 重審：verifier、reviewer', '[審查 reviewer @def5678] 結論：可合併'], r2, 'A');
const rev3b = runLog(['--resume-check'], r2, 'A');
check('時間點 3（已記重審且 reviewer 已回）：建議只重派 verifier',
  rev3b.code === 0 && rev3b.out.includes('時間點 3') && rev3b.out.includes('尚缺新結論：verifier') && !rev3b.out.includes('尚缺新結論：verifier、reviewer'), rev3b.out);

fs.rmSync(r2, { recursive: true, force: true });
done();
