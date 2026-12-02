#!/usr/bin/env node
'use strict';
// PreToolUse (Edit|Write|MultiEdit|NotebookEdit)
// 硬規則 1：任務計畫未批准並進入「實作中」前，不得修改專案內 .doit/ 以外的檔案。
// 只管擁有未結束任務的 session（nosession 任務對所有 session 生效）；專案外檔案（如 scratchpad）放行。
// 例外：無人看管模式且等級為低（v0.3 預留）。

const path = require('path');
const lib = require('./lib.js');

const input = lib.readStdinJson();
const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
const root = lib.projectRoot(cwd);
if (!root) lib.allow();

const ti = input.tool_input || {};
const filePath = ti.file_path || ti.notebook_path || '';
if (!filePath) lib.allow();
const file = path.resolve(cwd, filePath);
if (lib.isOutsideProject(root, file)) lib.allow();
if (lib.isUnderWfDir(root, file)) lib.allow();

const task = lib.findTask(root, lib.sessionKey(input.session_id));
if (lib.isClosed(task)) lib.allow();

const status = task.fields['狀態'] || '';
const unattendedLow = task.fields['無人看管'] === '是' && task.fields['等級'] === '低';
const shown = lib.normalize(file);

if (!lib.ALL_STATUSES.includes(status)) {
  lib.denyPreToolUse(`[doit] 任務檔 ${task.name} 的「狀態」欄位值「${status}」不合法，請先用 log.js 修正。`);
}

if (lib.LOCKED_STATUSES.includes(status) && !unattendedLow) {
  // 實作到一半停下等使用者：計畫早就批准過，要的是回到停下前的狀態，不是再批准一次
  if (lib.everImplemented(task)) {
    lib.denyPreToolUse(
      `[doit] 任務 ${task.name} 狀態為「${status}」，實作暫停中，不得修改專案檔案 ${shown}。` +
      `使用者回覆後先用 log.js --set 狀態=實作中 --set "下一步=…"（審查修正時是 狀態=待審查）回到停下前的狀態再改。`
    );
  }
  lib.denyPreToolUse(
    `[doit] 任務 ${task.name} 狀態為「${status}」，計畫尚未批准，不得修改專案檔案 ${shown}。` +
    `先取得使用者明確批准，並用 log.js --set 狀態=已批准 --set "下一步=做步驟 1" 更新任務檔。`
  );
}

if (status === lib.STATUS.APPROVED && !unattendedLow) {
  if (task.fields['分支'] === '尚未建立') {
    lib.denyPreToolUse(
      `[doit] 任務 ${task.name} 已批准但還沒開分支，不得修改專案檔案 ${shown}。` +
      `先開分支（git checkout -b <type>/<name>），再用 log.js 在同一次呼叫 --set 分支=<名稱> --set 狀態=實作中 --set "下一步=做步驟 1" 更新任務檔。`
    );
  }
  lib.denyPreToolUse(
    `[doit] 任務 ${task.name} 已批准但狀態還沒改成「實作中」，不得修改專案檔案 ${shown}。` +
    `先用 log.js --set 狀態=實作中 --set "下一步=做步驟 1" 更新任務檔。`
  );
}

lib.allow();
