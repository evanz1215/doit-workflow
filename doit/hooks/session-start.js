#!/usr/bin/env node
'use strict';
// SessionStart：列出所有未結束的任務（各 session 的與舊格式的），讓 agent 知道可以 /doit:resume。

const lib = require('./lib.js');

const input = lib.readStdinJson();
const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
const root = lib.mainRoot(cwd);
if (!root) lib.allow();

const tasks = lib.listOpenTasks(root);
const legacy = lib.readLegacy(root);
if (!lib.isClosed(legacy)) tasks.push({ name: legacy.name, status: legacy.fields['狀態'], worktree: legacy.fields['worktree'] || '', legacy: true });
// 接手中斷時兩個指標會指向同一個任務，只列一次（Map 留最後一筆，也就是 ACTIVE 那筆）
const unique = [...new Map(tasks.map((t) => [t.name, t])).values()];
if (!unique.length) lib.allow();

lib.sessionContext(
  `[doit] 這個專案有未完成的工作流任務：\n` +
  unique.map((t) => `- ${t.name}：狀態「${t.status || '?'}」，worktree「${t.worktree || (t.legacy ? '無（舊格式，在主目錄）' : '無（在主目錄）')}」\n`).join('') +
  `使用者輸入 /doit:resume 時依任務檔接續（別的 session 的任務要先接手），/doit:status 看狀態。`
);
