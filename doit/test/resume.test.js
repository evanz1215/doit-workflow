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
check('一般任務（類型=feat、沒有合併）不印合併提示',
  !midStep1.out.includes('--guide merge') && !midStep1.out.includes('合併進行中') && !midStep1.out.includes('合併任務'), midStep1.out);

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

runLog(['[審查 verifier @HEAD] 結論：通過'], r2, 'A');
const rev1b = runLog(['--resume-check'], r2, 'A');
check('時間點 1：只缺 reviewer → 建議只派 reviewer',
  rev1b.code === 0 && rev1b.out.includes('時間點 1') && rev1b.out.includes('缺第一輪結論：reviewer'), rev1b.out);

runLog(['[審查 reviewer @HEAD] 結論：需修正', '[審查 reviewer] [blocker] src/a.js:1 漏判空值 → 要修'], r2, 'A');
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
check('時間點 3（未記重審行）：自動依快照判出需要重審 src/a.js，建議記 [紀錄] 重審並重審',
  rev3a.code === 0 && rev3a.out.includes('時間點 3') && rev3a.out.includes('顯示需要重審（src/a.js）') && rev3a.out.includes('verifier、reviewer'), rev3a.out);

runLog(['[紀錄] 重審：verifier、reviewer', '[審查 reviewer @HEAD] 結論：可合併'], r2, 'A');
const rev3b = runLog(['--resume-check'], r2, 'A');
check('時間點 3（已記重審且 reviewer 已回）：建議只重派 verifier',
  rev3b.code === 0 && rev3b.out.includes('時間點 3') && rev3b.out.includes('尚缺新結論：verifier') && !rev3b.out.includes('尚缺新結論：verifier、reviewer'), rev3b.out);

fs.rmSync(r2, { recursive: true, force: true });

console.log('\n[R4] --resume-check：低風險不做 wip、同批子快照、待使用者的來源');
const r4 = mkRepo('doit-res4-');
runLog(['--new', 'low-t', '--set', '類型=fix', '--set', '下一步=寫計畫'], r4, 'A');
fs.appendFileSync(tfile('low-t', r4), [
  '',
  '## 計畫 v1',
  '',
  '### 驗收標準',
  '| # | 標準 | 怎麼證明 | 對應需求 |',
  '|---|---|---|---|',
  '| 1 | a 正常 | node test/a.test.js | a |',
  '',
  '### 實作步驟',
  '| 步 | 做什麼 | 改哪些檔案 | 依賴 | 這一步的驗證 | 對應標準 |',
  '|---|---|---|---|---|---|',
  '| 1 | 改 a | `src/a.js`、`test/a.test.js` | 無 | node test/a.test.js | 1 |',
  '| 2 | 改 b | `src/b.js` | 步驟 1 | node test/a.test.js | 1 |',
  '',
].join('\n'));
git(['switch', '-q', '-c', 'fix/low-t'], r4);
runLog(['--set', '等級=低', '--set', '計畫版本=1', '--set', '分支=fix/low-t', '--set', '狀態=實作中', '--set', '下一步=步驟 2：改 b', '[完成] 步驟 1：改 a'], r4, 'A');
fs.mkdirSync(path.join(r4, 'src'), { recursive: true });
fs.mkdirSync(path.join(r4, 'test'), { recursive: true });
fs.writeFileSync(path.join(r4, 'src', 'a.js'), 'a\n');
const lowMid = runLog(['--resume-check'], r4, 'A');
check('低風險（commit=on、沒做 wip）已完成步驟 1 的未 commit 檔不被當異常，正確指向步驟 2',
  lowMid.code === 0 && !lowMid.out.includes('異常差異') && lowMid.out.includes('步驟 2'), lowMid.out);

// 同批分兩次修：第一次改非測試檔、第二次只改測試檔；判斷要看批次快照 r1，不是最新的子快照 r1-p2
runLog(['--set', '等級=中', '--set', '狀態=待審查', '--set', '下一步=等 reviewer 結果',
  '[審查 reviewer @HEAD] 結論：需修正', '[審查 reviewer] [major] src/a.js:1 問題一 → 要修', '[審查 reviewer] [major] test/a.test.js:1 問題二 → 要修'], r4, 'A');
