'use strict';
// 完成門檻：只做機械檢查（計畫版本、證據、審查結論、blocker／major 處理與重審確認），不驗紀錄行真實性。

const STAMP_RE = /^\[(\d{4}-\d\d-\d\d) (\d\d:\d\d)(:\d\d)?\] (.*)$/;
const TIER_RANK = { '低': 0, '中': 1, '高': 2 };
const FIX_BACK = '補記後重跑，或 --set 狀態=待審查 --set "下一步=…" 回階段 7 補做';
const FIX_USER = 'agent 補不了，--set 狀態=待使用者 --set "下一步=…" 交使用者決定';

const DISPATCH_RE = /^\[紀錄\] 派工 (verifier|reviewer) @樹:([0-9a-f]{12})$/;
// 寫入檢查（log.js）與判讀（gate、task-parser）共用這一份，空白寫法才不會一邊認一邊不認
const NO_REREVIEW_RE = /^\[紀錄\]\s*不重審\s*[：:]\s*只新增測試/;
// 漏冒號或改用括號也算失敗行，只是不讀編號；不認就會無聲放行
const VERIFY_FAIL_RE = /^\[紀錄\]\s*最後驗證失敗\s*([：:]?)\s*(.*)$/;

// 每位審查者最後一次派工的指紋：who → 前 12 碼；空的表示沒有派工行（舊任務）
function lastDispatches(lines) {
  return new Map(lines.map((l) => l.match(DISPATCH_RE)).filter(Boolean).map((m) => [m[1], m[2]]));
}

// 這位審查者的派工狀態：legacy（整個任務沒有派工行，照舊規則）、missing（別人有、他沒有）、
// waiting（最後派工之後沒有結論）、stale（派工後又改了檔）、ok
function dispatchState(lines, who, currentTree) {
  const all = lines.map((l) => l.match(DISPATCH_RE));
  if (!all.some(Boolean)) return 'legacy';
  const disp = all.findLastIndex((m) => m && m[1] === who);
  if (disp === -1) return 'missing';
  const concRe = new RegExp(`^\\[審查 ${who} @[^\\]]+\\].*?結論：`);
  const conc = lines.findLastIndex((l) => concRe.test(l));
  if (conc < disp) return 'waiting';
  if (all[disp][2] === currentTree) return 'ok';
  const covered = lines.slice(conc + 1).some((l) => NO_REREVIEW_RE.test(l) && (l.match(TREE_RE) || [])[1] === currentTree);
  return covered ? 'ok' : 'stale';
}

function dispatchProblems(lines, who, currentTree) {
  const redo = `--set 狀態=待審查 --set "下一步=…" 後重新 log.js --prompt ${who} 派工，補新的結論行`;
  switch (dispatchState(lines, who, currentTree)) {
    case 'missing': return [`缺 ${who} 的派工紀錄（別的審查者有 [紀錄] 派工 行，${who} 沒有；兩個 --prompt 要依序跑，不能平行）；${redo}`];
    case 'waiting': return [`${who} 最後一次派工之後還沒有結論；等它回來記結論行，沒回來就${redo}`];
    // 算不出指紋時已另外報錯，不重複報
    case 'stale': return currentTree ? [`${who} 派工後又改了檔，審查結論不涵蓋目前內容；${redo}（只有 --diff-check 判定只新增測試時，才能改記 [紀錄] 不重審：只新增測試）`] : [];
    default: return [];
  }
}

