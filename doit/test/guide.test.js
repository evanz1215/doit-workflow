#!/usr/bin/env node
'use strict';
// log.js --guide：條件標記語法驗證、依設定與等級裁剪分支、狀態轉換自動導航與低風險總載入體積驗證。

const fs = require('fs');
const path = require('path');
const { PLUGIN, STATE, check, done, runLog, mkRepo } = require('./helpers');
const guide = require(path.join(PLUGIN, 'tools', 'guide.js'));

console.log('\n[G1] 所有 references/*.md 的 <!-- when --> 條件標記合法性');
const refsDir = path.join(PLUGIN, 'skills', 'go', 'references');
for (const f of fs.readdirSync(refsDir).filter((x) => x.endsWith('.md')).sort()) {
  const errs = guide.validateWhenTags(fs.readFileSync(path.join(refsDir, f), 'utf8'));
  check(`references/${f} 的 <!-- when --> 標記合法、成對且無巢狀`, errs.length === 0, errs.join('；'));
}
check('validateWhenTags 抓得出巢狀、未關閉與不合法鍵值（含已移除的 worktree）',
  guide.validateWhenTags('<!-- when: commit=on -->\n<!-- when: pr=on -->\n<!-- /when -->\n<!-- /when -->').length > 0 &&
  guide.validateWhenTags('<!-- when: worktree=on -->\nx\n<!-- /when -->').length > 0 &&
  guide.validateWhenTags('<!-- when: commit=on -->\nx').length > 0);

console.log('\n[G2] --guide 條件裁剪（低風險 commit=on vs 高風險 commit=off + pr=off）');
const repo = mkRepo('doit-guide-');
const listOut = runLog(['--guide'], repo, 'G');
check('--guide 不給名稱列出可用階段指引', listOut.code === 0 && listOut.out.includes('preflight') && listOut.out.includes('delivery'), listOut.out);
check('--guide 不存在的階段被拒', runLog(['--guide', 'nope'], repo, 'G').code === 1);
check('--guide 列表含 merge', /可用階段指引：[^\n]*merge/.test(listOut.out), listOut.out);
const mergeGuide = runLog(['--guide', 'merge'], repo, 'G');
check('--guide merge 印出 merging.md 全文', mergeGuide.code === 0 && mergeGuide.out === fs.readFileSync(path.join(refsDir, 'merging.md'), 'utf8'), mergeGuide.out + mergeGuide.err);
const helpOut = runLog(['--help'], repo).out;
check('log.js help 的 --guide 說明與類型列舉都含 merge',
  /--guide \[階段\][^\n]*\|retro\|merge）/.test(helpOut) && /^\s*類型\s+feat \| fix \| refactor \| test \| perf \| docs \| chore \| merge\s*$/m.test(helpOut), helpOut);
check('plan-format.md 的類型列舉含 merge',
  fs.readFileSync(path.join(refsDir, 'plan-format.md'), 'utf8').includes('類型: feat | fix | refactor | test | perf | docs | chore | merge'));

// 情境 1：commit=on、pr=off、低風險
runLog(['--config', 'commit=on', 'pr=off', 'implementer=medium'], repo);
runLog(['--new', 'low-task', '--set', '等級=低', '--set', '下一步=探索'], repo, 'G');

const preLow = runLog(['--guide', 'preflight'], repo, 'G');
check('preflight 含工作目錄乾淨與基準檢查', preLow.code === 0 && preLow.out.includes('工作目錄乾淨') && preLow.out.includes('基準產物'), preLow.out);

const implLow = runLog(['--guide', 'implement'], repo, 'G');
check('低風險 implement 只給主 context 四拍，不含派 implementer、平行派工與審查修正',
  implLow.code === 0 && implLow.out.includes('主 context 自己做四拍') && !implLow.out.includes('## 平行派工') && !implLow.out.includes('## 審查後的修正'), implLow.out);

const delOn = runLog(['--guide', 'delivery'], repo, 'G');
check('commit=on + pr=off 的 delivery 不含 commit=off 與 gh pr create',
  delOn.code === 0 && delOn.out.includes('交付 commit 失敗') && !delOn.out.includes('不做任何 commit') && !delOn.out.includes('gh pr create'), delOn.out);

const planGuide = runLog(['--guide', 'plan'], repo, 'G');
check('--guide plan 合併輸出 tiering、plan-format 與階段 4 批准規則（改選另一個選擇、附帶補充）',
  planGuide.code === 0 && planGuide.out.includes('# 風險分級') && planGuide.out.includes('# 任務檔與計畫格式') &&
  planGuide.out.includes('# 批准規則') && planGuide.out.includes('另一個選擇') && planGuide.out.includes('附帶補充'), planGuide.out);

