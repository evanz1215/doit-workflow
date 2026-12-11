'use strict';
// 條件式階段指引（log.js --guide <階段>）與狀態轉換自動導航。
// 支援在 references/*.md 使用 <!-- when: key=v1,v2 key2=v3 --> ... <!-- /when --> 標記，
// 依目前設定與任務等級裁剪掉不適用的分支，減少 LLM context 雜訊。

const fs = require('fs');
const path = require('path');
const lib = require('../hooks/lib.js');

const ALLOWED_COND = {
  commit: ['on', 'off'],
  pr: ['on', 'off'],
  tier: ['low', 'medium', 'high'],
  use_implementer: ['on', 'off'],
};

const TIER_MAP = { '低': 'low', '中': 'medium', '高': 'high' };

// 每個 guide 名稱對應要組合的 references 檔案（按順序串接）
const GUIDE_MAP = {
  preflight: ['preflight'],
  plan: ['tiering', 'plan-format', 'approval'],
  implement: ['implement'],
  review: ['review'],
  delivery: ['delivery'],
  reporting: ['reporting'],
  'ui-verify': ['ui-verify'],
  retro: ['retro'],
  // 參考檔不叫 merge.md：--ref merge 要留給 skills/merge/SKILL.md
  merge: ['merging'],
};

function buildContext(root, task, config) {
  const hasTask = task && !lib.isClosed(task);
  const tier = hasTask ? (TIER_MAP[task.fields['等級']] || 'medium') : null; // 無任務時 tier 不過濾
  const useImpl = tier === null
    ? null
    : (tier === 'high' || (tier === 'medium' && config.implementer === 'medium')) ? 'on' : 'off';
  return {
    commit: config.commit || 'on',
    pr: config.pr || 'off',
    tier,
    use_implementer: useImpl,
  };
}

function evalCond(expr, ctx) {
  const tokens = String(expr || '').trim().split(/\s+/).filter(Boolean);
  for (const tok of tokens) {
    const m = tok.match(/^(\w+)=([\w,]+)$/);
    if (!m) return true; // 保守：看不懂的條件不濾掉
    const [, key, valsRaw] = m;
    if (!Object.hasOwn(ALLOWED_COND, key)) return true;
    const actual = ctx[key];
    if (actual === null || actual === undefined) continue; // 尚未定級時不濾掉
    const want = valsRaw.split(',');
    if (!want.includes(actual)) return false;
  }
  return true;
}

function validateWhenTags(text) {
  const errors = [];
  const lines = String(text || '').split(/\r?\n/);
  let depth = 0;
  lines.forEach((line, idx) => {
    const open = line.match(/^\s*<!--\s*when:\s*(.+?)\s*-->\s*$/);
    const close = line.match(/^\s*<!--\s*\/when\s*-->\s*$/);
    if (open) {
      if (depth > 0) errors.push(`第 ${idx + 1} 行：不允許巢狀 <!-- when -->`);
      depth++;
      for (const tok of open[1].trim().split(/\s+/).filter(Boolean)) {
        const m = tok.match(/^(\w+)=([\w,]+)$/);
        if (!m || !Object.hasOwn(ALLOWED_COND, m[1])) {
          errors.push(`第 ${idx + 1} 行：不合法的條件鍵「${tok}」`);
          continue;
        }
        for (const v of m[2].split(',')) {
          if (!ALLOWED_COND[m[1]].includes(v)) errors.push(`第 ${idx + 1} 行：條件 ${m[1]} 不接受值「${v}」`);
        }
      }
    } else if (close) {
      if (depth === 0) errors.push(`第 ${idx + 1} 行：多餘的 <!-- /when -->`);
      else depth--;
    }
  });
  if (depth > 0) errors.push('檔案結尾有未關閉的 <!-- when -->');
  return errors;
}

function filterByContext(text, ctx) {
  const lines = String(text || '').split(/\r?\n/);
  const out = [];
  let skipping = false;
  for (const line of lines) {
    const open = line.match(/^\s*<!--\s*when:\s*(.+?)\s*-->\s*$/);
    if (open) {
      skipping = !evalCond(open[1], ctx);
      continue;
    }
    if (/^\s*<!--\s*\/when\s*-->\s*$/.test(line)) {
      skipping = false;
      continue;
    }
    if (!skipping) out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function renderGuide(name, root, task, config) {
  const refs = GUIDE_MAP[name];
  if (!refs) {
    throw new Error(`沒有叫「${name}」的階段指引。可用名稱：${Object.keys(GUIDE_MAP).join('、')}`);
  }
  const refsDir = path.resolve(__dirname, '..', 'skills', 'go', 'references');
  const ctx = buildContext(root, task, config);
  const parts = refs.map((r) => {
    const p = path.join(refsDir, `${r}.md`);
    return filterByContext(fs.readFileSync(p, 'utf8'), ctx).trim();
  });
  return parts.join('\n\n---\n\n') + '\n';
}

function nextGuideHint(status, tier, config) {
  if (status === lib.STATUS.APPROVED) {
    return (tier === '高' || (tier === '中' && config.implementer === 'medium'))
      ? '指引: 進入實作前請讀 log.js --guide implement'
      : '指引: 進入實作前請讀 log.js --guide implement（主 context 自己做四拍）';
  }
  if (status === lib.STATUS.WAIT_REVIEW) {
    return tier === '低'
      ? '指引: 低風險跳過審查，請讀 log.js --guide delivery 檢查完成門檻後交付'
      : '指引: 請讀 log.js --guide review 並用 log.js --prompt 派審查';
  }
  if (status === lib.STATUS.DONE) {
    return '指引: 請讀 log.js --guide delivery 完成交付（commit／PR），再依 --guide retro 檢討';
  }
  return '';
}

module.exports = {
  ALLOWED_COND,
  GUIDE_MAP,
  buildContext,
  evalCond,
  validateWhenTags,
  filterByContext,
  renderGuide,
  nextGuideHint,
};
