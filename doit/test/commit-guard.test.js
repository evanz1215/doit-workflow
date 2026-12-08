#!/usr/bin/env node
'use strict';
// guard-commit：帶值的全域選項、gh -R、cmd /c 不能繞過；任務未結束時擋廣域還原。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { HOOKS, check, done, run, runLog, denied, allowed, denyMsg, closeDone, mkRepo } = require('./helpers');

const GC = path.join(HOOKS, 'guard-commit.js');
const repo = mkRepo('doit-cguard-');
fs.mkdirSync(path.join(repo, 'src'));
fs.writeFileSync(path.join(repo, 'src', 'a.js'), 'x\n');
const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'doit-cguard-out-'));
const gc = (command) => run(GC, { tool_name: 'Bash', cwd: repo, session_id: 'A', tool_input: { command } }, repo);

runLog(['--new', 'cguard', '--set', '下一步=探索'], repo, 'A');
runLog(['--set', '計畫版本=1', '--set', '批准=v1「照做」', '--set', '狀態=已批准', '--set', '下一步=開分支'], repo, 'A');
runLog(['--set', '分支=feat/cguard'], repo, 'A');
runLog(['--set', '狀態=實作中', '--set', '下一步=做步驟 1'], repo, 'A');

console.log('\n[標準 7] 帶值的全域選項、gh -R、cmd /c 不能繞過');
for (const c of [
  'gh -R o/r pr merge 5', 'gh --repo o/r pr merge 5', 'git --git-dir .git commit -m "feat: x"',
  'git --work-tree . push origin main', 'git --namespace x push origin main',
  'cmd /c "git commit -m feat"', 'cmd /c "git push"', 'CMD.EXE /C "git push"',
]) {
  const r = gc(c);
  check(`實作中：${c} → deny、[doit] 開頭`, denied(r) && denyMsg(r).startsWith('[doit]'), r.out + r.err);
}
for (const c of ['gh -R o/r pr view 5', 'git --git-dir .git status', 'cmd /c "git status"']) {
  const r = gc(c);
  check(`實作中：${c} → 放行`, allowed(r), r.out + r.err);
}

console.log('\n[標準 8] 任務未結束時擋廣域還原');
const wide = [
  'git reset --hard', 'git reset --hard HEAD~1', 'git checkout -- .', 'git checkout .', 'git checkout -- src',
  'git restore .', 'git restore src/', 'git restore -- :/', 'git restore --staged --worktree .',
  'git checkout -f main', 'git switch --discard-changes main', 'git clean -fd', 'git clean -f',
  'git stash', 'git stash push', 'git stash -u', 'bash -c "git reset --hard"',
];
const narrow = [
  'git checkout -- src/a.js', 'git restore src/a.js', 'git restore --staged .', 'git clean -n', 'git clean -fdn',
  'git stash list', 'git stash show', 'git stash push -- src/a.js', 'git checkout -b feat/x', 'git checkout main',
  'git reset --soft HEAD~1',
];
for (const c of wide) {
  const r = gc(c);
  const m = denyMsg(r);
  check(`實作中：${c} → deny，訊息指向逐檔還原`, denied(r) && m.startsWith('[doit]') && m.includes('git checkout -- <檔案>') && m.includes('implementer') && !m.includes('--set 狀態'), r.out + r.err);
}
for (const c of narrow) {
  const r = gc(c);
  check(`實作中：${c} → 放行`, allowed(r), r.out + r.err);
}
const outR = gc(`git -C "${outside}" reset --hard`);
check('實作中：git -C <專案外目錄> reset --hard → 放行', allowed(outR), outR.out + outR.err);

runLog(['--set', '狀態=待使用者', '--set', '下一步=等回答'], repo, 'A');
const waitR = gc('git reset --hard');
check('待使用者：git reset --hard → 仍 deny', denied(waitR), waitR.out + waitR.err);
runLog(['--set', '狀態=實作中', '--set', '下一步=做步驟 1'], repo, 'A');

closeDone(repo, 'A');
for (const c of wide) {
  const r = gc(c);
  check(`任務完成後：${c} → 放行`, allowed(r), r.out + r.err);
}

fs.rmSync(repo, { recursive: true, force: true });
fs.rmSync(outside, { recursive: true, force: true });
done();
