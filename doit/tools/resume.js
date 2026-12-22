'use strict';
// 確定性中斷接續診斷（log.js --resume-check）：100% 唯讀，不修改任何檔案。
// 取代散落在 SKILL.md、plan-format.md、implement.md、review.md 的五處重複接續文字。

const path = require('path');
const { spawnSync } = require('child_process');
const lib = require('../hooks/lib.js');
const { parseSections, parseStepsTable, parseLogEntries, criteriaNums, manualCriteria } = require('./task-parser.js');
const { gitStatusList, listSnapshots, snapDirOf, diffSince, treeChanges, treeId } = require('./snapshot.js');
const { DISPATCH_RE, dispatchState, lastDispatches, openFailures } = require('./gate.js');

function gitRun(args, cwd) {
  return spawnSync('git', args, { cwd, encoding: 'utf8' });
}

function resumeCheck(root, sessionKey, config) {
  const claimable = lib.listOpenTasks(root).filter((p) => p.session !== lib.NO_SESSION && p.session !== sessionKey);
  const task = lib.findTask(root, sessionKey);
  const lines = [];

  if (lib.isClosed(task)) {
    const uniq = [...new Map(claimable.map((p) => [p.name, p])).values()];
    if (!uniq.length) {
      lines.push('接續結果：無可接續的任務');
      lines.push('建議動作：請使用者說明要做的開發任務（/doit:go <指令>）');
      return { code: 0, text: lines.join('\n') + '\n' };
    }
    if (uniq.length === 1) {
      const t = uniq[0];
      lines.push(`接續結果：本 session 無進行中任務，發現 1 個其他 session 未結束任務（${t.name}，狀態「${t.status}」）`);
      lines.push(`建議動作：執行 log.js --claim ${t.name} 接手（回報寫明「已從別的 session 接手，原 session 不再受限」），再重跑 log.js --resume-check`);
      return { code: 0, text: lines.join('\n') + '\n' };
    }
    lines.push(`接續結果：發現 ${uniq.length} 個其他 session 未結束任務：`);
    for (const t of uniq) lines.push(`- ${t.name}（狀態「${t.status}」）`);
    lines.push('建議動作：列出以上任務詢問使用者要接手哪一個，選好後跑 log.js --claim <檔名> 再重跑 --resume-check');
    return { code: 0, text: lines.join('\n') + '\n' };
  }

  const status = task.fields['狀態'] || '';
  const tier = task.fields['等級'] || '中';
  const branch = task.fields['分支'] || '';
  const base = task.fields['base'] || '';
  const startSha = task.fields['起始SHA'] || '';
  const nextField = task.fields['下一步'] || '';
  const planVer = Number(task.fields['計畫版本'] || 0);
  const taskDir = root;

  lines.push(`任務：${task.name}（狀態「${status}」、等級「${tier}」、計畫版本 v${planVer}）`);
  lines.push(`任務目錄：${lib.normalize(taskDir)}`);
  lines.push(`設定：commit=${config.commit}、pr=${config.pr}、implementer=${config.implementer}、implementer_model=${config.implementer_model}`);
  lines.push(`下一步欄：${nextField || '（空）'}`);
  const merging = gitRun(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], taskDir).status === 0;
  // resume-check 不印專案慣例，合併任務的規則只能靠這行提示
  if (merging) lines.push('合併進行中（有 MERGE_HEAD）：這是合併任務，先讀 log.js --guide merge，照合併規則接續');
  else if (task.fields['類型'] === 'merge') lines.push('合併任務（尚未開始合併）：先讀 log.js --guide merge，照合併規則接續');

  // 1. Git 分支與起始 SHA 完整性檢查
  const anomalies = [];
  const curBranch = (gitRun(['branch', '--show-current'], taskDir).stdout || '').trim();
  if (branch === '尚未建立') {
    if (base && base !== 'HEAD' && curBranch !== base) {
      anomalies.push(`目前分支「${curBranch || 'HEAD'}」與 base「${base}」不符（任務尚未開分支）`);
    }
  } else if (branch && curBranch !== branch) {
    anomalies.push(`目前分支「${curBranch || 'HEAD'}」與任務檔分支「${branch}」不符`);
  }
  if (startSha) {
    const anc = gitRun(['merge-base', '--is-ancestor', startSha, 'HEAD'], taskDir);
    if (anc.status !== 0) anomalies.push(`起始SHA ${startSha.slice(0, 7)} 不是目前 HEAD 的祖先`);
  }

  if (anomalies.length) {
    lines.push('異常差異：');
    for (const a of anomalies) lines.push(`- ${a}`);
    lines.push('建議動作：不要自動修正，列出以上差異，執行 --set 狀態=待使用者 --set "下一步=使用者決定如何處理接續時的差異" 問使用者');
    return { code: 0, text: lines.join('\n') + '\n' };
  }

  const parsed = parseSections(task.text);
  const log = parseLogEntries(parsed.sections['紀錄'] || '');
  const steps = parseStepsTable(parsed.latestPlan);
  const dirtyList = gitStatusList(taskDir) || [];
  const dirtyFiles = dirtyList.map((e) => e.file);

  // 2. 依狀態推演斷點
  if (status === lib.STATUS.WAIT_APPROVAL) {
    lines.push(`斷點：等待批准計畫 v${planVer}`);
    lines.push('建議動作：重新提交批准請求卡片等使用者明確批准，不可直接開工');
  } else if (status === lib.STATUS.WAIT_USER) {
    // 待使用者有很多來源（釐清、讀不到參考檔、接續差異、受阻），只有下一步寫明是釐清才當階段 2
    const clarify = planVer === 0 && nextField.includes('釐清');
    lines.push(clarify ? '斷點：階段 2 等待釐清回答（尚無計畫）' : '斷點：等待使用者決定');
    lines.push(clarify ? '建議動作：重新列出未回答的阻擋型釐清問題等待回覆' : `建議動作：依「下一步」欄（${nextField || '檢視紀錄尾端'}）向使用者確認`);
  } else if (status === lib.STATUS.EXPLORING) {
    lines.push('斷點：探索／寫計畫階段');
    lines.push(`建議動作：依「下一步」欄繼續（${nextField || '完成探索與計畫落檔'}）`);
  } else if (status === lib.STATUS.APPROVED) {
    lines.push('斷點：計畫已批准，尚未進入「實作中」');
    lines.push(branch === '尚未建立'
      ? '建議動作：先開分支，再同一次 --set 分支=<名> --set 狀態=實作中 --set "下一步=步驟 1：…"'
      : '建議動作：執行 --set 狀態=實作中 --set "下一步=步驟 1：…" 後開始步驟 1');
  } else if (status === lib.STATUS.IMPLEMENTING) {
    // 對方從分岔點以來改過的檔會隨合併出現在工作目錄，不算計畫外
    const theirFiles = merging
      ? (gitRun(['diff', '--name-only', 'HEAD...MERGE_HEAD'], taskDir).stdout || '').split(/\r?\n/).filter(Boolean).map(lib.normalize)
      : null;
    diagnoseImplementing(lines, steps, log, dirtyFiles, nextField, config, tier, theirFiles);
  } else if (status === lib.STATUS.WAIT_REVIEW) {
    diagnoseReview(lines, root, task, tier, log, parsed.latestPlan);
  }

  return { code: 0, text: lines.join('\n') + '\n' };
}