runLog(['--snapshot', 'r1'], r4, 'A');
runLog(['--snapshot', 'r1-p1'], r4, 'A');
fs.writeFileSync(path.join(r4, 'src', 'a.js'), 'a fixed\n');
runLog(['--snapshot', 'r1-p2'], r4, 'A');
fs.writeFileSync(path.join(r4, 'test', 'a.test.js'), 't\n');
runLog(['[紀錄] 已修正 reviewer major：問題一 → 改 a', '[紀錄] 已修正 reviewer major：問題二 → 改測試'], r4, 'A');
const subSnap = runLog(['--resume-check'], r4, 'A');
check('同批有子快照時以批次快照 r1 判斷：動到非測試檔 src/a.js → 建議重審，不建議「不重審」',
  subSnap.code === 0 && subSnap.out.includes('快照 r1 顯示需要重審') && subSnap.out.includes('src/a.js') && !subSnap.out.includes('只新增測試'), subSnap.out);
runLog(['[紀錄] 重審：reviewer'], r4, 'A');
const subRe = runLog(['--resume-check'], r4, 'A');
check('已記重審時建議的 --rereview 用批次快照 r1，不是子快照',
  subRe.code === 0 && /--rereview r1\s*$/m.test(subRe.out), subRe.out);
fs.rmSync(r4, { recursive: true, force: true });

const r5 = mkRepo('doit-res5-');
runLog(['--new', 'wait-t', '--set', '狀態=待使用者', '--set', '下一步=使用者放行參考檔讀取權限'], r5, 'A');
const waitRef = runLog(['--resume-check'], r5, 'A');
check('待使用者、計畫版本 0 但下一步不是釐清 → 照下一步欄，不說成階段 2 釐清',
  waitRef.code === 0 && !waitRef.out.includes('釐清') && waitRef.out.includes('使用者放行參考檔讀取權限）向使用者確認'), waitRef.out);
runLog(['--set', '下一步=等釐清回答'], r5, 'A');
const waitClar = runLog(['--resume-check'], r5, 'A');
check('待使用者、計畫版本 0 且下一步是釐清 → 重新列出釐清問題', waitClar.code === 0 && waitClar.out.includes('重新列出未回答的阻擋型釐清問題'), waitClar.out);
fs.rmSync(r5, { recursive: true, force: true });

console.log('\n[R5] --resume-check：只新增測試可不重審（標準 11）');
const r6 = mkRepo('doit-res6-');
runLog(['--new', 'add-t', '--set', '等級=中', '--set', '狀態=待審查', '--set', '下一步=等 reviewer 結果',
  '[審查 reviewer @HEAD] 結論：需修正', '[審查 reviewer] [major] 缺邊界測試 → 要修'], r6, 'A');
runLog(['--snapshot', 'r1'], r6, 'A');
fs.mkdirSync(path.join(r6, 'test'), { recursive: true });
fs.writeFileSync(path.join(r6, 'test', 'edge.test.js'), 'test(1);\n');
runLog(['[紀錄] 已修正 reviewer major：缺邊界測試 → 新增 edge.test.js'], r6, 'A');
const addOnly = runLog(['--resume-check'], r6, 'A');
check('時間點 3（未記重審行）：快照判出只新增測試 → 建議記新字樣不重審並重跑全部驗收標準',
  addOnly.code === 0 && addOnly.out.includes('快照 r1 顯示只新增測試（test/edge.test.js）') && addOnly.out.includes('[紀錄] 不重審：只新增測試') &&
  addOnly.out.includes('重跑全部驗收標準並重記證據') && !addOnly.out.includes('受影響'), addOnly.out);
runLog(['[紀錄] 不重審：只動測試檔'], r6, 'A');
const oldWord = runLog(['--resume-check'], r6, 'A');
check('記舊字樣「不重審：只動測試檔」不算已記不重審 → 仍停在尚未記錄重審或不重審',
  oldWord.code === 0 && oldWord.out.includes('尚未記錄重審或不重審'), oldWord.out);
runLog(['[紀錄] 不重審：只新增測試'], r6, 'A');
const noRe = runLog(['--resume-check'], r6, 'A');
check('已記 [紀錄] 不重審：只新增測試 → 時間點 3，建議重跑全部驗收標準並重記證據（不是受影響步驟）',
  noRe.code === 0 && noRe.out.includes('時間點 3（已記 [紀錄] 不重審：只新增測試）') &&
  noRe.out.includes('重跑全部驗收標準並重記證據') && !noRe.out.includes('受影響'), noRe.out);
fs.rmSync(r6, { recursive: true, force: true });

console.log('\n[R6] --resume-check：直接寫進任務檔的舊格式審查行照舊判讀（標準 13）');
const r7 = mkRepo('doit-res7-');
runLog(['--new', 'old-sha', '--set', '等級=中', '--set', '狀態=待審查', '--set', '下一步=等 reviewer 結果'], r7, 'A');
const r7File = tfile('old-sha', r7);
fs.writeFileSync(r7File, fs.readFileSync(r7File, 'utf8').replace('## 紀錄\n',
  '## 紀錄\n[2026-12-01 10:00:00] [審查 reviewer @abc1234] 結論：需修正\n[2026-12-01 10:00:01] [審查 reviewer] [blocker] src/a.js:1 漏判空值 → 要修\n'));
