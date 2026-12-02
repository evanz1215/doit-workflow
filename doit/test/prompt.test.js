#!/usr/bin/env node
'use strict';
// log.js --prompt：機械組裝 subagent prompt，驗證隔離不洩漏（無 ## 紀錄／任務檔路徑）、已定的決定、平行提示與重審快照 diff。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { check, done, runLog, mkRepo, tfile } = require('./helpers');

// 與 analyze-log.js 相同的審查隔離正則
const DOIT_FILE_RE = /\.doit[\\/]+(tasks|plans)/;

console.log('\n[P1] --prompt 四角色組裝與機械隔離驗證');
const repo = mkRepo('doit-prompt-');
runLog(['--new', 'pay-api', '--set', '類型=feat', '--set', '等級=高', '--set', '命中條件=改對外介面', '--set', '下一步=探索'], repo, 'P');
const tf = tfile('pay-api', repo);

// 寫入完整任務檔（刻意在需求原文塞來源行、在紀錄塞錯誤與證據，驗證審查 prompt 會機械濾掉）
let raw = fs.readFileSync(tf, 'utf8');
raw = raw
  .replace('## 需求原文\n', '## 需求原文\n新增付款 API，金額保留兩位小數。\n來源：.doit/plans/20261201-billing.md T1\n')
  .replace('## 基準檢查\n', '## 基準檢查\n- `npm test` | package.json | 40 過 0 敗\n')
  .replace('## 影響範圍\n', '## 影響範圍\n- `src/pay.js:formatAmount` → `src/checkout.js:12`\n')
  .replace('## 專案慣例\n', '## 專案慣例\n- 一律用繁體中文回報\n- 禁止使用第三方套件\n');
raw += [
  '',
  '## 計畫 v1',
  '',
  '### 做法',
  '新增 `src/pay.js` 與測試。',
  '',
  '### 需要你決定',
  '- 捨入方式 → 預設：四捨五入；另一個選擇：無條件捨去；影響：金額尾數不同',
  '',
  '### 假設',
  '- 輸入皆為有限數字（已查證：`src/checkout.js:12`）',
  '',
  '### 驗收標準',
  '| # | 標準 | 怎麼證明 | 對應需求 |',
  '|---|---|---|---|',
  '| 1 | `formatAmount(1.235)` 回傳 `"1.24"` | `node test/pay.test.js` | 金額保留兩位小數 |',
  '| 2 | API 回 200 | `node test/api.test.js` | 新增付款 API |',
  '',
  '### 實作步驟',
  '| 步 | 做什麼 | 改哪些檔案 | 依賴 | 這一步的驗證 | 對應標準 |',
  '|---|---|---|---|---|---|',
  '| 1 | 實作 `formatAmount` | `src/pay.js`、`test/pay.test.js` | 無 | `node test/pay.test.js` | 1 |',
  '| 2 | 實作 API route | `src/api.js`、`test/api.test.js` | 步驟 1 | `node test/api.test.js` | 2 |',
  '| 3 | 補文件 | `docs/api.md` | 無 | 檢查連結 | 2 |',
  '',
  '### 測試策略',
  '單元測試加邊界值。',
  '',
  '### 範圍外',
  '- 退款流程（下一期）',
  '',
].join('\n');
fs.writeFileSync(tf, raw);

runLog([
  '--set', '計畫版本=1',
  '[紀錄] 已定的決定：捨入方式採四捨五入（整體同意）',
  '[完成] 步驟 1：src/pay.js 匯出 formatAmount',
  '[錯誤 來源：agent 分類：實作] 內部推理機密：不該被審查者看到',
  '[證據 標準1] node test/pay.test.js 10 過 0 敗',
], repo, 'P');

// 1. plan-critic（首審與第二輪重審）
const pc1 = runLog(['--prompt', 'plan-critic'], repo, 'P');
check('plan-critic 首審：含需求、計畫全文、影響範圍、專案慣例，不含 ## 紀錄／錯誤／證據／.doit 路徑',
  pc1.code === 0 && pc1.out.includes('新增付款 API') && pc1.out.includes('## 計畫 v1') && pc1.out.includes('src/checkout.js:12') &&
  pc1.out.includes('禁止使用第三方套件') && !pc1.out.includes('## 紀錄') && !pc1.out.includes('內部推理機密') &&
  !pc1.out.includes('[證據 標準1]') && !DOIT_FILE_RE.test(pc1.out), pc1.out + pc1.err);

