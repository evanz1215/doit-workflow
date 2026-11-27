#!/usr/bin/env node
'use strict';
// PostToolUse (Bash|PowerShell)
// 硬規則 1 的補強：guard-edit 只管 Edit/Write，用 Bash 寫檔（sed -i、> 重導向、腳本）擋不到。
// 只看這個 session 的任務，檢查任務的 worktree（主目錄可能有使用者自己的變更，不檢查）：
// 已批准、或鎖定狀態且還沒進過「實作中」時，worktree 不該有任何專案檔變更；
// 指令跑完後若 git status 不乾淨，把 block 訊息送回模型：確定是自己造成的才記錯並還原已追蹤檔，
// 分不出來源或可能是使用者改的就不記錯、不還原，列出變更問使用者。
// 進過「實作中」又回到鎖定狀態（例如待使用者）刻意不檢查：那時的變更是實作產物。
// 舊格式任務（沒有 worktree 欄）檢查主目錄，條件是鎖定或已批准且分支尚未建立。
// 例外：無人看管模式且等級為低（同 guard-edit）。

const path = require('path');
const { spawnSync } = require('child_process');
const lib = require('./lib.js');

const input = lib.readStdinJson();
const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
const root = lib.mainRoot(cwd);
const task = lib.findTask(root, lib.sessionKey(input.session_id));
if (lib.isClosed(task)) lib.allow();

const status = task.fields['狀態'] || '';
const approved = status === lib.STATUS.APPROVED;
const locked = lib.LOCKED_STATUSES.includes(status);
const wtAbs = lib.worktreeOf(root, task);
const notStarted = wtAbs ? approved || (locked && !lib.everImplemented(task)) : (locked || approved) && task.fields['分支'] === '尚未建立';
if (!notStarted) lib.allow();
if (task.fields['無人看管'] === '是' && task.fields['等級'] === '低') lib.allow();

const r = spawnSync('git', ['--no-optional-locks', '-c', 'core.quotepath=false', 'status', '--porcelain'], { cwd: wtAbs || root, encoding: 'utf8' });
if (r.error || r.status !== 0) lib.allow();

const dirty = r.stdout.split(/\r?\n/).filter((l) => {
  if (!l.trim()) return false;
  const p = l.slice(3).replace(/^"/, '');
  return !(p === lib.WF_DIR || p.startsWith(lib.WF_DIR + '/'));
});
if (!dirty.length) lib.allow();

const MAX = 20;
const listed = dirty.slice(0, MAX).join('\n') + (dirty.length > MAX ? `\n…（另有 ${dirty.length - MAX} 行）` : '');
const logJs = lib.normalize(path.join(process.env.CLAUDE_PLUGIN_ROOT || path.resolve(__dirname, '..'), 'tools', 'log.js'));
lib.blockStop(
  `[doit] 任務 ${task.name} 狀態為「${status}」，${!approved ? '計畫還沒批准' : wtAbs ? '已批准但狀態還沒改成「實作中」' : '已批准但還沒開分支'}、實作還沒開始，` +
  `${wtAbs ? `任務的 worktree（${lib.normalize(wtAbs)}）` : '工作目錄'}不該有專案檔變更，但 git status 有：\n${listed}\n` +
  `確定是這個 session 剛跑的指令造成的：先用 node "${logJs}" "[錯誤 來源：agent 分類：流程] <哪個指令改了什麼>" 記一行，` +
  `只還原這個 session 自己用工具寫出的已追蹤檔案（例如 git checkout -- <檔>）；未追蹤的檔案列出來問使用者，不要刪。` +
  `是安裝依賴或基準測試留下的產物（例如 node_modules、build 輸出）：不記錯誤、不還原，列給使用者決定加進 .gitignore 或 .git/info/exclude。` +
  `分不出是誰改的、或可能是使用者自己改的：不記錯誤、不還原，列出變更停下問使用者。`
);
