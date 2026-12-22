'use strict';
// Subagent Prompt 機械組裝器（log.js --prompt <role>）：
// 從任務檔只抽取該角色允許看到的章節，結構性保證審查者看不到 ## 紀錄、任務檔路徑與實作者推理。

const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const lib = require('../hooks/lib.js');
const { parseSections, parseStepsTable, extractCriteriaTable, parseLogEntries } = require('./task-parser.js');
const snapshot = require('./snapshot.js');

const ROLES = ['plan-critic', 'implementer', 'verifier', 'reviewer'];

function clean(s, fallback = '無') {
  const t = String(s || '').trim();
  return t || fallback;
}

// 審查者不應看到指向 .doit/tasks 或 .doit/plans 的來源路徑
function sanitizeForReview(text) {
  return String(text || '')
    .split(/\r?\n/)
    .filter((l) => !/^\s*來源[：:].*\.doit[\\/]+(tasks|plans)/i.test(l))
    .join('\n')
    .trim();
}

function formatDecisions(log) {
  if (!log.decisions.length) return '無';
  return log.decisions.map((d) => `- ${d}`).join('\n');
}

function formatConventions(sections) {
  // 這一節是主流程整理的摘要，可能漏規則
  return `${clean(sections['專案慣例'], '（無額外記錄；請見專案 CLAUDE.md／README.md）')}\n\n（這一節是摘要，不一致時以專案 CLAUDE.md 原文為準）`;
}

function resolveReReviewDiff(root, task, snapLabel) {
  const taskDir = lib.normalize(root);
  const startSha = task.fields['起始SHA'] || 'HEAD';
  try {
    const d = snapshot.diffSince(root, task, snapLabel);
    const untrackedLines = d.untrackedChanged.length
      ? d.untrackedDiffs.map((u) => (u.cmd ? `- ${u.file}（修改既有未追蹤檔，可用：${u.cmd}）` : `- ${u.file}（新增未追蹤檔，請整份讀過）`)).join('\n')
      : '無';
    return {
      diffCmd: d.diffCmd,
      lostNote: d.gitRefValid ? '' : '（快照遺失，這是全量 diff）',
      untrackedBlock: untrackedLines,
    };
  } catch {
    return {
      diffCmd: `git -C "${taskDir}" diff ${startSha}`,
      lostNote: '（快照遺失，這是全量 diff）',
      untrackedBlock: '無（快照遺失，請另跑 git status --porcelain --untracked-files=all 檢查 ?? 檔案）',
    };
  }
}

// 合併進行中，起始 SHA 起的 diff 會混入對方分支的全部變更，範圍核對要改看合併後才動的部分
function mergeBlock(root) {
  const taskDir = lib.normalize(root);
  const has = (ref) => spawnSync('git', ['rev-parse', '-q', '--verify', ref], { cwd: root, encoding: 'utf8' }).status === 0;
  if (!has('MERGE_HEAD')) return [];
  return [
    '',
    '## 合併進行中',
    '工作目錄有進行中的合併（MERGE_HEAD 存在），上面的 diff 含對方分支帶進來的全部變更。',
    has('AUTO_MERGE')
      ? `請自行執行：git -C "${taskDir}" diff AUTO_MERGE  （git 自動合併結果 → 目前工作目錄，只含解衝突與合併後的修改）\n範圍核對以此為準：計畫外檔案只看這份 diff，對方分支帶進來的檔不算範圍外。`
      : 'AUTO_MERGE 不存在，改看衝突檔的 `git diff HEAD -- <檔>`；範圍核對以這些衝突檔的 diff 為準，對方分支帶進來的檔不算範圍外。',
  ];
}

function buildPlanCritic(root, task, parsed, opts) {
  if (!parsed.latestPlan) throw new Error('任務檔尚無「## 計畫 vN」章節，無法產生 plan-critic prompt');
  const taskDir = lib.normalize(root);
  const req = clean(sanitizeForReview(parsed.sections['需求原文']), '（未填）');
  const lines = [
    `專案路徑：${taskDir}`,
    `base：${task.fields['base'] || '（未填）'}　起始 SHA：${task.fields['起始SHA'] || '（未填）'}`,
    `等級：${task.fields['等級'] || '高'}　命中條件：${task.fields['命中條件'] || '無'}`,
    '',
    '## 需求原文',
    req,
    '',
    `## ${parsed.latestPlan.heading}`,
    parsed.latestPlan.raw,
    '',
    '## 影響範圍',
    clean(parsed.sections['影響範圍'], '（未填）'),
    '',
    '## 專案慣例',
    formatConventions(parsed.sections),
  ];
  if (opts.rereview) {
    lines.push('', `這是第二輪，只看以下修改過的部分：${opts.rereview}`);
  }
  lines.push('', '請以繁體中文回覆，依你的輸出格式給結論與逐條意見。');
  return lines.join('\n') + '\n';
}