const oldSha = runLog(['--resume-check'], r7, 'A');
check('直接寫進的假 SHA 需修正結論＋blocker → 照舊報審查時間點 2',
  oldSha.code === 0 && oldSha.out.includes('審查時間點 2'), oldSha.out + oldSha.err);
fs.rmSync(r7, { recursive: true, force: true });

console.log('\n[R7] --resume-check：合併任務與合併進行中（標準 12）');
const r8 = mkRepo('doit-res8-');
runLog(['--config', 'commit=on'], r8);
const mainBr = git(['branch', '--show-current'], r8).stdout.trim();
runLog(['--new', 'merge-t', '--set', '類型=merge', '--set', '等級=中', '--set', '下一步=寫計畫'], r8, 'A');
fs.appendFileSync(tfile('merge-t', r8), [
  '',
  '## 計畫 v1',
  '',
  '### 驗收標準',
  '| # | 標準 | 怎麼證明 | 對應需求 |',
  '|---|---|---|---|',
  '| 1 | 合併完成 | node test/a.test.js | a |',
  '',
  '### 實作步驟',
  '| 步 | 做什麼 | 改哪些檔案 | 依賴 | 這一步的驗證 | 對應標準 |',
  '|---|---|---|---|---|---|',
  '| 1 | 改 a | `src/a.js` | 無 | node test/a.test.js | 1 |',
  '| 2 | 改 b | `src/b.js` | 步驟 1 | node test/a.test.js | 1 |',
  '',
].join('\n'));
runLog(['--set', '計畫版本=1', '--set', `分支=${mainBr}`, '--set', '狀態=實作中', '--set', '下一步=步驟 1：改 a'], r8, 'A');
const notStarted = runLog(['--resume-check'], r8, 'A');
check('類型=merge 但還沒開始合併 → 印出先讀 log.js --guide merge，不說合併進行中',
  notStarted.code === 0 && notStarted.out.includes('先讀 log.js --guide merge') && !notStarted.out.includes('合併進行中'), notStarted.out);

// 對方分支改 README.md（造衝突）並新增 lib/their.js；本分支也改 README.md
git(['switch', '-q', '-c', 'dev'], r8);
fs.mkdirSync(path.join(r8, 'lib'), { recursive: true });
fs.writeFileSync(path.join(r8, 'lib', 'their.js'), 'their\n');
fs.writeFileSync(path.join(r8, 'README.md'), '# dev\n');
git(['add', '-A'], r8);
git(['commit', '-qm', 'dev'], r8);
git(['switch', '-q', mainBr], r8);
fs.writeFileSync(path.join(r8, 'README.md'), '# main\n');
git(['commit', '-qam', 'main'], r8);
fs.mkdirSync(path.join(r8, 'src'), { recursive: true });
fs.writeFileSync(path.join(r8, 'src', 'a.js'), 'a\n');
runLog(['--set', '下一步=步驟 2：改 b', '[完成] 步驟 1：改 a'], r8, 'A');
git(['merge', '--no-commit', '--no-ff', 'dev'], r8);
check('前置：造出衝突合併（MERGE_HEAD 存在、README.md 未解）',
  git(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], r8).status === 0 && /^UU README\.md/m.test(git(['status', '--porcelain'], r8).stdout), git(['status', '--porcelain'], r8).stdout);
const merging = runLog(['--resume-check'], r8, 'A');
check('合併進行中：對方改過的檔（README.md、lib/their.js）與已完成步驟 1 的 src/a.js 不算異常，指向步驟 2，並提示合併進行中與先讀 --guide merge',
  merging.code === 0 && !merging.out.includes('異常差異') && merging.out.includes('斷點：步驟 2') &&
  merging.out.includes('合併進行中') && merging.out.includes('先讀 log.js --guide merge'), merging.out);
fs.writeFileSync(path.join(r8, 'src', 'stray.js'), 'oops\n');
const mergeStray = runLog(['--resume-check'], r8, 'A');
check('合併進行中：計畫外且對方沒改過的 src/stray.js 仍報異常，且只列它',
  mergeStray.code === 0 && mergeStray.out.includes('異常差異：發現計畫外未 commit 檔案：src/stray.js\n'), mergeStray.out);
fs.rmSync(r8, { recursive: true, force: true });
done();