const pc2 = runLog(['--prompt', 'plan-critic', '--rereview', '驗收標準、實作步驟'], repo, 'P');
check('plan-critic 第二輪：含修改過的節提示且仍貼完整計畫',
  pc2.code === 0 && pc2.out.includes('這是第二輪，只看以下修改過的部分：驗收標準、實作步驟') && pc2.out.includes('## 計畫 v1'), pc2.out);

// 2. implementer（步驟 2、平行、重派試過的改法、修審查意見）
const im2 = runLog(['--prompt', 'implementer', '--step', '2', '--parallel', '2,3', '--tried', '改 src/api.js:10 → TypeError: x is undefined'], repo, 'P');
check('implementer 步驟 2：含步驟 2、只抽標準 2、含步驟 1 產出、含已定的決定、含平行步驟 3 檔案、含試過的改法',
  im2.code === 0 && im2.out.includes('## 這一步（步驟 2）') && im2.out.includes('API 回 200') && !im2.out.includes('formatAmount(1.235)') &&
  im2.out.includes('步驟 1：src/pay.js 匯出 formatAmount') && im2.out.includes('捨入方式採四捨五入') &&
  im2.out.includes('## 同批平行的步驟') && im2.out.includes('docs/api.md') && im2.out.includes('TypeError: x is undefined') &&
  !im2.out.includes('內部推理機密'), im2.out + im2.err);
check('implementer 步驟 2：含「## 做法」與做法原文，且在對應的驗收標準之前',
  im2.out.includes('## 做法\n新增 `src/pay.js` 與測試。') && im2.out.indexOf('## 做法') < im2.out.indexOf('## 對應的驗收標準'), im2.out);

const imFix = runLog(['--prompt', 'implementer', '--fix', '[reviewer] src/pay.js:5 漏判 NaN', '--files', 'src/pay.js,test/pay.test.js', '--verify', 'node test/pay.test.js'], repo, 'P');
check('implementer --fix：含修審查意見、全部步驟已完成與指定檔案／驗證',
  imFix.code === 0 && imFix.out.includes('## 這一步（修審查意見）') && imFix.out.includes('漏判 NaN') &&
  imFix.out.includes('全部步驟已完成') && imFix.out.includes('src/pay.js,test/pay.test.js'), imFix.out + imFix.err);
check('implementer --fix：含「## 做法」與做法原文', imFix.out.includes('## 做法\n新增 `src/pay.js` 與測試。'), imFix.out);
check('implementer 單一 --fix：意見原樣帶入，不加編號也不加「共 1 條」',
  imFix.out.includes('[reviewer] src/pay.js:5 漏判 NaN') && !imFix.out.includes('1. [reviewer]') && !imFix.out.includes('共 1 條'), imFix.out);

const imFix2 = runLog(['--prompt', 'implementer', '--fix', '意見甲', '--fix', '意見乙'], repo, 'P');
check('implementer 多個 --fix：全部保留，依序編號、每條一行',
  imFix2.code === 0 && imFix2.out.includes('共 2 條，全部都要修：\n1. 意見甲\n2. 意見乙'), imFix2.out + imFix2.err);
const fixTailMissing = runLog(['--prompt', 'implementer', '--fix', '甲', '--fix'], repo, 'P');
check('--fix 尾端缺值仍 exit 1 並報原錯誤', fixTailMissing.code === 1 && fixTailMissing.err.includes('--fix 需要意見原文'), fixTailMissing.err);
const fixEmpty = runLog(['--prompt', 'implementer', '--fix', ''], repo, 'P');
check('--fix 空字串仍 exit 1 並報原錯誤', fixEmpty.code === 1 && fixEmpty.err.includes('--fix 需要意見原文'), fixEmpty.err);