function buildImplementer(root, task, parsed, log, opts) {
  if (!parsed.latestPlan) throw new Error('任務檔尚無「## 計畫 vN」章節，無法產生 implementer prompt');
  const taskDir = lib.normalize(root);
  const plan = parsed.latestPlan;
  const steps = parseStepsTable(plan) || [];

  const isFix = !!opts.fix;
  if (!isFix && !opts.step) throw new Error('--prompt implementer 需要指定 --step <編號> 或 --fix "<意見原文>"');

  const lines = [
    `專案路徑：${taskDir}`,
    `分支：${task.fields['分支'] || '（未填）'}`,
    '',
  ];

  let criteriaBlock = '';
  let prevBlock = '無';

  if (isFix) {
    lines.push(
      '## 這一步（修審查意見）',
      `做什麼：修掉下面這條審查意見：\n${opts.fix}`,
      `改哪些檔案：${clean(opts.files, '意見指到的檔案與對應測試檔（須在計畫實作步驟表內）')}`,
      `這一步的驗證：${clean(opts.verify, '意見的重現指令不再出錯，加上所屬步驟原本的驗證指令')}`,
    );
    criteriaBlock = clean(plan.sub['驗收標準']);
    const doneLines = log.completedSummaries.map((s) => `- 步驟 ${s.step}：${s.text}`);
    prevBlock = ['全部步驟已完成', ...doneLines].join('\n');
  } else {
    const stepNum = Number(opts.step);
    const stepObj = steps.find((s) => s.step === stepNum);
    if (!stepObj) throw new Error(`計畫「實作步驟」表裡找不到步驟 ${stepNum}`);
    lines.push(
      `## 這一步（步驟 ${stepObj.step}）`,
      `做什麼：${stepObj.what}`,
      `改哪些檔案：${stepObj.filesRaw}`,
      `這一步的驗證：${stepObj.verify}`,
    );
    criteriaBlock = clean(extractCriteriaTable(plan, stepObj.criteriaNums));
    const parallelNums = new Set((opts.parallel || []).map(Number).filter(Boolean));
    const prev = log.completedSummaries.filter((s) => s.step < stepNum && !parallelNums.has(s.step));
    if (prev.length) prevBlock = prev.map((s) => `- 步驟 ${s.step}：${s.text}`).join('\n');

    if (parallelNums.size) {
      const peers = steps.filter((s) => parallelNums.has(s.step) && s.step !== stepNum);
      if (peers.length) {
        lines.push(
          '',
          '## 同批平行的步驟',
          '以下步驟正與你同時進行，這些檔案會同時被別人修改，不要讀它們當依據、不要碰：',
          ...peers.map((p) => `- 步驟 ${p.step}：${p.filesRaw}`),
        );
      }
    }
  }

  lines.push(
    '',
    // 規則只寫在做法裡時，實作者看不到就會照字面只滿足驗收標準
    '## 做法',
    clean(plan.sub['做法']),
    '',
    '## 對應的驗收標準',
    criteriaBlock,
    '',
    '## 相關假設',
    clean(plan.sub['假設']),
    '',
    '## 已定的決定',
    formatDecisions(log),
    '',
    '## 前面步驟的產出',
    prevBlock,
    '',
    '## 範圍外',
    clean(plan.sub['範圍外']),
    '',
    '## 專案慣例',
    formatConventions(parsed.sections),
  );

  if (opts.tried && opts.tried.length) {
    lines.push(
      '',
      '## 上一次的結果',
      '工作目錄保留了上次的修改。以下是前面派工試過但失敗的改法與失敗關鍵行（請換一個改法，不要重複；想不到別的改法就回報受阻）：',
      ...opts.tried.map((t, i) => `${i + 1}. ${t}`),
    );
  }

  lines.push('', '請以繁體中文回覆，依你的輸出格式回報。');
  return lines.join('\n') + '\n';
}

