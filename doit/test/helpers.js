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

// 完成門檻：中風險任務另一次呼叫先設計畫版本，--close 完成同一次帶證據與 reviewer 結論；失敗就記成 FAIL
function closeDone(cwd, session) {
  runLog(['--set', '計畫版本=1'], cwd, session);
  const r = runLog(['--close', '完成', '[紀錄] 門檻通過', '[證據 標準1] 測試通過', '[審查 reviewer @HEAD] 結論：可合併'], cwd, session);
  if (r.code !== 0) check('合格任務 --close 完成', false, r.err);
  return r;
}

// 建一個已 commit 的暫存 repo（mkdtemp 取唯一名稱）
const mkRepo = (prefix) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  git(['init', '-q'], d);
  git(['config', 'user.email', 'test@example.com'], d);
  git(['config', 'user.name', 'test'], d);
  fs.writeFileSync(path.join(d, 'README.md'), '# test\n');
  git(['add', '.'], d);
  git(['commit', '-q', '-m', 'init'], d);
  fs.appendFileSync(path.join(d, '.git', 'info', 'exclude'), `\n${STATE}/\n`);
  return d;
};

const now = new Date();
const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
const tname = (slug) => `${day}-${slug}.md`;
const ptr = (s, d) => path.join(d, STATE, 'sessions', s);
const ptrText = (s, d) => (fs.existsSync(ptr(s, d)) ? fs.readFileSync(ptr(s, d), 'utf8').trim() : null);
const tfile = (slug, d) => path.join(d, STATE, 'tasks', tname(slug));
const fieldOf = (file, k) => (fs.readFileSync(file, 'utf8').match(new RegExp(`^${k}: ?(.*)$`, 'm')) || [])[1];

// 完成門檻案例共用的紀錄行
const GATE = {
  PV: ['--set', '計畫版本=1'],
  EV: '[證據 標準1] 測試通過',
  RV: '[審查 reviewer @HEAD] 結論：可合併',
  NF: '[審查 reviewer @HEAD] 結論：需修正',
  MJ: (s) => `[審查 reviewer] [major] ${s} → 要修`,
  NRR: '[紀錄] 不重審：只新增測試',
};

// 完成門檻案例的暫存 repo（session G）與 gate helper；每次呼叫各自編號任務
function mkGate(prefix) {
  const ga = mkRepo(prefix);
  const gFile = () => path.join(ga, STATE, 'tasks', ptrText('G', ga));
  const gText = () => fs.readFileSync(gFile(), 'utf8');
  let gN = 0;
  const nextSlug = () => `g${++gN}`;
  const gCount = () => gN;
  // 開新任務（newArgs 接在 --new <slug> 後）、依序跑 steps、再跑 closeArgs；ok 時要變成完成，否則 exit 1、訊息含 must、任務檔不變，之後中止
  const gate = (name, newArgs, steps, closeArgs, ok, must = []) => {
    const n = runLog(['--new', nextSlug(), ...newArgs], ga, 'G');
    const st = steps.map((s) => runLog(s, ga, 'G'));
    const before = gText();
    const r = runLog(closeArgs || ['--close', '完成'], ga, 'G');
    const setup = n.code === 0 && st.every((s) => s.code === 0);
    if (ok) check(name, setup && r.code === 0 && fieldOf(gFile(), '狀態') === '完成', n.err + r.err);
    else {
      check(name, setup && r.code === 1 && gText() === before && must.every((s) => r.err.includes(s)), `${n.err}${r.err}缺：${must.filter((s) => !r.err.includes(s)).join('｜')}`);
      runLog(['--close', '中止'], ga, 'G');
    }
    return r;
  };
  return { ga, gFile, gText, gate, nextSlug, gCount };
}

const hasAll = (t, list) => list.every((s) => t.includes(s));
const missing = (t, list) => list.filter((s) => !t.includes(s)).join(' ｜ ');
const textCheck = (name, t, must, mustNot = []) => check(name, hasAll(t, must) && !mustNot.some((s) => t.includes(s)), `缺：${missing(t, must)}；不該有：${mustNot.filter((s) => t.includes(s)).join(' ｜ ')}`);

module.exports = {
  PLUGIN, HOOKS, LOG, STATE,
  check, done, envFor, run, runLog, git, denied, allowed, denyMsg, closeDone,
  mkRepo, day, tname, ptr, ptrText, tfile, fieldOf,
  hasAll, missing, textCheck, GATE, mkGate,
};
