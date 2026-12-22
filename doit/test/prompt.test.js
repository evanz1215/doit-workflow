#!/usr/bin/env node
'use strict';
// log.js --prompt：機械組裝 subagent prompt，驗證隔離不洩漏（無 ## 紀錄／任務檔路徑）、已定的決定、平行提示與重審快照 diff。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { check, done, runLog, mkRepo, tfile, git } = require('./helpers');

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
const pc1 = runLog(['--prompt', 'plan-critic', '--stdout'], repo, 'P');
check('plan-critic 首審：含需求、計畫全文、影響範圍、專案慣例，不含 ## 紀錄／錯誤／證據／.doit 路徑',
  pc1.code === 0 && pc1.out.includes('新增付款 API') && pc1.out.includes('## 計畫 v1') && pc1.out.includes('src/checkout.js:12') &&
  pc1.out.includes('禁止使用第三方套件') && !pc1.out.includes('## 紀錄') && !pc1.out.includes('內部推理機密') &&
  !pc1.out.includes('[證據 標準1]') && !DOIT_FILE_RE.test(pc1.out), pc1.out + pc1.err);

const pc2 = runLog(['--prompt', 'plan-critic', '--rereview', '驗收標準、實作步驟', '--stdout'], repo, 'P');
check('plan-critic 第二輪：含修改過的節提示且仍貼完整計畫',
  pc2.code === 0 && pc2.out.includes('這是第二輪，只看以下修改過的部分：驗收標準、實作步驟') && pc2.out.includes('## 計畫 v1'), pc2.out);

// 2. implementer（步驟 2、平行、重派試過的改法、修審查意見）
const im2 = runLog(['--prompt', 'implementer', '--step', '2', '--parallel', '2,3', '--tried', '改 src/api.js:10 → TypeError: x is undefined', '--stdout'], repo, 'P');
check('implementer 步驟 2：含步驟 2、只抽標準 2、含步驟 1 產出、含已定的決定、含平行步驟 3 檔案、含試過的改法',
  im2.code === 0 && im2.out.includes('## 這一步（步驟 2）') && im2.out.includes('API 回 200') && !im2.out.includes('formatAmount(1.235)') &&
  im2.out.includes('步驟 1：src/pay.js 匯出 formatAmount') && im2.out.includes('捨入方式採四捨五入') &&
  im2.out.includes('## 同批平行的步驟') && im2.out.includes('docs/api.md') && im2.out.includes('TypeError: x is undefined') &&
  !im2.out.includes('內部推理機密'), im2.out + im2.err);
check('implementer 步驟 2：含「## 做法」與做法原文，且在對應的驗收標準之前',
  im2.out.includes('## 做法\n新增 `src/pay.js` 與測試。') && im2.out.indexOf('## 做法') < im2.out.indexOf('## 對應的驗收標準'), im2.out);

const imFix = runLog(['--prompt', 'implementer', '--fix', '[reviewer] src/pay.js:5 漏判 NaN', '--files', 'src/pay.js,test/pay.test.js', '--verify', 'node test/pay.test.js', '--stdout'], repo, 'P');
check('implementer --fix：含修審查意見、全部步驟已完成與指定檔案／驗證',
  imFix.code === 0 && imFix.out.includes('## 這一步（修審查意見）') && imFix.out.includes('漏判 NaN') &&
  imFix.out.includes('全部步驟已完成') && imFix.out.includes('src/pay.js,test/pay.test.js'), imFix.out + imFix.err);
check('implementer --fix：含「## 做法」與做法原文', imFix.out.includes('## 做法\n新增 `src/pay.js` 與測試。'), imFix.out);
check('implementer 單一 --fix：意見原樣帶入，不加編號也不加「共 1 條」',
  imFix.out.includes('[reviewer] src/pay.js:5 漏判 NaN') && !imFix.out.includes('1. [reviewer]') && !imFix.out.includes('共 1 條'), imFix.out);