function buildVerifier(root, task, parsed, log, opts) {
  if (!parsed.latestPlan) throw new Error('任務檔尚無「## 計畫 vN」章節，無法產生 verifier prompt');
  const taskDir = lib.normalize(root);
  const startSha = task.fields['起始SHA'] || 'HEAD';
  const plan = parsed.latestPlan;
  const tmpDir = lib.normalize(path.join(os.tmpdir(), `doit-verify-${path.basename(task.name, '.md')}`));

  const lines = [
    `專案路徑：${taskDir}`,
    `分支：${task.fields['分支'] || '（未填）'}　起始 SHA：${startSha}`,
    `暫存目錄：${tmpDir}（放你的暫時測試腳本，不要寫進專案）`,
    '',
    '## 需求原文',
    clean(sanitizeForReview(parsed.sections['需求原文']), '（未填）'),
    '',
    '## 假設',
    clean(plan.sub['假設']),
    '',
    '## 已定的決定',
    formatDecisions(log),
    '',
    '## 驗收標準',
    clean(plan.sub['驗收標準'], '（未填）'),
    '',
    '## 基準檢查',
    clean(parsed.sections['基準檢查'], '（無基準）'),
    '',
  ];

  if (opts.rereview) {
    const rd = resolveReReviewDiff(root, task, opts.rereview);
    const round = (log.reviews.verifier.rounds || 1) + 1;
    lines.push(
      '## 變更（重審 verifier）',
      `這是第 ${round} 輪重審。`,
      `只看這次修正：${rd.diffCmd}${rd.lostNote}  （含工作目錄未 commit 的變更）`,
      `只重跑：${clean(opts.rerun, '受影響步驟對應的驗收標準與意見重現輸入')}`,
      '',
      '### 上一輪要修的意見',
      opts.opinions && opts.opinions.length ? opts.opinions.map((o) => `- ${o}`).join('\n') : '（見重審項目）',
      '',
      '### 這次修正動到的未追蹤檔',
      rd.untrackedBlock,
    );
  } else {
    lines.push(
      '## 變更',
      `請自行執行：git -C "${taskDir}" diff ${startSha}  （含工作目錄未 commit 的變更）`,
      `請自行執行：git -C "${taskDir}" status --porcelain --untracked-files=all`,
      '`git diff` 不會列出還沒被 git 追蹤的新檔；`??` 開頭的檔案要整份讀過，當成新增內容驗證。',
    );
  }

  lines.push(...mergeBlock(root));
  lines.push('', '請以繁體中文回覆，依你的輸出格式逐條實跑並給結論。');
  return lines.join('\n') + '\n';
}

function buildReviewer(root, task, parsed, log, opts) {
  if (!parsed.latestPlan) throw new Error('任務檔尚無「## 計畫 vN」章節，無法產生 reviewer prompt');
  const taskDir = lib.normalize(root);
  const startSha = task.fields['起始SHA'] || 'HEAD';
  const tier = task.fields['等級'] || '中';
  const plan = parsed.latestPlan;

  const planParts = [];
  for (const key of ['做法', '假設', '驗收標準', '實作步驟', '範圍外']) {
    if (plan.sub[key]) planParts.push(`### ${key}\n${plan.sub[key]}`);
  }

  const lines = [
    `專案路徑：${taskDir}`,
    `起始 SHA：${startSha}`,
    `分支：${task.fields['分支'] || '（未填）'}`,
  ];
  if (tier === '高') {
    lines.push('（高風險：verifier 同時在專案目錄實跑；你與 verifier 平行，以讀 diff 為主，不跑整套測試或 build）');
  } else if (tier === '中') {
    lines.push('（中風險：整套驗證由主流程跑；你以讀 diff 為主，不跑整套測試或 build）');
  }
  lines.push(
    '',
    '## 需求原文',
    clean(sanitizeForReview(parsed.sections['需求原文']), '（未填）'),
    '',
    `## ${plan.heading}`,
    planParts.join('\n\n') || plan.raw,
    '',
    '## 已定的決定',
    formatDecisions(log),
    '',
  );

  if (opts.rereview) {
    const rd = resolveReReviewDiff(root, task, opts.rereview);
    const round = (log.reviews.reviewer.rounds || 1) + 1;
    lines.push(
      '## 重審',
      `這是第 ${round} 輪重審。`,
      '',
      '### 上一輪要修的意見',
      opts.opinions && opts.opinions.length ? opts.opinions.map((o) => `- ${o}`).join('\n') : '（見重審項目）',
      '',
      '### 變更',
      `只看這次修正：${rd.diffCmd}${rd.lostNote}  （含工作目錄未 commit 的變更）`,
      '',
      '### 這次修正動到的未追蹤檔',
      rd.untrackedBlock,
    );
  } else {
    lines.push(
      '## 變更',
      `請自行執行：git -C "${taskDir}" diff ${startSha}  （含工作目錄未 commit 的變更）`,
      `請自行執行：git -C "${taskDir}" status --porcelain --untracked-files=all`,
      '`git diff` 不會列出還沒被 git 追蹤的新檔；`??` 開頭的檔案要整份讀過，當成新增內容審。',
    );
  }

  lines.push(...mergeBlock(root));
  lines.push(
    '',
    '## 專案慣例',
    formatConventions(parsed.sections),
    '',
    '請以繁體中文回覆，依你的輸出格式給結論與逐條意見。',
  );
  return lines.join('\n') + '\n';
}

function buildPrompt(root, task, opts) {
  if (!ROLES.includes(opts.role)) throw new Error(`不認識的角色「${opts.role}」（可用：${ROLES.join('、')}）`);
  const parsed = parseSections(task.text);
  const log = parseLogEntries(parsed.sections['紀錄'] || '');
  if (opts.role === 'plan-critic') return buildPlanCritic(root, task, parsed, opts);
  if (opts.role === 'implementer') return buildImplementer(root, task, parsed, log, opts);
  if (opts.role === 'verifier') return buildVerifier(root, task, parsed, log, opts);
  return buildReviewer(root, task, parsed, log, opts);
}

module.exports = { ROLES, buildPrompt };
