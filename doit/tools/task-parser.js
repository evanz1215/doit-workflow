'use strict';
// 解析任務檔章節、最新計畫 vN、實作步驟表、驗收標準表與紀錄行狀態。
// 供 snapshot.js、resume.js、prompt.js 共用，零外部依賴。

const { STAMP_RE, NO_REREVIEW_RE } = require('./gate.js');

function stripFrontmatter(text) {
  const lines = String(text || '').split(/\r?\n/);
  if (lines[0] !== '---') return lines;
  const end = lines.indexOf('---', 1);
  return end === -1 ? lines : lines.slice(end + 1);
}

function subKey(title) {
  return title.split(/[（(]/)[0].trim();
}

function parseSubsections(raw) {
  const sub = {};
  let curKey = '';
  let buf = [];
  const flush = () => {
    if (curKey) sub[curKey] = buf.join('\n').trim();
  };
  for (const line of String(raw || '').split(/\r?\n/)) {
    const m = line.match(/^###\s+(.+)$/);
    if (m) {
      flush();
      curKey = subKey(m[1]);
      buf = [];
    } else if (curKey) {
      buf.push(line);
    }
  }
  flush();
  return sub;
}

function parseSections(text) {
  const lines = stripFrontmatter(text);
  const sections = {};
  const plans = [];
  let curName = '';
  let buf = [];
  const flush = () => {
    if (!curName) return;
    const raw = buf.join('\n').trim();
    const pm = curName.match(/^計畫\s+v(\d+)$/i);
    if (pm) {
      plans.push({ version: Number(pm[1]), heading: curName, raw, sub: parseSubsections(raw) });
    } else {
      sections[curName] = raw;
    }
  };
  for (const line of lines) {
    const m = line.match(/^##\s+(.+)$/);
    if (m) {
      flush();
      curName = m[1].trim();
      buf = [];
    } else if (curName) {
      buf.push(line);
    }
  }
  flush();
  plans.sort((a, b) => a.version - b.version);
  // 新版沒寫的小節沿用前一版（「其餘同 v1」），門檻與派工才不會漏掉舊的驗收標準與步驟
  for (let i = 1; i < plans.length; i++) plans[i].sub = { ...plans[i - 1].sub, ...plans[i].sub };
  return { sections, plans, latestPlan: plans.length ? plans[plans.length - 1] : null };
}

function splitTableRow(line) {
  // markdown 儲存格裡的 \| 是內容不是分隔
  const trimmed = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  return trimmed.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

function parseFileList(cell) {
  return String(cell || '')
    .split(/[、,，]+/)
    .map((s) => s.replace(/`/g, '').replace(/[（(][^）)]*[）)]/g, '').trim().replace(/\\/g, '/'))
    .filter((s) => s && s !== '無' && s !== '-');
}

function parseStepsTable(plan) {
  if (!plan || !plan.sub || !plan.sub['實作步驟']) return null;
  const rows = plan.sub['實作步驟'].split(/\r?\n/).filter((l) => l.trim().startsWith('|'));
  if (rows.length < 3) return null;
  const header = splitTableRow(rows[0]);
  const col = (names) => header.findIndex((h) => names.some((n) => h.includes(n)));
  const iStep = col(['步']);
  const iWhat = col(['做什麼']);
  const iFiles = col(['改哪些檔案', '檔案']);
  const iDeps = col(['依賴']);
  const iVerify = col(['驗證']);
  const iCrit = col(['對應標準', '標準']);
  if (iStep === -1 || iFiles === -1) return null;

  const steps = [];
  for (const line of rows.slice(2)) {
    const cells = splitTableRow(line);
    const numMatch = (cells[iStep] || '').match(/\d+/);
    if (!numMatch) continue;
    const step = Number(numMatch[0]);
    const depRaw = iDeps >= 0 ? (cells[iDeps] || '') : '';
    const deps = /無|^-$/.test(depRaw) ? [] : [...depRaw.matchAll(/\d+/g)].map((m) => Number(m[0]));
    const critRaw = iCrit >= 0 ? (cells[iCrit] || '') : '';
    const criteriaNums = [...critRaw.matchAll(/(\d+)(?:\s*[-–—~～]\s*(\d+))?/g)].flatMap((m) => {
      const a = Number(m[1]);
      const b = Number(m[2]);
      // 寫反的範圍不猜意圖，照舊只取兩端
      return m[2] && b >= a ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : m[2] ? [a, b] : [a];
    });
    steps.push({
      step,
      what: iWhat >= 0 ? (cells[iWhat] || '') : '',
      files: parseFileList(cells[iFiles]),
      filesRaw: cells[iFiles] || '',
      deps,
      verify: iVerify >= 0 ? (cells[iVerify] || '') : '',
      criteriaRaw: critRaw,
      criteriaNums,
    });
  }
  return steps.length ? steps : null;
}

function extractCriteriaTable(plan, nums) {
  if (!plan || !plan.sub || !plan.sub['驗收標準']) return '';
  const raw = plan.sub['驗收標準'];
  if (!nums || !nums.length) return raw;
  const want = new Set(nums);
  const rows = raw.split(/\r?\n/).filter((l) => l.trim().startsWith('|'));
  if (rows.length < 3) return raw;
  const matched = rows.slice(2).filter((line) => {
    const first = splitTableRow(line)[0] || '';
    const m = first.match(/\d+/);
    return m && want.has(Number(m[0]));
  });
  return matched.length ? [rows[0], rows[1], ...matched].join('\n') : raw;
}

// 驗收標準表每列第一欄的第一段數字（**2**、3.、3)、#4 都算）；表不存在或沒有資料列時回空陣列
function criteriaNums(plan) {
  if (!plan || !plan.sub || !plan.sub['驗收標準']) return [];
  const rows = plan.sub['驗收標準'].split(/\r?\n/).filter((l) => l.trim().startsWith('|'));
  const nums = rows.slice(2).map((l) => (splitTableRow(l)[0] || '').match(/\d+/)).filter(Boolean).map((m) => Number(m[0]));
  return [...new Set(nums)];
}

// 驗收標準表「怎麼證明」欄含「需使用者手動確認」的編號（使用者批准計畫時已看過）；沒有該欄回空陣列
function manualCriteria(plan) {
  if (!plan || !plan.sub || !plan.sub['驗收標準']) return [];
  const rows = plan.sub['驗收標準'].split(/\r?\n/).filter((l) => l.trim().startsWith('|'));
  if (rows.length < 3) return [];
  const iProof = splitTableRow(rows[0]).findIndex((h) => h.includes('怎麼證明'));
  if (iProof === -1) return [];
  const nums = rows.slice(2).map(splitTableRow).filter((c) => (c[iProof] || '').includes('需使用者手動確認'))
    .map((c) => (c[0] || '').match(/\d+/)).filter(Boolean).map((m) => Number(m[0]));
  return [...new Set(nums)];
}

function parseLogEntries(recordText) {
  const entries = [];
  for (const l of String(recordText || '').split(/\r?\n/)) {
    const m = l.match(STAMP_RE);
    if (m) entries.push({ time: `${m[1]} ${m[2]}${m[3] || ''}`, text: m[4] });
  }

  const completedSteps = new Set();
  const completedSummaries = [];
  const decisions = [];
  const snapshots = [];

  entries.forEach((e, idx) => {
    const st = e.text.match(/^\[完成\] 步驟 (\d+)[：:\s]*(.*)$/);
    if (st) {
      const step = Number(st[1]);
      completedSteps.add(step);
      completedSummaries.push({ step, text: st[2].trim() || e.text });
    }
    const dec = e.text.match(/^\[紀錄\] 已定的決定[：:]\s*(.+)$/);
    if (dec) decisions.push(dec[1].trim());
    // 新格式：[紀錄] 修正前快照 <label>（<sha>）：<note>；相容舊格式：[紀錄] 修正前快照 <sha>：<note>
    const snNew = e.text.match(/^\[紀錄\] 修正前快照 ([a-zA-Z0-9_-]+)（([0-9a-f]+)）[：:]\s*(.*)$/);
    const snOld = !snNew && e.text.match(/^\[紀錄\] 修正前快照 ([0-9a-f]{7,40})[：:]\s*(.*)$/);
    if (snNew) snapshots.push({ label: snNew[1], sha: snNew[2], note: snNew[3].trim(), idx });
    else if (snOld) snapshots.push({ label: snOld[1], sha: snOld[1], note: snOld[2].trim(), idx });
  });

  const reviews = {};
  for (const who of ['plan-critic', 'verifier', 'reviewer']) {
    const concRe = new RegExp(`^\\[審查 ${who} @[^\\]]+\\].*?結論：(.*)$`);
    let lastIdx = -1, verdict = '', rounds = 0;
    entries.forEach((e, idx) => {
      const m = e.text.match(concRe);
      if (m) {
        lastIdx = idx;
        verdict = m[1].trimStart().split(/[\s（）()，,。.]/)[0];
        rounds++;
      }
    });
    const pendingOpinions = [];
    const fixes = { blocker: 0, major: 0 };
    let reReviewDeclared = false;
    let noReReview = false;
    if (lastIdx !== -1) {
      const opRe = new RegExp(`^\\[審查 ${who}\\] \\[(blocker|major)\\] (.*)$`);
      const fixRe = new RegExp(`^\\[紀錄\\] 已修正 ${who} (blocker|major)：`);
      for (const e of entries.slice(lastIdx + 1)) {
        const rr = e.text.match(/^\[紀錄\] 重審：(.+)$/);
        if (rr) {
          const targets = rr[1].split(/[、,，\s]+/).map((s) => s.trim()).filter(Boolean);
          if (targets.includes(who)) reReviewDeclared = true;
          continue;
        }
        if (NO_REREVIEW_RE.test(e.text)) { noReReview = true; continue; }
        const f = e.text.match(fixRe);
        if (f) { fixes[f[1]]++; continue; }
        const m = e.text.match(opRe);
        if (!m) continue;
        const [, level, text] = m;
        const rej = text.indexOf('→ 不採納');
        const reason = rej === -1 ? null : text.slice(rej + 5).match(/^[：:](.*)$/);
        if (rej !== -1 && level === 'blocker') pendingOpinions.push({ level, text });
        else if (text.includes('→ 已修正')) continue;
        else if (reason && reason[1].trim()) continue;
        else pendingOpinions.push({ level, text });
      }
    }
    reviews[who] = { lastIdx, verdict, rounds, pendingOpinions, fixes, reReviewDeclared, noReReview };
  }

  return { entries, completedSteps, completedSummaries, decisions, snapshots, reviews };
}

module.exports = {
  stripFrontmatter,
  parseSections,
  parseSubsections,
  parseStepsTable,
  extractCriteriaTable,
  criteriaNums,
  manualCriteria,
  parseLogEntries,
};