const imFix2 = runLog(['--prompt', 'implementer', '--fix', '意見甲', '--fix', '意見乙', '--stdout'], repo, 'P');
check('implementer 多個 --fix：全部保留，依序編號、每條一行',
  imFix2.code === 0 && imFix2.out.includes('共 2 條，全部都要修：\n1. 意見甲\n2. 意見乙'), imFix2.out + imFix2.err);
const fixTailMissing = runLog(['--prompt', 'implementer', '--fix', '甲', '--fix'], repo, 'P');
check('--fix 尾端缺值仍 exit 1 並報原錯誤', fixTailMissing.code === 1 && fixTailMissing.err.includes('--fix 需要意見原文'), fixTailMissing.err);
const fixEmpty = runLog(['--prompt', 'implementer', '--fix', ''], repo, 'P');
check('--fix 空字串仍 exit 1 並報原錯誤', fixEmpty.code === 1 && fixEmpty.err.includes('--fix 需要意見原文'), fixEmpty.err);

// 3. verifier 與 reviewer（首審：高風險自動加平行提示行；嚴格零洩漏）
const v1 = runLog(['--prompt', 'verifier', '--stdout'], repo, 'P');
check('verifier 首審：含驗收標準、基準檢查、已定的決定、暫存目錄，不含 ## 紀錄／證據／.doit 路徑',
  v1.code === 0 && v1.out.includes('## 驗收標準') && v1.out.includes('40 過 0 敗') && v1.out.includes('捨入方式採四捨五入') &&
  v1.out.includes('暫存目錄：') && !v1.out.includes('## 紀錄') && !v1.out.includes('[證據 標準1]') && !DOIT_FILE_RE.test(v1.out), v1.out + v1.err);

const rv1 = runLog(['--prompt', 'reviewer', '--stdout'], repo, 'P');
check('高風險 reviewer 首審：自動加與 verifier 平行提示行、含指定計畫節與慣例、不含 ## 紀錄與 .doit 路徑',
  rv1.code === 0 && rv1.out.includes('你與 verifier 平行，以讀 diff 為主，不跑整套測試或 build') &&
  rv1.out.includes('### 做法') && rv1.out.includes('### 範圍外') && !rv1.out.includes('### 測試策略') &&
  !rv1.out.includes('## 紀錄') && !rv1.out.includes('內部推理機密') && !DOIT_FILE_RE.test(rv1.out), rv1.out + rv1.err);

// 專案慣例是主流程整理的摘要，可能漏規則，所以三個角色都要看到以原文為準
const CONV_NOTE = '不一致時以專案 CLAUDE.md 原文為準';
for (const [name, r] of [['plan-critic', pc1], ['implementer', im2], ['reviewer', rv1]]) {
  check(`${name}：有填專案慣例時，摘要後面寫明以 CLAUDE.md 原文為準`,
    r.out.includes(CONV_NOTE) && r.out.indexOf('禁止使用第三方套件') < r.out.indexOf(CONV_NOTE), r.out);
}

// 中風險 reviewer 不含平行提示行
runLog(['--set', '等級=中'], repo, 'P');
const rvMed = runLog(['--prompt', 'reviewer', '--stdout'], repo, 'P');
const rvMedRe = runLog(['--prompt', 'reviewer', '--rereview', 'none', '--stdout'], repo, 'P');
for (const [name, r] of [['首審', rvMed], ['重審', rvMedRe]]) {
  check(`標準9：中風險 reviewer ${name}：含不跑整套測試或 build，不含高風險平行提示行`,
    r.code === 0 && r.out.includes('不跑整套測試或 build') && !r.out.includes('你與 verifier 平行'), r.out + r.err);
}
runLog(['--set', '等級=高'], repo, 'P');

// 4. 重審（帶快照＋未追蹤檔修改＋--out 寫檔）
fs.writeFileSync(path.join(repo, 'new-untracked.js'), 'v1\n');
runLog(['--snapshot', 'r1'], repo, 'P');
fs.writeFileSync(path.join(repo, 'new-untracked.js'), 'v2\n');
const vRe = runLog(['--prompt', 'verifier', '--rereview', 'r1', '--rerun', '標準 1', '--opinion', '[reviewer] src/pay.js:5 漏判 NaN', '--stdout'], repo, 'P');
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