function diagnoseImplementing(lines, steps, log, dirtyFiles, nextField, config, tier, theirFiles) {
  if (!steps) {
    lines.push(`斷點：實作中（無法解析計畫步驟表，工作目錄有 ${dirtyFiles.length} 個未 commit 檔）`);
    lines.push('建議動作：人工對照任務檔最新計畫與 git status 確認進度');
    return;
  }
  const doneSet = log.completedSteps;
  const remaining = steps.filter((s) => !doneSet.has(s.step));
  const isParallel = nextField.includes('（平行）');

  let activeSteps = [];
  if (isParallel) {
    const nums = [...nextField.matchAll(/步驟\s*(\d+)(?:[、,](\d+))*/g)].flatMap((m) => [...m[0].matchAll(/\d+/g)].map((x) => Number(x[0])));
    const numSet = new Set(nums);
    activeSteps = steps.filter((s) => numSet.has(s.step));
    if (!activeSteps.length && remaining.length) activeSteps = [remaining[0]];
  } else if (remaining.length) {
    activeSteps = [remaining[0]];
  }

  const allowedFiles = new Set();
  for (const s of activeSteps) s.files.forEach((f) => allowedFiles.add(f));
  // 低風險可不做 wip 檢查點、合併進行中不能 wip commit，已完成步驟的檔案同樣還留在工作目錄
  if (config.commit === 'off' || tier === '低' || theirFiles) {
    for (const s of steps) if (doneSet.has(s.step)) s.files.forEach((f) => allowedFiles.add(f));
  }
  if (theirFiles) theirFiles.forEach((f) => allowedFiles.add(f));

  const unexpected = dirtyFiles.filter((f) => !allowedFiles.has(f));
  if (unexpected.length) {
    lines.push(`異常差異：發現計畫外未 commit 檔案：${unexpected.join('、')}`);
    lines.push('建議動作：不要自動還原，列出差異並 --set 狀態=待使用者 --set "下一步=使用者決定如何處理接續時的差異"');
    return;
  }

  if (!remaining.length) {
    lines.push(`斷點：全部 ${steps.length} 個步驟已記 [完成]（未 commit 檔：${dirtyFiles.length} 個）`);
    lines.push('建議動作：進入階段 6 驗證（差分驗證或補跑未涵蓋驗收標準）');
    return;
  }

  if (isParallel) {
    const pendingInBatch = activeSteps.filter((s) => !doneSet.has(s.step)).map((s) => `步驟 ${s.step}`);
    lines.push(`斷點：平行批次中斷（已完成步驟：[${[...doneSet].sort((a, b) => a - b).join(',')}]；批次未記錄：${pendingInBatch.join('、')}；未 commit 檔都在聯集內）`);
    lines.push('建議動作：依編號對批次中尚未記 [完成] 的步驟逐一做核對三件事；若整批都還沒記錄，全部核對過後先跑合併驗證再依編號記錄與 wip commit（重讀新增／修改測試檔確認斷言有效）');
  } else {
    const cur = remaining[0];
    lines.push(`斷點：步驟 ${cur.step}（${cur.what}）；已完成步驟：[${[...doneSet].sort((a, b) => a - b).join(',') || '無'}]，未 commit 檔 ${dirtyFiles.length} 個皆在清單內`);
    lines.push(dirtyFiles.length
      ? `建議動作：從步驟 ${cur.step} 的第 2 拍（核對驗證）繼續；通過補第 3、4 拍，不過照「沒過的處理」重派（並重讀新增／修改的測試檔確認斷言有效）`
      : `建議動作：開始執行步驟 ${cur.step}（第 1 拍）`);
  }
}

