#!/usr/bin/env node
'use strict';
// PreToolUse (Bash|PowerShell)
// 硬規則 2：完成門檻未過，不得做交付 commit；只允許 wip: 前綴的檢查點 commit。
// 任務未完成時不得 git push / git merge / gh pr merge；例外：類型=merge、等級非低、實作中的任務可 git merge --no-commit --no-ff <分支>。
// 合併進行中（有 MERGE_HEAD）不做 wip commit。
// 只管有未結束任務的 session；明確以 -C 指向專案根目錄以外（如 scratchpad 暫存 repo）的 git 指令放行。
// 判斷 git 子指令時先把 heredoc 內文與引號字串去掉；bash|sh|zsh -c、pwsh|powershell -Command、cmd /c|/k 引號內一併檢查。
// 任務未結束時另擋廣域還原（reset --hard、整個目錄的 checkout/restore、clean -f、stash），要求逐檔還原。

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const lib = require('./lib.js');

const input = lib.readStdinJson();
const cmd = String((input.tool_input || {}).command || '');
if (!cmd) lib.allow();
const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();

const isQuoted = (t) => !t.replaceAll(lib.QUOTED, '');
const GIT_VALUE_OPTS = ['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix'];
function gitCalls(raw, s) {
  const calls = [];
  for (const m of s.matchAll(/(?<![\w.-])git(?:\.exe)?(?![\w./-])([^|&;\n]*)/g)) {
    const toks = [...m[1].matchAll(/\S+/g)];
    const argsAt = m.index + m[0].length - m[1].length;
    const rawOf = (v) => raw.substr(argsAt + v.index, v[0].length).replace(/^(["'])([\s\S]*)\1$/, '$2');
    const dirs = [];
    let sub = '';
    let i = 0;
    for (; i < toks.length; i++) {
      const t = toks[i][0];
      if (GIT_VALUE_OPTS.includes(t)) {
        const v = toks[++i];
        if (t === '-C' && v) dirs.push(rawOf(v));
        continue;
      }
      if (t.startsWith('-') || isQuoted(t)) continue;
      sub = t;
      break;
    }
    calls.push({ sub, index: m.index, dirs, args: toks.slice(i + 1).map(rawOf) });
  }
  return calls;
}

// 參數拆成選項與位置參數；valued 裡的選項吃掉下一個參數，-- 之後都算位置參數
function splitArgs(args, valued = []) {
  const opts = [];
  const pos = [];
  let dashed = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (dashed || !a.startsWith('-') || a === '-') { pos.push(a); continue; }
    if (a === '--') { dashed = true; continue; }
    opts.push(a);
    if (valued.includes(a)) i++;
  }
  return { opts, pos, dashed };
}
const hasOpt = (opts, long, short) => opts.some((o) => o === long || (short && /^-[A-Za-z]+$/.test(o) && o.includes(short)));

function isWideRevert(c, base) {
  const dir = c.dirs.reduce((d, v) => path.resolve(d, lib.normalize(v)), path.resolve(base));
  const widePath = (p) => ['.', './', ':/', '*'].includes(p) || (() => {
    try { return fs.statSync(path.resolve(dir, p)).isDirectory(); } catch { return false; }
  })();
  if (c.sub === 'reset') return c.args.includes('--hard');
  if (c.sub === 'checkout') {
    const { opts, pos, dashed } = splitArgs(c.args, ['-b', '-B', '--orphan']);
    return (!dashed && hasOpt(opts, '--force', 'f')) || pos.some(widePath);
  }
  if (c.sub === 'restore') {
    const { opts, pos } = splitArgs(c.args, ['-s', '--source']);
    if (hasOpt(opts, '--staged', 'S') && !hasOpt(opts, '--worktree', 'W')) return false;
    return pos.some(widePath);
  }
  if (c.sub === 'switch') return hasOpt(c.args, '--discard-changes') || hasOpt(c.args, '--force', 'f');
  if (c.sub === 'clean') return hasOpt(c.args, '--force', 'f') && !hasOpt(c.args, '--dry-run', 'n');
  if (c.sub === 'stash') {
    const { pos } = splitArgs(c.args, ['-m', '--message']);
    if (pos[0] === 'save') return true;
    if (pos.length && pos[0] !== 'push') return false;
    const paths = pos.slice(1);
    return !paths.length || paths.some(widePath);
  }
  return false;
}

const GH_VALUE_OPTS = ['-R', '--repo', '--hostname'];
function hasGhPrMerge(s) {
  for (const m of s.matchAll(/(?<![\w.-])gh(?:\.exe)?(?![\w./-])([^|&;\n]*)/g)) {
    const toks = m[1].trim().split(/\s+/);
    const words = toks.filter((t, i) => t && !t.startsWith('-') && !isQuoted(t) && !GH_VALUE_OPTS.includes(toks[i - 1]));
    if (words[0] === 'pr' && words[1] === 'merge') return true;
  }
  return false;
}

function shellInners(raw, bare) {
  const inners = [];
  const re = /(?<![\w.-])(?:(?:bash|sh|zsh|pwsh|powershell)(?:\.exe)?(?![\w./-])(?:\s+(?:-(?!c\s|command\s)[\w-]+|\x01+))*\s+-(?:c|command)|cmd(?:\.exe)?\s+\/[ck])(?=\s)/gi;
  for (const m of bare.matchAll(re)) {
    const rest = raw.slice(m.index + m[0].length).trimStart();
    const dq = rest.match(/^"((?:[^"\\]|\\.)*)"/);
    const sq = rest.match(/^'([^']*)'/);
    if (dq) inners.push(dq[1].replace(/\\(["\\$`])/g, '$1'));
    else if (sq) inners.push(sq[1]);
  }
  return inners;
}

function segIsWip(seg) {
  const msg = seg.match(/\s(?:-[a-zA-Z]*m|--message)[\s=]*["']?\s*(\S*)/);
  const heredocWip = /<<-?\s*["']?\w+["']?[^\n]*\r?\n\s*wip:/i.test(seg);
  return msg ? /^wip:/i.test(msg[1]) || (msg[1].startsWith('$(') && heredocWip) : heredocWip;
}

// 合併任務唯一放行的形式：git merge --no-commit --no-ff <一個來源分支>；少 --no-ff 會直接 fast-forward 移動 HEAD
const isSafeMerge = (c) => c.args.length === 3 && c.args.includes('--no-commit') && c.args.includes('--no-ff') &&
  c.args.filter((a) => !a.startsWith('-')).length === 1;

function inspect(raw) {
  const bare = lib.stripShellLiterals(raw);
  const calls = gitCalls(raw, bare);
  const commits = calls.filter((c) => c.sub === 'commit');
  const guarded = calls.filter((c) => ['commit', 'push', 'merge'].includes(c.sub));
  const merges = calls.filter((c) => c.sub === 'merge');
  const ghMerge = hasGhPrMerge(bare);
  const r = {
    commit: commits.length > 0,
    gitDirs: guarded.map((c) => c.dirs),
    ghMerge,
    push: calls.some((c) => c.sub === 'push'),
    merge: merges.length > 0 || ghMerge,
    safeMerge: merges.length > 0 && !ghMerge && merges.every(isSafeMerge),
    wip: commits.every((m, i) => segIsWip(raw.slice(m.index, commits[i + 1] ? commits[i + 1].index : undefined))),
    revertDirs: calls.filter((c) => isWideRevert(c, cwd)).map((c) => c.dirs),
  };
  for (const inner of shellInners(raw, bare)) {
    const x = inspect(inner);
    r.commit = r.commit || x.commit;
    r.gitDirs.push(...x.gitDirs);
    r.revertDirs.push(...x.revertDirs);
    r.ghMerge = r.ghMerge || x.ghMerge;
    r.push = r.push || x.push;
    r.merge = r.merge || x.merge;
    // 包在 shell -c 裡的 merge 不放行
    if (x.merge) r.safeMerge = false;
    r.wip = r.wip && x.wip;
  }
  return r;
}

const found = inspect(cmd);
if (!found.commit && !found.push && !found.merge && !found.revertDirs.length) lib.allow();

const root = lib.projectRoot(cwd);
const task = lib.findTask(root, lib.sessionKey(input.session_id));
if (lib.isClosed(task)) lib.allow();

const outside = (dirs) => dirs.length > 0 && lib.isOutsideProject(root, dirs.reduce((d, v) => path.resolve(d, lib.normalize(v)), path.resolve(cwd)));
const status = task.fields['狀態'] || '';

if (!found.revertDirs.every(outside)) {
  lib.denyPreToolUse(
    `[doit] 任務 ${task.name} 狀態為「${status}」，尚未結束，不得廣域還原（git reset --hard、整個目錄的 checkout／restore、clean -f、switch／checkout 強制切換、stash）。` +
    '列出要還原的檔逐一還原（主流程：git checkout -- <檔案> 或 git restore <檔案>；implementer 不還原，回報受阻）；真要整個丟掉交使用者決定。'
  );
}

// 所有受控 git 呼叫都明確以 -C 指向專案根目錄之外（例如 scratchpad 暫存 repo），且沒有 gh pr merge 時放行
if (!found.ghMerge && found.gitDirs.every(outside)) lib.allow();

// 合併任務（最低中風險，一定有 reviewer）批准後可以開始合併；不產生 commit、不動遠端，結果照樣過驗證、審查與完成門檻
if (task.fields['類型'] === 'merge' && task.fields['等級'] !== '低' && found.safeMerge && !found.push) {
  if (found.commit) {
    lib.denyPreToolUse(`[doit] 合併與 commit 不能一次送出：合併進行中不做 wip commit，會把合併直接收成 wip 訊息的合併 commit。只送 git merge --no-commit --no-ff <來源分支>。`);
  }
  if (status !== lib.STATUS.IMPLEMENTING) {
    lib.denyPreToolUse(`[doit] 合併任務 ${task.name} 狀態為「${status}」，要等計畫批准、狀態為實作中後才可以 git merge --no-commit --no-ff <來源分支>。`);
  }
  lib.allow();
}

if (found.push || found.merge) {
  lib.denyPreToolUse(
    `[doit] 任務 ${task.name} 狀態為「${status}」，尚未完成，不得 git push / merge 或 gh pr merge。完成門檻通過並把狀態改為「完成」後才可以。`
  );
}

if (found.wip) {
  if (lib.LOCKED_STATUSES.includes(status)) {
    lib.denyPreToolUse(lib.isPaused(task)
      ? `[doit] 任務暫停中（狀態「${status}」），不得 commit。使用者回覆後先用 log.js 把狀態設回停下前的狀態（實作中或待審查）並帶下一步。`
      : `[doit] 計畫尚未批准（狀態「${status}」），不得 commit。`);
  }
  if (spawnSync('git', ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { cwd: root }).status === 0) {
    lib.denyPreToolUse(`[doit] 合併進行中（有 MERGE_HEAD），不做 wip commit：它會把合併直接收成 wip 訊息的合併 commit。解完衝突逐檔 git add、驗證、審查，完成門檻通過、狀態「完成」後再做合併 commit。`);
  }
  lib.allow();
}

lib.denyPreToolUse(
  `[doit] 任務 ${task.name} 狀態為「${status}」，完成門檻尚未通過，不得做交付 commit。` +
  `中途存檔請用 wip: 前綴（例如 git commit -m "wip: 步驟 2 完成"）；交付 commit 要等所有驗收標準有證據、審查無 blocker/major、狀態改為「完成」之後。`
);