// 6. 預設寫 .doit/prompts/ 檔、stdout 只印一行讀檔指示
console.log('\n[P2] --prompt 預設寫檔、--stdout、寫檔失敗退回、過期清理');
const promptsDir = path.join(repo, '.doit', 'prompts');
const READ_RE = /^先用 Read 讀 (.+?)：這是 log\.js 機械組裝的完整派工說明，照它做。這是 \.doit\/ 底下你唯一可以讀的檔；讀不到就回報受阻，不要讀 \.doit\/ 的其他檔案。\n$/;
const repoNorm = repo.replace(/\\/g, '/');
const rvDef = runLog(['--prompt', 'reviewer'], repo, 'P');
const rvStd = runLog(['--prompt', 'reviewer', '--stdout'], repo, 'P');
const mDef = READ_RE.exec(rvDef.out);
const defPath = mDef ? mDef[1] : '';
const defText = defPath && fs.existsSync(defPath) ? fs.readFileSync(defPath, 'utf8') : '';
check('標準1：預設 exit 0、stdout 只有一行讀檔指示，指向 <repo>/.doit/prompts/reviewer- 的絕對路徑',
  rvDef.code === 0 && !!mDef && defPath.startsWith(repoNorm + '/.doit/prompts/reviewer-') && path.isAbsolute(defPath) &&
  rvDef.out.split('\n').length === 2 && rvDef.err === '', rvDef.out + rvDef.err);
check('標準1：prompt 檔內容與 --stdout 輸出一字不差', defText.length > 100 && defText === rvStd.out, defText.slice(0, 200));
check('標準7：prompt 檔內容不含 ## 紀錄、錯誤內文與任務檔路徑',
  defText.includes('## 驗收標準') && !defText.includes('## 紀錄') && !defText.includes('內部推理機密') && !DOIT_FILE_RE.test(defText), defText.slice(0, 200));
check('檔名格式：reviewer-<毫秒時間戳>-<pid>-<流水號>.md', /\/reviewer-\d{13}-\d+-\d+\.md$/.test(defPath), defPath);

const imDef = runLog(['--prompt', 'implementer', '--step', '2'], repo, 'P');
const imPath = (READ_RE.exec(imDef.out) || [])[1] || '';
check('檔名格式：implementer --step 2 → implementer-step-2-…', /\/implementer-step-2-\d{13}-\d+-\d+\.md$/.test(imPath), imDef.out + imDef.err);
const fxDef = runLog(['--prompt', 'implementer', '--fix', '意見甲'], repo, 'P');
const fxPath = (READ_RE.exec(fxDef.out) || [])[1] || '';
check('檔名格式：implementer --fix → implementer-fix-…', /\/implementer-fix-\d{13}-\d+-\d+\.md$/.test(fxPath), fxDef.out + fxDef.err);
const pcDef = runLog(['--prompt', 'plan-critic'], repo, 'P');
const pcPath = (READ_RE.exec(pcDef.out) || [])[1] || '';
check('標準2：plan-critic 預設寫檔 → plan-critic-…', pcDef.code === 0 && /\/plan-critic-\d{13}-\d+-\d+\.md$/.test(pcPath) && fs.existsSync(pcPath), pcDef.out + pcDef.err);
const vDef = runLog(['--prompt', 'verifier'], repo, 'P');
const vPath = (READ_RE.exec(vDef.out) || [])[1] || '';
check('標準2：verifier 預設寫檔 → verifier-…', vDef.code === 0 && /\/verifier-\d{13}-\d+-\d+\.md$/.test(vPath) && fs.existsSync(vPath), vDef.out + vDef.err);
// 前面重審測試留下的未追蹤檔先清掉，才能斷言寫檔本身不弄髒工作目錄
fs.rmSync(path.join(repo, 'new-untracked.js'), { force: true });
const porcelain = git(['status', '--porcelain'], repo);
check('標準3：寫完 prompt 檔後 git status --porcelain 為空', porcelain.status === 0 && porcelain.stdout === '', porcelain.stdout + porcelain.stderr);
const rvDef2 = runLog(['--prompt', 'reviewer'], repo, 'P');
const defPath2 = (READ_RE.exec(rvDef2.out) || [])[1] || '';
check('連續兩次產生不同檔，前一個檔不被覆寫', defPath2 !== '' && defPath2 !== defPath && fs.readFileSync(defPath, 'utf8') === defText, defPath2);

