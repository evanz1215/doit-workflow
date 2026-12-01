#!/usr/bin/env node
'use strict';
// PreToolUse (Edit|Write|MultiEdit|NotebookEdit)
// 硬規則 1：任務計畫未批准前，不得修改專案內 .doit/ 以外的檔案。
// 任務有 worktree 時：worktree 內的檔依「那個任務」的狀態判斷（不論哪個 session），實作中、待審查才放行；
// 主目錄的檔只管有未結束任務的 session，任務結束前一律擋（實作要改 worktree 裡的對應路徑）。
// 沒有 worktree 的任務（worktree 欄空白）：鎖定狀態、已批准但分支尚未建立時擋主目錄的檔；
// 其中只有 nosession 任務對所有 session 生效，其餘只管有這個任務的 session。
// 專案目錄之外的檔案（例如 scratchpad）不歸這個 hook 管。
// 例外：無人看管模式且等級為低（v0.3 才啟用，先保留判斷）。

const path = require('path');
const lib = require('./lib.js');

const input = lib.readStdinJson();
const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
const root = lib.mainRoot(cwd);
if (!root) lib.allow();

const ti = input.tool_input || {};
const filePath = ti.file_path || ti.notebook_path || '';
if (!filePath) lib.allow();
const file = path.resolve(cwd, filePath);
if (lib.isOutsideProject(root, file)) lib.allow();

// .doit/worktrees/<名稱>/ 之下的檔對應任務檔 <名稱>.md
const rel = lib.normalize(lib.relReal(root, file));
const inWt = rel.match(/^\.doit\/worktrees\/([^/]+)\//i);
if (!inWt && lib.isUnderWfDir(root, file)) lib.allow();
const task = inWt ? lib.readTask(root, inWt[1] + '.md') : lib.findTask(root, lib.sessionKey(input.session_id));
if (lib.isClosed(task)) lib.allow();

const status = task.fields['狀態'] || '';
const unattendedLow = task.fields['無人看管'] === '是' && task.fields['等級'] === '低';
const wtAbs = lib.worktreeOf(root, task);
const shown = lib.normalize(file);

if (!lib.ALL_STATUSES.includes(status)) {
  lib.denyPreToolUse(`[doit] 任務檔 ${task.name} 的「狀態」欄位值「${status}」不合法，請先用 log.js 修正。`);
}

if (lib.LOCKED_STATUSES.includes(status) && !unattendedLow) {
  lib.denyPreToolUse(
    `[doit] 任務 ${task.name} 狀態為「${status}」，計畫尚未批准，不得修改專案檔案 ${shown}。` +
    `先取得使用者明確批准，並用 log.js --set 狀態=已批准 --set "下一步=做步驟 1" 更新任務檔。`
  );
}

if (!wtAbs) {
  if (status === lib.STATUS.APPROVED && task.fields['分支'] === '尚未建立' && !unattendedLow) {
    lib.denyPreToolUse(
      `[doit] 任務 ${task.name} 已批准但還沒開分支，不得修改專案檔案 ${shown}。` +
      `先開分支（git checkout -b <type>/<name>），再用 log.js 在同一次呼叫 --set 分支=<名稱> --set 狀態=實作中 --set "下一步=做步驟 1" 更新任務檔。`
    );
  }
  lib.allow();
}

if (status === lib.STATUS.APPROVED && !unattendedLow) {
  lib.denyPreToolUse(
    `[doit] 任務 ${task.name} 已批准但狀態還沒改成「實作中」，不得修改專案檔案 ${shown}。` +
    `先用 log.js --set 狀態=實作中 --set "下一步=做步驟 1" 更新任務檔。`
  );
}

// 鎖定與已批准只剩無人看管低風險的例外，照舊放行；實作中、待審查只能改 worktree
if (!inWt && [lib.STATUS.IMPLEMENTING, lib.STATUS.WAIT_REVIEW].includes(status)) {
  lib.denyPreToolUse(
    `[doit] 任務 ${task.name} 的實作要改在它的 worktree，不得修改主目錄的檔案 ${shown}。` +
    `改 worktree 裡的對應路徑：${lib.normalize(path.join(wtAbs, rel))}`
  );
}

lib.allow();