function diagnoseReview(lines, root, task, tier, log, plan) {
  const required = tier === '高' ? ['verifier', 'reviewer'] : tier === '中' ? ['reviewer'] : [];
  if (!required.length) {
    lines.push('斷點：低風險待審查（無需審查）');
    lines.push('建議動作：直接進入階段 8 檢查完成門檻後交付');
    return;
  }

  // 時間點 1：第一輪有審查者還沒有任何結論行
  const missingFirst = required.filter((w) => log.reviews[w].rounds === 0);
  if (missingFirst.length) {
    lines.push(`斷點：審查時間點 1（尚缺第一輪結論：${missingFirst.join('、')}）`);
    lines.push(`建議動作：只派發缺少的審查者（${missingFirst.join('、')}），用 log.js --prompt 產生 prompt`);
    return;
  }

  // 時間點 2：檢查最後一輪是否仍有未補齊修正行的待處理意見
  const unfixed = [];
  for (const w of required) {
    const rv = log.reviews[w];
    const needB = rv.pendingOpinions.filter((o) => o.level === 'blocker').length - rv.fixes.blocker;
    const needM = rv.pendingOpinions.filter((o) => o.level === 'major').length - rv.fixes.major;
    if (needB > 0) unfixed.push(`${w} ${needB} 條 blocker`);
    if (needM > 0) unfixed.push(`${w} ${needM} 條 major`);
  }

  // 這一批修正的批次快照＝這些審查者最後一輪結論之後的第一個快照；
  // 不能取最新的：同批分次修改會再拍子快照（r1-p1、r1-p2），只看得到最後一小段變更
  const snaps = listSnapshots(root, task);
  const texts = log.entries.map((e) => e.text);
  // 快照前就有改動時，拿它當重審基準會漏看那些改動：快照內容要等於最後一輪結論所審的派工內容
  const isReviewed = (label, w) => {
    const hit = texts.slice(0, log.reviews[w].lastIdx).map((t) => t.match(DISPATCH_RE)).findLast((m) => m && m[1] === w);
    if (!hit) return true;
    const snap = lib.readJson(path.join(snapDirOf(root, task), `${label}.json`));
    return !!snap && String(snap.tree || '').startsWith(hit[2]);
  };
  const batchSnapFor = (whos) => {
    const after = Math.max(...whos.map((w) => log.reviews[w].lastIdx));
    const hit = log.snapshots.find((s) => s.idx > after);
    return hit && whos.every((w) => isReviewed(hit.label, w)) ? hit.label : '';
  };
  const batchSnap = batchSnapFor(required);
  const latestSnap = batchSnap || (snaps.length ? snaps[snaps.length - 1].label : '');

  const tree = (treeId(root) || '').slice(0, 12);
  const states = new Map(required.map((w) => [w, dispatchState(texts, w, tree)]));
  // 算不出指紋時不猜有沒有改檔，完成門檻會擋
  const stale = required.filter((w) => states.get(w) === 'missing' || (tree && states.get(w) === 'stale'));
  const failed = openFailures(texts, tree, criteriaNums(plan), manualCriteria(plan)).map((f) => f.text);

  if (unfixed.length) {
    let snapHint = '（無快照檔）';
    if (latestSnap) {
      try {
        const d = diffSince(root, task, latestSnap);
        snapHint = d.changed.length === 0
          ? `最新快照 ${latestSnap} 之後無檔案變更 → 修正尚未開始（重派不計失敗次數）`
          : `最新快照 ${latestSnap} 之後有 ${d.changed.length} 個檔案變更（${d.changed.join('、')}）→ 修正進行中，先對未完成意見跑核對與驗證`;
      } catch (e) {
        snapHint = `（讀取快照 ${latestSnap} 失敗：${e.message}）`;
      }
    }
    lines.push(`斷點：審查時間點 2（尚缺修正紀錄：${unfixed.join('、')}）；${snapHint}`);
    lines.push('建議動作：對缺修正紀錄的意見做核對（重現指令＋驗證＋log.js --diff-check），通過即記 [紀錄] 已修正，不過則重派修正');
    if (failed.length) lines.push(`另有最後驗證失敗：${failed.join('；')} → 併入同一批修正`);
    return;
  }

  // 時間點 3：所有意見皆已有修正行（或無待修意見）
  const needReReview = required.filter((w) => log.reviews[w].reReviewDeclared || states.get(w) === 'waiting');
  if (needReReview.length) {
    lines.push(`斷點：審查時間點 3（已宣告重審或已重新派工，尚缺新結論：${needReReview.join('、')}）`);
    const snap = batchSnapFor(needReReview);
    lines.push(`建議動作：只重派尚未回來的審查者（${needReReview.join('、')}），用 log.js --prompt <role>${snap ? ` --rereview ${snap}` : '（這一輪沒有快照可比，審全部變更）'}`);
    return;
  }

  const anyNoReReview = required.some((w) => log.reviews[w].noReReview);
  if (anyNoReReview && !stale.length) {
    lines.push('斷點：審查時間點 3（已記 [紀錄] 不重審：只新增測試）');
    lines.push('建議動作：重跑全部驗收標準並重記證據（[證據 標準N]），再進階段 8 完成門檻');
    return;
  }

  const anyFixed = required.some((w) => log.reviews[w].fixes.blocker + log.reviews[w].fixes.major > 0);
  if (anyFixed || stale.length) {
    const targets = (anyFixed ? required : stale).join('、');
    // 沒有這一輪的快照，或改動都在快照之前：沒有基準能只看修正，審全部變更
    let decision = `沒有可比的快照 → 記 [紀錄] 重審：${targets}，重新 log.js --prompt <role> 派工，審全部變更`;
    let snapDiff = null;
    if (batchSnap) try { snapDiff = diffSince(root, task, batchSnap); } catch { /* 沿用全量重審 */ }
    // 有派工行時跟 log.js 寫入不重審行用同一個比對；沒有派工行的舊任務才只看快照
    const dispatched = lastDispatches(texts);
    const diffs = dispatched.size ? [...dispatched.values()].map((t) => treeChanges(root, t, tree)) : [snapDiff];
    const added = [...new Set(diffs.flatMap((d) => (d ? d.changed : [])))];
    const testOnly = added.length > 0 && diffs.every((d) => d && !d.reReviewFiles.length) && !required.some((w) => states.get(w) === 'missing');
    if (testOnly) {
      decision = `${dispatched.size ? '派工後' : `快照 ${batchSnap} 顯示`}只新增測試（${added.join('、')}）→ 記 [紀錄] 不重審：只新增測試，重跑全部驗收標準並重記證據後進階段 8`;
    } else if (snapDiff && snapDiff.needReReview) {
      decision = `快照 ${batchSnap} 顯示需要重審（${snapDiff.reReviewFiles.join('、')}）→ 確認修正已做完、跑 log.js --diff-check ${batchSnap} 後，記 [紀錄] 重審：${targets} 並用 log.js --prompt <role> --rereview ${batchSnap} 派重審`;
    }
    lines.push(anyFixed
      ? '斷點：審查時間點 3（意見已修完，尚未記錄重審或不重審）'
      : `斷點：審查時間點 3（${stale.join('、')} 派工後又改了檔或沒有派工紀錄，現有結論不涵蓋目前內容）`);
    lines.push(`建議動作：${decision}`);
    return;
  }

  if (failed.length) {
    lines.push(`斷點：審查已通過但最後驗證失敗後還沒重跑通過（${failed.join('；')}）`);
    lines.push(`建議動作：重跑失敗的標準，通過就重記 [證據 標準N]；仍失敗就${batchSnap ? `用已拍的快照 ${batchSnap}` : '先拍快照（log.js --snapshot）再'}修正，修完照 --diff-check 判定要不要重審`);
    return;
  }

  lines.push('斷點：所有審查皆已通過且無待修意見');
  lines.push('建議動作：先補齊缺的或過期的 [證據 標準N]（重跑該標準的驗證後重記），再進階段 8 檢查完成門檻並交付');
}

module.exports = { resumeCheck };
