#!/usr/bin/env node
'use strict';
// PreToolUse (Bash|PowerShell)
// 硬規則 2：完成門檻未過，不得做交付 commit；只允許 wip: 前綴的檢查點 commit。
// 任務未完成時不得 git push / git merge / gh pr merge。
// 只管有未結束任務的 session；明確以 -C 指向專案根目錄以外（如 scratchpad 暫存 repo）的 git 指令放行。
// 判斷 git 子指令時先把 heredoc 內文與引號字串去掉；bash|sh|zsh -c、pwsh|powershell -Command 引號內一併檢查。

const path = require('path');
const lib = require('./lib.js');

const input = lib.readStdinJson();
const cmd = String((input.tool_input || {}).command || '');
if (!cmd) lib.allow();

const isQuoted = (t) => !t.replaceAll(lib.QUOTED, '');
function gitCalls(raw, s) {
  const calls = [];
  for (const m of s.matchAll(/(?<![\w.-])git(?:\.exe)?(?![\w./-])([^|&;\n]*)/g)) {
    const toks = [...m[1].matchAll(/\S+/g)];
    const argsAt = m.index + m[0].length - m[1].length;
    const dirs = [];
    let sub = '';
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i][0];
      if (t === '-C' || t === '-c') {
        const v = toks[++i];
        if (t === '-C' && v) dirs.push(raw.substr(argsAt + v.index, v[0].length).replace(/^(["'])([\s\S]*)\1$/, '$2'));
        continue;
      }
      if (t.startsWith('-') || isQuoted(t)) continue;
      sub = t;
      break;
    }
    calls.push({ sub, index: m.index, dirs });
  }
  return calls;
}

function hasGhPrMerge(s) {
  for (const m of s.matchAll(/(?<![\w.-])gh(?:\.exe)?(?![\w./-])([^|&;\n]*)/g)) {
    const words = m[1].trim().split(/\s+/).filter((t) => t && !t.startsWith('-') && !isQuoted(t));
    if (words[0] === 'pr' && words[1] === 'merge') return true;
  }
  return false;
}

function shellInners(raw, bare) {
  const inners = [];
  for (const m of bare.matchAll(/(?<![\w.-])(?:bash|sh|zsh|pwsh|powershell)(?:\.exe)?(?![\w./-])(?:\s+(?:-(?!c\s|command\s)[\w-]+|\x01+))*\s+-(?:c|command)(?=\s)/gi)) {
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

function inspect(raw) {
  const bare = lib.stripShellLiterals(raw);
  const calls = gitCalls(raw, bare);
  const commits = calls.filter((c) => c.sub === 'commit');
  const guarded = calls.filter((c) => ['commit', 'push', 'merge'].includes(c.sub));
  const ghMerge = hasGhPrMerge(bare);
  const r = {
    commit: commits.length > 0,
    gitDirs: guarded.map((c) => c.dirs),
    ghMerge,
    push: calls.some((c) => c.sub === 'push'),
    merge: calls.some((c) => c.sub === 'merge') || ghMerge,
    wip: commits.every((m, i) => segIsWip(raw.slice(m.index, commits[i + 1] ? commits[i + 1].index : undefined))),
  };
  for (const inner of shellInners(raw, bare)) {
    const x = inspect(inner);
    r.commit = r.commit || x.commit;
    r.gitDirs.push(...x.gitDirs);
    r.ghMerge = r.ghMerge || x.ghMerge;
    r.push = r.push || x.push;
    r.merge = r.merge || x.merge;
    r.wip = r.wip && x.wip;
  }
  return r;
}

const found = inspect(cmd);
if (!found.commit && !found.push && !found.merge) lib.allow();

const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
const root = lib.projectRoot(cwd);
const task = lib.findTask(root, lib.sessionKey(input.session_id));
if (lib.isClosed(task)) lib.allow();

// 所有受控 git 呼叫都明確以 -C 指向專案根目錄之外（例如 scratchpad 暫存 repo），且沒有 gh pr merge 時放行
if (!found.ghMerge && found.gitDirs.length > 0 && found.gitDirs.every((dirs) => {
  if (!dirs.length) return false;
  const target = dirs.reduce((d, v) => path.resolve(d, lib.normalize(v)), path.resolve(cwd));
  return lib.isOutsideProject(root, target);
})) {
  lib.allow();
}

const status = task.fields['狀態'] || '';

if (found.push || found.merge) {
  lib.denyPreToolUse(
    `[doit] 任務 ${task.name} 狀態為「${status}」，尚未完成，不得 git push / merge 或 gh pr merge。完成門檻通過並把狀態改為「完成」後才可以。`
  );
}

if (found.wip) {
  if (lib.LOCKED_STATUSES.includes(status)) {
    lib.denyPreToolUse(lib.everImplemented(task)
      ? `[doit] 任務暫停中（狀態「${status}」），不得 commit。使用者回覆後先用 log.js 把狀態設回停下前的狀態（實作中或待審查）並帶下一步。`
      : `[doit] 計畫尚未批准（狀態「${status}」），不得 commit。`);
  }
  lib.allow();
}

lib.denyPreToolUse(
  `[doit] 任務 ${task.name} 狀態為「${status}」，完成門檻尚未通過，不得做交付 commit。` +
  `中途存檔請用 wip: 前綴（例如 git commit -m "wip: 步驟 2 完成"）；交付 commit 要等所有驗收標準有證據、審查無 blocker/major、狀態改為「完成」之後。`
);
