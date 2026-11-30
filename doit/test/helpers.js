'use strict';
// 各測試檔共用：check 與失敗計數、跑 hook／log.js／git、暫存 repo 與任務檔路徑。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const PLUGIN = path.resolve(__dirname, '..');
const HOOKS = path.join(PLUGIN, 'hooks');
const LOG = path.join(PLUGIN, 'tools', 'log.js');
const STATE = '.doit';

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`  ok   ${name}`);
  } else {
    failures++;
    console.log(`  FAIL ${name}${extra ? '\n       ' + extra : ''}`);
  }
}

// 印本檔小結並以失敗數決定 exit code
function done() {
  console.log(failures ? `\n${failures} 個失敗` : '\n全部通過');
  process.exit(failures ? 1 : 0);
}

// 不繼承執行測試的那個 session 的 id：預設移除（落到 nosession），需要時由呼叫端指定
function envFor(session, extra) {
  const env = { ...process.env, ...extra };
  delete env.CLAUDE_CODE_SESSION_ID;
  if (session) env.CLAUDE_CODE_SESSION_ID = session;
  return env;
}

function run(script, stdinObj, cwd, session) {
  const r = spawnSync(process.execPath, [script], {
    input: JSON.stringify(stdinObj),
    cwd,
    encoding: 'utf8',
    env: envFor(session, { CLAUDE_PROJECT_DIR: cwd }),
  });
  let json = null;
  try { json = r.stdout.trim() ? JSON.parse(r.stdout) : null; } catch { /* 非 JSON 輸出 */ }
  return { code: r.status, out: r.stdout, err: r.stderr, json };
}

function runLog(args, cwd, session) {
  const r = spawnSync(process.execPath, [LOG, ...args], { cwd, encoding: 'utf8', env: envFor(session) });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

function git(args, cwd) {
  return spawnSync('git', args, { cwd, encoding: 'utf8' });
}

function denied(r) {
  return r.json && r.json.hookSpecificOutput && r.json.hookSpecificOutput.permissionDecision === 'deny';
}
function allowed(r) {
  return r.code === 0 && !denied(r) && !(r.json && r.json.decision === 'block');
}
const denyMsg = (r) => ((r.json || {}).hookSpecificOutput || {}).permissionDecisionReason || '';

// 既有案例都在測「每個任務一個 worktree」：設定 worktree=always（預設 off 另在 [18] 測）
function wtAlways(d) {
  fs.mkdirSync(path.join(d, STATE), { recursive: true });
  fs.writeFileSync(path.join(d, STATE, 'config.json'), '{"worktree":"always"}');
  fs.appendFileSync(path.join(d, '.git', 'info', 'exclude'), `\n${STATE}/\n`);
}

// 完成門檻：中風險任務另一次呼叫先設計畫版本，--close 完成同一次帶證據與 reviewer 結論；失敗就記成 FAIL
function closeDone(cwd, session) {
  runLog(['--set', '計畫版本=1'], cwd, session);
  const r = runLog(['--close', '完成', '[紀錄] 門檻通過', '[證據 標準1] 測試通過', '[審查 reviewer @abc1234] 結論：可合併'], cwd, session);
  if (r.code !== 0) check('合格任務 --close 完成', false, r.err);
  return r;
}

// 建一個已 commit、worktree=always 的暫存 repo（mkdtemp 取唯一名稱）
const mkRepo = (prefix) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  git(['init', '-q'], d);
  git(['config', 'user.email', 'test@example.com'], d);
  git(['config', 'user.name', 'test'], d);
  fs.writeFileSync(path.join(d, 'README.md'), '# test\n');
  git(['add', '.'], d);
  git(['commit', '-q', '-m', 'init'], d);
  wtAlways(d);
  return d;
};

const now = new Date();
const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
const tname = (slug) => `${day}-${slug}.md`;
const ptr = (s, d) => path.join(d, STATE, 'sessions', s);
const ptrText = (s, d) => (fs.existsSync(ptr(s, d)) ? fs.readFileSync(ptr(s, d), 'utf8').trim() : null);
const tfile = (slug, d) => path.join(d, STATE, 'tasks', tname(slug));
const fieldOf = (file, k) => (fs.readFileSync(file, 'utf8').match(new RegExp(`^${k}: ?(.*)$`, 'm')) || [])[1];
const wt = (slug, d) => path.join(d, STATE, 'worktrees', `${day}-${slug}`);

// 文字檢查：must 全部出現、mustNot 都不出現
const hasAll = (t, list) => list.every((s) => t.includes(s));
const missing = (t, list) => list.filter((s) => !t.includes(s)).join(' ｜ ');
const textCheck = (name, t, must, mustNot = []) => check(name, hasAll(t, must) && !mustNot.some((s) => t.includes(s)), `缺：${missing(t, must)}；不該有：${mustNot.filter((s) => t.includes(s)).join(' ｜ ')}`);

module.exports = {
  PLUGIN, HOOKS, LOG, STATE,
  check, done, envFor, run, runLog, git, denied, allowed, denyMsg, wtAlways, closeDone,
  mkRepo, day, tname, ptr, ptrText, tfile, fieldOf, wt,
  hasAll, missing, textCheck,
};