// --stdout 不寫檔；--out 不變也不寫 .doit/prompts/
const countPrompts = () => fs.readdirSync(promptsDir).length;
const before = countPrompts();
runLog(['--prompt', 'verifier', '--stdout'], repo, 'P');
const outPath2 = path.join(os.tmpdir(), `doit-prompt-out2-${process.pid}.txt`);
const outRun = runLog(['--prompt', 'verifier', '--out', outPath2], repo, 'P');
check('--stdout 與 --out 都不在 .doit/prompts/ 產生檔；--out 照舊寫指定檔',
  countPrompts() === before && outRun.out.includes('已輸出 verifier prompt') && fs.existsSync(outPath2), `${before} → ${countPrompts()}`);
fs.rmSync(outPath2, { force: true });

// 過期清理：只刪符合角色格式且超過 7 天的檔
const day = 24 * 3600 * 1000;
const mk = (name, ageDays) => {
  const p = path.join(promptsDir, name);
  fs.writeFileSync(p, 'x');
  const t = new Date(Date.now() - ageDays * day);
  fs.utimesSync(p, t, t);
  return p;
};
const oldMatch = mk('implementer-step-1-1000000000000-1-1.md', 8);
const oldOther = mk('notes-old.md', 8);
const freshMatch = mk('verifier-1000000000000-1-1.md', 6);
runLog(['--prompt', 'reviewer'], repo, 'P');
check('過期清理：超過 7 天的角色 prompt 檔被刪', !fs.existsSync(oldMatch));
check('過期清理：不符合格式的舊檔、未滿 7 天的檔保留', fs.existsSync(oldOther) && fs.existsSync(freshMatch));

// 寫檔失敗：退回印完整內容、stderr 不輸出
fs.rmSync(promptsDir, { recursive: true, force: true });
fs.writeFileSync(promptsDir, '擋住目錄');
const rvFail = runLog(['--prompt', 'reviewer'], repo, 'P');
check('寫檔失敗：exit 0、stdout 是完整內容（與 --stdout 相同）、stderr 空',
  rvFail.code === 0 && rvFail.out === rvStd.out && rvFail.err === '', rvFail.out.slice(0, 200) + rvFail.err);
fs.rmSync(promptsDir, { force: true });

// --help
const help = runLog(['--help'], repo, 'P');
const helpPrompt = help.out.slice(help.out.indexOf('--prompt <role>'), help.out.indexOf('--help  '));
check('標準11：--help 的 --prompt 說明寫出預設寫 .doit/prompts/ 與 --stdout',
  helpPrompt.includes('.doit/prompts/') && helpPrompt.includes('--stdout'), helpPrompt);

fs.rmSync(repo, { recursive: true, force: true });