// 驗證低風險實際載入總量（SKILL.md + preflight + reporting + implement + delivery）≤ 20.0 KB（0.2.36 補回主 context 偏離處理與「待使用者」回復規則後放寬 0.5 KB）
const skillBytes = fs.statSync(path.join(PLUGIN, 'skills', 'go', 'SKILL.md')).size;
const repOut = runLog(['--guide', 'reporting'], repo, 'G');
const lowTotal = skillBytes + Buffer.byteLength(preLow.out) + Buffer.byteLength(repOut.out) + Buffer.byteLength(implLow.out) + Buffer.byteLength(delOn.out);
check(`低風險實際載入總量 ≤ 20.0 KB（目前 ${(lowTotal / 1024).toFixed(1)} KB）`, lowTotal <= 20 * 1024, `${lowTotal}`);

const toRevLow = runLog(['--set', '狀態=待審查', '--set', '下一步=檢查門檻'], repo, 'G');
check('低風險改待審查：自動輸出跳過審查改讀 --guide delivery 的指引',
  toRevLow.code === 0 && toRevLow.out.includes('低風險跳過審查') && toRevLow.out.includes('--guide delivery'), toRevLow.out);
runLog(['--close', '中止'], repo, 'G');

// 情境 2：commit=off、pr=off、高風險
runLog(['--config', 'commit=off', 'pr=off', 'implementer=medium'], repo);
runLog(['--new', 'high-task', '--set', '等級=高', '--set', '下一步=探索'], repo, 'G');

const revHigh = runLog(['--guide', 'review'], repo, 'G');
check('高風險 review 含 plan-critic 與平行 verifier＋reviewer，不含中風險單獨段',
  revHigh.code === 0 && revHigh.out.includes('plan-critic') && revHigh.out.includes('高風險') && !revHigh.out.includes('- **中風險**：'), revHigh.out);

check('高風險 review 不含中風險例外與最後驗證失敗的處理，仍有等待規則',
  !revHigh.out.includes('最後驗證失敗') && !revHigh.out.includes('中風險例外') && revHigh.out.includes('**等待規則**'), revHigh.out);

const delHighOff = runLog(['--guide', 'delivery'], repo, 'G');
check('commit=off 的 delivery 不含交付 commit 失敗',
  delHighOff.code === 0 && delHighOff.out.includes('不做任何 commit') && !delHighOff.out.includes('交付 commit 失敗'), delHighOff.out);

const toApprHigh = runLog(['--set', '狀態=已批准', '--set', '下一步=步驟 1'], repo, 'G');
check('高風險改已批准：自動輸出 --guide implement 指引',
  toApprHigh.code === 0 && toApprHigh.out.includes('--guide implement'), toApprHigh.out);
const toRevHigh = runLog(['--set', '狀態=待審查', '--set', '下一步=等審查'], repo, 'G');
check('高風險改待審查：自動輸出 --guide review 指引',
  toRevHigh.code === 0 && toRevHigh.out.includes('--guide review'), toRevHigh.out);
runLog(['--close', '中止'], repo, 'G');

// 情境 3：implementer=high + 中風險（use_implementer=off 但仍需審查修正指引）
runLog(['--config', 'implementer=high'], repo);
runLog(['--new', 'med-task', '--set', '等級=中', '--set', '下一步=探索'], repo, 'G');
const implMedHigh = runLog(['--guide', 'implement'], repo, 'G');
check('implementer=high 的中風險仍保留「審查後的修正」且切換為主 context 直接修正',
  implMedHigh.code === 0 &&
  implMedHigh.out.includes('主 context 自己做四拍') &&
  implMedHigh.out.includes('## 審查後的修正') &&
  implMedHigh.out.includes('主 context 直接修正') &&
  !implMedHigh.out.includes('合併去重派工'), implMedHigh.out);

const revMed = runLog(['--guide', 'review'], repo, 'G');
check('中風險 review 含等待例外與最後驗證失敗的處理（不改檔、記紀錄、[主流程] 意見、重新派工）',
  revMed.code === 0 && ['中風險例外：', '**最後驗證失敗**：不改檔', '`[紀錄] 最後驗證失敗：標準 N <關鍵行>`', '--opinion "[主流程] <失敗內容>"', '**reviewer 受阻或通知沒來**']
    .every((s) => revMed.out.includes(s)) && !revMed.out.includes('- **高風險**：'), revMed.out);

fs.rmSync(repo, { recursive: true, force: true });
done();
