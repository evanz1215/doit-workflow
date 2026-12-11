#!/usr/bin/env node
'use strict';
// guard-commit：帶值的全域選項、gh -R、cmd /c 不能繞過；任務未結束時擋廣域還原；合併任務的白名單合併與合併中擋 wip commit。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { HOOKS, check, done, run, runLog, git, denied, allowed, denyMsg, closeDone, mkRepo } = require('./helpers');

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

// 建好 x 分支與目前分支對 c.txt 各改一版的 repo；conflict 為真時直接做出衝突合併（留下 MERGE_HEAD）
function mergeRepo(prefix, conflict) {
  const d = mkRepo(prefix);
  const commit = (text, msg) => {
    fs.writeFileSync(path.join(d, 'c.txt'), text);
    git(['add', 'c.txt'], d);
    git(['commit', '-q', '-m', msg], d);
  };
  commit('base\n', 'base');
  git(['checkout', '-q', '-b', 'x'], d);
  commit('theirs\n', 'theirs');
  git(['checkout', '-q', '-'], d);
  commit('ours\n', 'ours');
  if (conflict) git(['merge', 'x'], d);
  return d;
}
const hasMergeHead = (d) => git(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], d).status === 0;

const mrepo = mergeRepo('doit-cguard-m-', false);
const mg = (command) => run(GC, { tool_name: 'Bash', cwd: mrepo, session_id: 'M', tool_input: { command } }, mrepo);
const SAFE = 'git merge --no-commit --no-ff develop';

console.log('\n[標準 4] 合併任務批准前擋 git merge --no-commit --no-ff');
runLog(['--new', 'cguard-merge', '--set', '類型=merge', '--set', '等級=中', '--set', '下一步=探索'], mrepo, 'M');
const lockedMsgOk = (r) => denied(r) && denyMsg(r).startsWith('[doit]') && denyMsg(r).includes('計畫批准、狀態為實作中後') && !denyMsg(r).includes('--set 狀態');
let lr = mg(SAFE);
check('探索中：git merge --no-commit --no-ff develop → deny、指向批准後', lockedMsgOk(lr), lr.out + lr.err);
runLog(['--set', '狀態=待使用者', '--set', '下一步=等回答'], mrepo, 'M');
lr = mg(SAFE);
check('待使用者：git merge --no-commit --no-ff develop → deny、指向批准後', lockedMsgOk(lr), lr.out + lr.err);
runLog(['--set', '計畫版本=1', '--set', '狀態=待批准', '--set', '下一步=等批准'], mrepo, 'M');
lr = mg(SAFE);
check('待批准：git merge --no-commit --no-ff develop → deny、指向批准後', lockedMsgOk(lr), lr.out + lr.err);

runLog(['--set', '批准=v1「照做」', '--set', '狀態=已批准', '--set', '下一步=開分支'], mrepo, 'M');
runLog(['--set', '狀態=實作中', '--set', '下一步=做步驟 1'], mrepo, 'M');

console.log('\n[標準 1] 合併任務實作中放行白名單合併');
for (const c of [SAFE, 'git merge --no-ff --no-commit origin/develop']) {
  const r = mg(c);
  check(`類型=merge 實作中：${c} → 放行`, allowed(r), r.out + r.err);
}

console.log('\n[標準 2] 合併任務實作中其他 merge 形式仍擋');
for (const c of [
  'git merge develop', 'git merge --no-commit develop', 'git merge --no-ff develop',
  'git merge --no-commit --no-ff -X theirs develop', 'git merge --no-commit --no-ff -s ours develop',
  'git merge --no-commit --no-ff --strategy=ours develop', 'git merge --squash --no-commit --no-ff x',
  'git merge --no-commit --no-ff a b', 'git merge --continue', 'git merge --abort', 'bash -c "git merge x"',
]) {
  const r = mg(c);
  check(`類型=merge 實作中：${c} → deny`, denied(r) && denyMsg(r).startsWith('[doit]'), r.out + r.err);
}

console.log('\n[標準 5] 合併與 wip commit 一次送出被擋');
const combo = mg('git merge --no-commit --no-ff x && git commit -m "wip: x"');
check('git merge --no-commit --no-ff x && git commit -m "wip: x" → deny', denied(combo) && denyMsg(combo).startsWith('[doit]'), combo.out + combo.err);

console.log('\n[標準 3] 非合併任務、低風險合併任務都擋');
runLog(['--set', '等級=低'], mrepo, 'M');
const lowR = mg(SAFE);
check('類型=merge 等級=低 實作中：git merge --no-commit --no-ff develop → deny', denied(lowR), lowR.out + lowR.err);
runLog(['--set', '等級=中', '--set', '類型=feat'], mrepo, 'M');
const featR = mg(SAFE);
check('類型=feat 實作中：git merge --no-commit --no-ff develop → deny', denied(featR), featR.out + featR.err);
runLog(['--set', '類型=merge'], mrepo, 'M');

console.log('\n[標準 6] 合併進行中擋 wip commit');
git(['merge', 'x'], mrepo);
check('前提：衝突合併後有 MERGE_HEAD', hasMergeHead(mrepo));
const wipR = mg('git commit -m "wip: 步驟 1"');
const wm = denyMsg(wipR);
check('合併進行中：git commit -m "wip: 步驟 1" → deny，含「合併進行中」「不做 wip commit」', denied(wipR) && wm.startsWith('[doit]') && wm.includes('合併進行中') && wm.includes('不做 wip commit') && !wm.includes('--set 狀態'), wipR.out + wipR.err);
git(['merge', '--abort'], mrepo);
check('前提：merge --abort 後沒有 MERGE_HEAD', !hasMergeHead(mrepo));
const wipOk = mg('git commit -m "wip: 步驟 1"');
check('沒有 MERGE_HEAD：git commit -m "wip: 步驟 1" → 放行', allowed(wipOk), wipOk.out + wipOk.err);
git(['merge', 'x'], mrepo);
closeDone(mrepo, 'M');
check('前提：任務完成時仍有 MERGE_HEAD', hasMergeHead(mrepo));
const mc = mg('git commit -m "Merge branch \'x\'"');
check('任務完成後合併進行中：git commit -m "Merge branch \'x\'" → 放行', allowed(mc), mc.out + mc.err);

console.log('\n[標準 7] 沒有任務的 repo 合併進行中照舊放行');
const nrepo = mergeRepo('doit-cguard-n-', true);
check('前提：無任務 repo 有 MERGE_HEAD', hasMergeHead(nrepo));
const nr = run(GC, { tool_name: 'Bash', cwd: nrepo, session_id: 'N', tool_input: { command: 'git commit -m "wip: x"' } }, nrepo);
check('無任務：git commit -m "wip: x" → 放行', allowed(nr), nr.out + nr.err);
check('無任務：沒有建立 .doit/', !fs.existsSync(path.join(nrepo, '.doit')));

fs.rmSync(mrepo, { recursive: true, force: true });
fs.rmSync(nrepo, { recursive: true, force: true });
done();