function reviewProblems(lines, who) {
  const concRe = new RegExp(`^\\[審查 ${who} @[^\\]]+\\].*?結論：(.*)$`);
  let last = -1, verdict = '';
  lines.forEach((l, i) => {
    const m = l.match(concRe);
    if (m) { last = i; verdict = m[1].trimStart().split(/[\s（）()，,。.]/)[0]; }
  });
  if (last === -1) return [`缺 ${who} 的審查結論行 [審查 ${who} @<sha>] 結論：…；${FIX_BACK}`];

  const out = [];
  const pending = { blocker: 0, major: 0 }, fixes = { blocker: 0, major: 0 };
  let handled = 0, opinions = 0;
  let reReviewPending = false, noReReview = false;
  const opRe = new RegExp(`^\\[審查 ${who}\\] \\[(blocker|major)\\] (.*)$`);
  const fixRe = new RegExp(`^\\[紀錄\\] 已修正 ${who} (blocker|major)：`);
  const reReviewRe = /^\[紀錄\] 重審：(.+)$/;

  for (const l of lines.slice(last + 1)) {
    const rr = l.match(reReviewRe);
    if (rr) {
      const targets = rr[1].split(/[、,，\s]+/).map((s) => s.trim()).filter(Boolean);
      if (targets.includes(who)) reReviewPending = true;
      continue;
    }
    if (NO_REREVIEW_RE.test(l)) { noReReview = true; continue; }
    const f = l.match(fixRe);
    if (f) { fixes[f[1]]++; continue; }
    const m = l.match(opRe);
    if (!m) continue;
    opinions++;
    const [, lv, text] = m;
    const rej = text.indexOf('→ 不採納');
    const reason = rej === -1 ? null : text.slice(rej + 5).match(/^[：:](.*)$/);
    // blocker 不採納先於已修正檢查，避免同一行同時出現兩個字樣時繞過
    if (rej !== -1 && lv === 'blocker') out.push(`${who} 的 blocker 標了不採納（blocker 不能不採納）：${text}；${FIX_USER}`);
    else if (text.includes('→ 已修正')) handled++;
    else if (reason && reason[1].trim()) handled++;
    else if (reason) out.push(`${who} 的 major 標了不採納但沒寫理由：${text}；紀錄只能追加，回階段 7 修掉後重審，或 --set 狀態=待使用者 --set "下一步=…" 交使用者決定`);
    else pending[lv]++;
  }

  for (const lv of ['blocker', 'major']) {
    if (fixes[lv] < pending[lv]) {
      out.push(`${who} 有 ${pending[lv]} 條待處理的 ${lv}，只有 ${fixes[lv]} 行修正紀錄；每條修完補一行 [紀錄] 已修正 ${who} ${lv}：<意見摘要> → <怎麼改>，或 --set 狀態=待審查 --set "下一步=…" 回階段 7 補做`);
    }
    handled += Math.min(fixes[lv], pending[lv]);
  }
  if (!['可合併', '通過'].includes(verdict) && !handled) {
    out.push(opinions
      ? `${who} 最後一輪結論是「${verdict}」，但沒有一條已處理的 blocker／major；${FIX_BACK}`
      : `${who} 最後一輪結論是「${verdict}」，卻沒有任何 blocker／major 意見行；${FIX_USER}`);
  }
  if (reReviewPending) {
    out.push(`${who} 在最後一輪結論後有「[紀錄] 重審：…」紀錄，尚未看到新的審查結論行；${FIX_BACK}`);
  } else if (fixes.blocker + fixes.major > 0 && !noReReview) {
    out.push(`${who} 有已修正的 blocker／major，但尚未重審取得新結論，也沒有「[紀錄] 不重審：只新增測試」；${FIX_BACK}`);
  }
  return out;
}