// 3. verifier 與 reviewer（首審：高風險自動加平行提示行；嚴格零洩漏）
const v1 = runLog(['--prompt', 'verifier'], repo, 'P');
check('verifier 首審：含驗收標準、基準檢查、已定的決定、暫存目錄，不含 ## 紀錄／證據／.doit 路徑',
  v1.code === 0 && v1.out.includes('## 驗收標準') && v1.out.includes('40 過 0 敗') && v1.out.includes('捨入方式採四捨五入') &&
  v1.out.includes('暫存目錄：') && !v1.out.includes('## 紀錄') && !v1.out.includes('[證據 標準1]') && !DOIT_FILE_RE.test(v1.out), v1.out + v1.err);

const rv1 = runLog(['--prompt', 'reviewer'], repo, 'P');
check('高風險 reviewer 首審：自動加與 verifier 平行提示行、含指定計畫節與慣例、不含 ## 紀錄與 .doit 路徑',
  rv1.code === 0 && rv1.out.includes('你與 verifier 平行，以讀 diff 為主，不跑整套測試或 build') &&
  rv1.out.includes('### 做法') && rv1.out.includes('### 範圍外') && !rv1.out.includes('### 測試策略') &&
  !rv1.out.includes('## 紀錄') && !rv1.out.includes('內部推理機密') && !DOIT_FILE_RE.test(rv1.out), rv1.out + rv1.err);

// 中風險 reviewer 不含平行提示行
runLog(['--set', '等級=中'], repo, 'P');
const rvMed = runLog(['--prompt', 'reviewer'], repo, 'P');
check('中風險 reviewer 首審：不含高風險平行提示行', rvMed.code === 0 && !rvMed.out.includes('你與 verifier 平行'), rvMed.out);
runLog(['--set', '等級=高'], repo, 'P');

// 4. 重審（帶快照＋未追蹤檔修改＋--out 寫檔）
fs.writeFileSync(path.join(repo, 'new-untracked.js'), 'v1\n');
runLog(['--snapshot', 'r1'], repo, 'P');
fs.writeFileSync(path.join(repo, 'new-untracked.js'), 'v2\n');
const vRe = runLog(['--prompt', 'verifier', '--rereview', 'r1', '--rerun', '標準 1', '--opinion', '[reviewer] src/pay.js:5 漏判 NaN'], repo, 'P');
check('verifier 重審：含快照 diff、只重跑、上一輪意見與未追蹤檔 diff 指令',
  vRe.code === 0 && vRe.out.includes('## 變更（重審 verifier）') && vRe.out.includes('只重跑：標準 1') &&
  vRe.out.includes('[reviewer] src/pay.js:5 漏判 NaN') && vRe.out.includes('new-untracked.js') && vRe.out.includes('git diff --no-index'), vRe.out + vRe.err);

const outPath = path.join(os.tmpdir(), `doit-prompt-out-${process.pid}.txt`);
const rvRe = runLog(['--prompt', 'reviewer', '--rereview', 'missing-snap', '--opinion', '[verifier] 邊界失敗', '--out', outPath], repo, 'P');
const outText = fs.existsSync(outPath) ? fs.readFileSync(outPath, 'utf8') : '';
check('reviewer 重審（快照遺失＋--out）：退回全量 diff 並寫入檔案',
  rvRe.code === 0 && rvRe.out.includes('已輸出 reviewer prompt') && outText.includes('快照遺失，這是全量 diff') && outText.includes('[verifier] 邊界失敗'), rvRe.out + rvRe.err + outText);
fs.rmSync(outPath, { force: true });

// 5. 錯誤參數檢查
check('不認識的角色被拒', runLog(['--prompt', 'unknown'], repo, 'P').code === 1);
check('implementer 沒給 --step 也沒給 --fix 被拒', runLog(['--prompt', 'implementer'], repo, 'P').code === 1);
check('不存在的步驟編號被拒', runLog(['--prompt', 'implementer', '--step', '99'], repo, 'P').code === 1);

fs.rmSync(repo, { recursive: true, force: true });
done();