console.log('\n[P5] --prompt verifier／reviewer 成功時記派工行（標準 3）');
{
  const { treeId } = require('../tools/snapshot');
  const dRepo = mkRepo('doit-prompt-disp-');
  runLog(['--new', 'disp', '--set', '等級=高', '--set', '下一步=探索'], dRepo, 'P');
  const dText = () => fs.readFileSync(tfile('disp', dRepo), 'utf8');
  const dispLines = () => (dText().match(/^\[[^\]]+\] \[紀錄\] 派工 .*$/gm) || []).map((l) => l.replace(/^\[[^\]]+\] /, ''));
  const noPlanBefore = dText();
  const noPlan = runLog(['--prompt', 'reviewer'], dRepo, 'P');
  check('沒有計畫、產生失敗 → exit 1、任務檔不變', noPlan.code === 1 && dText() === noPlanBefore, noPlan.err);
  fs.appendFileSync(tfile('disp', dRepo), ['', '## 計畫 v1', '', '### 實作步驟', '| 步 | 做什麼 | 改哪些檔案 | 依賴 | 這一步的驗證 | 對應標準 |',
    '|---|---|---|---|---|---|', '| 1 | 做 | `a.js` | 無 | t | 1 |', ''].join('\n'));
  runLog(['--snapshot', 'r1'], dRepo, 'P');
  const oldTree = treeId(dRepo).slice(0, 12);
  for (const who of ['reviewer', 'verifier']) {
    const inRepo = path.join(dRepo, `${who}-prompt.md`);
    for (const extra of [[], ['--stdout'], ['--rereview', 'r1'], ['--out', inRepo]]) {
      const n = dispLines().length;
      const r = runLog(['--prompt', who, ...extra], dRepo, 'P');
      const now = treeId(dRepo).slice(0, 12);
      const got = dispLines();
      check(`--prompt ${[who, ...extra.slice(0, 1)].join(' ')}：多一行派工 ${who}，指紋等於當下工作樹`,
        r.code === 0 && got.length === n + 1 && got[n] === `[紀錄] 派工 ${who} @樹:${now}`, r.err + got.join('\n'));
    }
  }
  check('--out 到專案內檔案時指紋算進那個檔', !dispLines().at(-1).endsWith(oldTree), dispLines().join('\n'));
  const before = dText();
  const im = runLog(['--prompt', 'implementer', '--step', '1'], dRepo, 'P');
  const pc = runLog(['--prompt', 'plan-critic'], dRepo, 'P');
  check('implementer、plan-critic 不寫派工行，任務檔不變', im.code === 0 && pc.code === 0 && dText() === before, im.err + pc.err);
  const rvEmpty = runLog(['--prompt', 'reviewer', '--stdout'], dRepo, 'P');
  for (const [name, args] of [['plan-critic', []], ['implementer', ['--step', '1']]]) {
    const r = runLog(['--prompt', name, ...args, '--stdout'], dRepo, 'P');
    check(`${name}：沒填專案慣例時也寫明以 CLAUDE.md 原文為準`, r.out.includes('（無額外記錄') && r.out.includes(CONV_NOTE), r.out + r.err);
  }
  check('reviewer：沒填專案慣例時也寫明以 CLAUDE.md 原文為準', rvEmpty.out.includes('（無額外記錄') && rvEmpty.out.includes(CONV_NOTE), rvEmpty.out + rvEmpty.err);
  fs.rmSync(dRepo, { recursive: true, force: true });
}

console.log('\n[P3] 步驟表「對應標準」寫範圍時，implementer prompt 帶出範圍內每一條');
const rRepo = mkRepo('doit-prompt-range-');
runLog(['--new', 'range', '--set', '類型=fix', '--set', '下一步=探索'], rRepo, 'P');
fs.appendFileSync(tfile('range', rRepo), ['', '## 計畫 v1', '', '### 驗收標準', '| # | 標準 | 怎麼證明 | 對應需求 |', '|---|---|---|---|',
  '| 1 | 標準甲 | t | x |', '| 2 | 標準乙 | t | x |', '| 3 | 標準丙 | t | x |', '| 4 | 標準丁 | t | x |', '',
  '### 實作步驟', '| 步 | 做什麼 | 改哪些檔案 | 依賴 | 這一步的驗證 | 對應標準 |', '|---|---|---|---|---|---|',
  '| 1 | 做 | `a.js` | 無 | t | 1–3 |', '| 2 | 做 | `b.js` | 步驟 1 | t | 4 |', ''].join('\n'));
runLog(['--set', '計畫版本=1'], rRepo, 'P');
const rp = runLog(['--prompt', 'implementer', '--step', '1', '--stdout'], rRepo, 'P');
check('對應標準「1–3」帶出標準 1、2、3，不帶標準 4',
  rp.code === 0 && ['標準甲', '標準乙', '標準丙'].every((s) => rp.out.includes(s)) && !rp.out.includes('標準丁'), rp.out + rp.err);
fs.rmSync(rRepo, { recursive: true, force: true });