// [證據 標準1、2 第2次] 與 [證據 標準1,標準2] 都算 1、2（片段可重複「標準」）；[證據 標準1（重跑第2、3次）] 只算 1；[證據 標準1、2次] 只算 1
function evidenceNums(lines, tag = '證據') {
  const got = new Set();
  for (const l of lines) {
    const m = l.match(new RegExp(`^\\[${tag} 標準([^\\]]*)\\]`));
    if (!m) continue;
    // 片段是「數字」就算並看下一段；「數字＋空白或括號」算了就停；其他（2次、1-3）不算並停
    for (const part of m[1].split(/[、,，]/)) {
      const n = part.trim().match(/^(?:標準\s*)?(\d+)(.?)/);
      if (!n || (n[2] && !/[\s（(]/.test(n[2]))) break;
      got.add(Number(n[1]));
      if (n[2]) break;
    }
  }
  return got;
}

const TREE_RE = / @樹:([0-9a-f]{12})$/;
const isFresh = (l, currentTree) => (l.match(TREE_RE) || [])[1] === currentTree;

// 失敗行開頭「標準 N、M」的編號；後面還有像編號的數字時不猜，當成沒寫編號：
// 緊接編號串（中間只有空白、標點或連接詞）、前面是分隔符、或又出現「標準 N」
function failedNums(text) {
  const m = text.match(/^標準\s*\d+(?:\s*[、,，]\s*(?:標準\s*)?\d+)*/);
  if (!m) return [];
  const rest = text.slice(m[0].length);
  if (/^(?:[^\p{L}\p{N}]|[至到和與及跟或])*\p{N}/u.test(rest) || /(?:[、,，;；/／&＆+＋和與及跟]|標準)\s*\p{N}/u.test(rest)) return [];
  return m[0].match(/\d+/g).map(Number);
}

// 還沒重跑通過的「最後驗證失敗」行：{ text, nums }，nums 是失敗之後沒有新鮮證據的標準。
// 讀不出編號或有任一編號不在計畫裡（可能是誤打）時算全部標準；連驗收標準表都沒有時 nums 為空，之後要有任一證據行
function openFailures(lines, currentTree, criteriaNums = [], manualNums = []) {
  const live = lines.filter((l) => !l.startsWith('[證據') || isFresh(l, currentTree));
  return live.flatMap((l, i) => {
    const m = l.match(VERIFY_FAIL_RE);
    if (!m) return [];
    const after = live.slice(i + 1);
    const listed = m[1] ? failedNums(m[2]) : [];
    const readable = listed.length && (!criteriaNums.length || listed.every((n) => criteriaNums.includes(n)));
    const want = readable ? listed : criteriaNums;
    if (!want.length) return after.some((x) => x.startsWith('[證據 標準')) ? [] : [{ text: m[2], nums: [] }];
    const got = evidenceNums(after), unv = evidenceNums(after, '未驗證');
    const nums = want.filter((n) => !got.has(n) && !(unv.has(n) && manualNums.includes(n)));
    return nums.length ? [{ text: m[2], nums }] : [];
  });
}

const staleMsg = (what) => `證據過期：${what}的 [證據] 行記在工作樹最後一次改動之前（@樹: 與目前工作樹指紋不符或沒有指紋）；重跑該標準的驗證後重記一行 [證據 標準N] …；${FIX_BACK}`;

// fields 是寫入後的頂端欄位；body 是舊內容加這次的新紀錄行；criteriaNums 是計畫驗收標準編號，空時退回至少一行證據；
// currentTree 是目前工作樹指紋前 12 碼，只有 @樹: 等於它的證據行算數；
// manualNums 是計畫註明「需使用者手動確認」的編號，只有它們能用 [未驗證 標準N] 代替證據
function gateProblems(fields, body, tierChanged, criteriaNums = [], currentTree = null, manualNums = []) {
  const lines = body.map((l) => l.match(STAMP_RE)).filter(Boolean).map((m) => m[4]);
  const out = [];
  if (tierChanged) out.push('同一次呼叫改了等級又設完成，不允許；先另一次呼叫改等級（門檻仍依紀錄裡最高的等級）');
  if (!(Number(fields['計畫版本'] || 0) >= 1)) out.push(`計畫版本是 ${fields['計畫版本'] || '（缺欄）'}，要 ≥ 1：--set 計畫版本=N ${FIX_BACK}`);
  const evLines = lines.filter((l) => l.startsWith('[證據 標準'));
  const fresh = evLines.filter((l) => isFresh(l, currentTree)), stale = evLines.filter((l) => !isFresh(l, currentTree));
  const open = currentTree ? openFailures(lines, currentTree, criteriaNums, manualNums) : [];
  const failed = new Set(open.flatMap((f) => f.nums));
  if (open.length) {
    const which = [...failed].sort((a, b) => a - b).map((n) => `標準 ${n}`).join('、') || '失敗行沒寫標準編號';
    out.push(`最後驗證失敗後還沒重跑通過：${which}；失敗之前的 [證據] 不算，重跑通過後重記一行 [證據 標準N] …；${FIX_BACK}`);
  }
  if (!currentTree) {
    out.push(`算不出目前工作樹指紋，無法確認證據是否新鮮：把讀不了的檔加進 .gitignore、關掉占用它的程式後重試；處理不了：${FIX_USER}`);
  } else if (criteriaNums.length) {
    const got = evidenceNums(fresh), old = evidenceNums(stale), unv = evidenceNums(lines, '未驗證');
    const lack = criteriaNums.filter((n) => !failed.has(n) && !got.has(n) && !(unv.has(n) && manualNums.includes(n)));
    const expired = lack.filter((n) => old.has(n));
    const unverified = lack.filter((n) => !old.has(n) && unv.has(n));
    const miss = lack.filter((n) => !old.has(n) && !unv.has(n));
    if (expired.length) out.push(staleMsg(`${expired.map((n) => `標準 ${n}`).join('、')} `));
    if (unverified.length) out.push(`缺證據：${unverified.map((n) => `標準 ${n}`).join('、')} 只有 [未驗證 標準N]，未驗證不算證據（計畫的「怎麼證明」沒註明需使用者手動確認）；交使用者確認後記 [證據 標準N] 使用者確認「原話」…；${FIX_USER}`);
    if (miss.length) out.push(`缺證據：${miss.map((n) => `標準 ${n}`).join('、')} 沒有對應的 [證據 標準N] …（編號後只能接空白或括號；多個編號用頓號或逗號分隔，例如 [證據 標準1、2]）；${FIX_BACK}`);
  } else if (!open.length && !fresh.length) {
    out.push(stale.length ? staleMsg('現有') : `缺證據：至少要一行 [證據 標準N] …；${FIX_BACK}`);
  }
  // 缺欄當成中；紀錄裡出現過更高的等級就照最高的，事後降級不會放寬門檻
  let tier = TIER_RANK[fields['等級']] ?? 1;
  for (const l of lines) {
    const m = l.match(/^\[紀錄\] 等級 → (\S+)/);
    if (m && TIER_RANK[m[1]] !== undefined) tier = Math.max(tier, TIER_RANK[m[1]]);
  }
  const who = tier === 2 ? ['verifier', 'reviewer'] : tier === 1 ? ['reviewer'] : [];
  for (const w of who) {
    const rp = reviewProblems(lines, w);
    out.push(...rp);
    // 連結論行都沒有時，上面那條已說明要補做審查
    if (!rp.some((p) => p.startsWith(`缺 ${w} 的審查結論行`))) out.push(...dispatchProblems(lines, w, currentTree));
  }
  return out;
}

module.exports = { STAMP_RE, TIER_RANK, gateProblems, reviewProblems, evidenceNums, dispatchState, lastDispatches, openFailures, DISPATCH_RE, NO_REREVIEW_RE };