console.log('\n[P4] 合併進行中：reviewer／verifier 加 git diff AUTO_MERGE 與範圍核對說明（標準 11）');
const mRepo = mkRepo('doit-prompt-merge-');
runLog(['--new', 'mg', '--set', '類型=merge', '--set', '等級=中', '--set', '下一步=探索'], mRepo, 'P');
fs.appendFileSync(tfile('mg', mRepo), ['', '## 計畫 v1', '', '### 驗收標準', '| # | 標準 | 怎麼證明 | 對應需求 |', '|---|---|---|---|',
  '| 1 | 合併完成 | t | x |', '', '### 實作步驟', '| 步 | 做什麼 | 改哪些檔案 | 依賴 | 這一步的驗證 | 對應標準 |', '|---|---|---|---|---|---|',
  '| 1 | 解衝突 | `README.md` | 無 | t | 1 |', ''].join('\n'));
runLog(['--set', '計畫版本=1'], mRepo, 'P');
const mainBr = git(['branch', '--show-current'], mRepo).stdout.trim();
git(['switch', '-q', '-c', 'dev'], mRepo);
fs.writeFileSync(path.join(mRepo, 'README.md'), '# dev\n');
git(['commit', '-qam', 'dev'], mRepo);
git(['switch', '-q', mainBr], mRepo);
fs.writeFileSync(path.join(mRepo, 'README.md'), '# main\n');
git(['commit', '-qam', 'main'], mRepo);
const noMergeRv = runLog(['--prompt', 'reviewer', '--stdout'], mRepo, 'P');
const noMergeV = runLog(['--prompt', 'verifier', '--stdout'], mRepo, 'P');
check('沒有合併時 reviewer／verifier 不含合併段落與 AUTO_MERGE',
  noMergeRv.code === 0 && noMergeV.code === 0 && ![noMergeRv.out, noMergeV.out].some((t) => t.includes('AUTO_MERGE') || t.includes('## 合併進行中')),
  noMergeRv.out + noMergeV.out);
const mr = git(['merge', '--no-commit', '--no-ff', 'dev'], mRepo);
check('前置：造出衝突合併（MERGE_HEAD 存在）', git(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], mRepo).status === 0, mr.stdout + mr.stderr);
const mRepoNorm = mRepo.replace(/\\/g, '/');
for (const role of ['reviewer', 'verifier']) {
  const r = runLog(['--prompt', role, '--stdout'], mRepo, 'P');
  check(`合併進行中 ${role}：含 git diff AUTO_MERGE 與「範圍核對以此為準」`,
    r.code === 0 && r.out.includes('## 合併進行中') && r.out.includes(`git -C "${mRepoNorm}" diff AUTO_MERGE`) && r.out.includes('範圍核對以此為準') &&
    !r.out.includes('AUTO_MERGE 不存在'), r.out + r.err);
}
const autoMerge = path.join(mRepo, '.git', 'AUTO_MERGE');
check('前置：衝突合併有寫出 AUTO_MERGE', fs.existsSync(autoMerge), autoMerge);
fs.rmSync(autoMerge, { force: true });
for (const role of ['reviewer', 'verifier']) {
  const r = runLog(['--prompt', role, '--stdout'], mRepo, 'P');
  check(`刪掉 AUTO_MERGE 後 ${role}：改提示「AUTO_MERGE 不存在」與 git diff HEAD -- <檔>`,
    r.code === 0 && r.out.includes('AUTO_MERGE 不存在') && r.out.includes('git diff HEAD -- <檔>') && !r.out.includes('diff AUTO_MERGE'), r.out + r.err);
}
git(['merge', '--abort'], mRepo);
const afterRv = runLog(['--prompt', 'reviewer', '--stdout'], mRepo, 'P');
const afterV = runLog(['--prompt', 'verifier', '--stdout'], mRepo, 'P');
check('合併中止後 reviewer／verifier 輸出與合併前一字不差', afterRv.out === noMergeRv.out && afterV.out === noMergeV.out, afterRv.out);
fs.rmSync(mRepo, { recursive: true, force: true });
done();
