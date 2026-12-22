'use strict';
// 審查修正前快照與差異核對：
// 儲存在 .doit/rev-snapshots/<task-stem>/（與 guard-dirty 的 .doit/snapshots/ 隔離，不被 24h 清理誤刪）。
// 使用 SHA-1 雜湊比對已追蹤與未追蹤檔，徹底消除 commit=off 未追蹤檔盲點與多批派工核對衝突。

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const lib = require('../hooks/lib.js');

const REV_SNAP_DIR = 'rev-snapshots';
const MAX_BACKUP_BYTES = 1024 * 1024;
const LABEL_RE = /^[a-z0-9_-]{1,40}$/i;

function gitOut(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.error || r.status !== 0) return null;
  return r.stdout;
}

function gitStatusList(dir) {
  const out = gitOut(['--no-optional-locks', 'status', '--porcelain', '-z', '--untracked-files=all'], dir);
  if (out === null) return null;
  const parts = out.split('\0');
  const list = [];
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (!e) continue;
    const code = e.slice(0, 2);
    const file = lib.normalize(e.slice(3));
    if (code[0] === 'R' || code[0] === 'C') i++;
    if (file === lib.WF_DIR || file.startsWith(lib.WF_DIR + '/')) continue;
    list.push({ code, file });
  }
  return list;
}

// 保守判斷測試檔：只有明確位於測試目錄或 *.test.* / *.spec.* 才算測試檔，其餘一律算非測試檔（需重審）
function isTestFile(rel) {
  const p = lib.normalize(rel);
  return /(^|\/)(test|tests|__tests__|spec|specs)\//i.test(p) || /\.(test|spec)\.[^/]+$/i.test(p);
}

function snapDirOf(root, task) {
  const stem = path.basename(task.name, '.md');
  return path.join(lib.wfDir(root), REV_SNAP_DIR, stem);
}

function listSnapshots(root, task) {
  const dir = snapDirOf(root, task);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const p = path.join(dir, f);
      const st = fs.statSync(p);
      return { label: f.slice(0, -5), file: p, mtimeMs: st.mtimeMs };
    })
    .sort((a, b) => a.mtimeMs - b.mtimeMs || a.label.localeCompare(b.label));
}

function nextAutoLabel(root, task) {
  const existing = new Set(listSnapshots(root, task).map((s) => s.label));
  for (let n = 1; ; n++) {
    const cand = `r${n}`;
    if (!existing.has(cand)) return cand;
  }
}

function createSnapshot(root, task, labelOpt, note) {
  const taskDir = root;
  const label = labelOpt ? String(labelOpt).trim() : nextAutoLabel(root, task);
  if (!LABEL_RE.test(label)) throw new Error(`快照標籤不合法「${label}」（僅限英數字、底線、連字號，1–40 字元）`);

  const dir = snapDirOf(root, task);
  const snapPath = path.join(dir, `${label}.json`);
  if (fs.existsSync(snapPath)) throw new Error(`快照 ${label} 已存在，請換一個名稱或省略讓工具自動編號`);

  const list = gitStatusList(taskDir);
  if (!list) throw new Error(`無法在 ${lib.normalize(taskDir)} 執行 git status`);

  const files = {};
  const untrackedBackedUp = [];
  const backupRoot = path.join(dir, `${label}.untracked`);

  for (const { code, file } of list) {
    const abs = path.join(taskDir, file);
    files[file] = { code, sig: lib.fileSig(abs) };
    if (code === '??') {
      try {
        const st = fs.statSync(abs);
        if (st.isFile() && st.size <= MAX_BACKUP_BYTES) {
          const dst = path.join(backupRoot, file);
          fs.mkdirSync(path.dirname(dst), { recursive: true });
          fs.copyFileSync(abs, dst);
          untrackedBackedUp.push(file);
        }
      } catch { /* 略過無法讀取的檔案，仍以 sig 記錄 */ }
    }
  }

  const headSha = (gitOut(['rev-parse', 'HEAD'], taskDir) || '').trim();
  if (!headSha) throw new Error(`無法取得 HEAD SHA（${lib.normalize(taskDir)}）`);
  const stashSha = (gitOut(['stash', 'create'], taskDir) || '').trim();
  const gitRef = stashSha || headSha;

  lib.writeJson(snapPath, {
    label,
    createdAt: lib.nowStamp(),
    headSha,
    gitRef,
    // --resume-check 用來確認快照就是上次派工審查的內容，才能當重審基準
    tree: treeId(root),
    files,
    untrackedBackedUp,
  });

  const cleanNote = String(note || '審查修正前').replace(/[\r\n]+/g, ' ').trim();
  return {
    label,
    gitRef,
    shortRef: gitRef.slice(0, 7),
    taskDir: lib.normalize(taskDir),
    dirtyCount: list.length,
    untrackedCount: untrackedBackedUp.length,
    logLine: `[紀錄] 修正前快照 ${label}（${gitRef.slice(0, 7)}）：${cleanNote}`,
  };
}

function gitBlob(cwd, spec) {
  const r = spawnSync('git', ['cat-file', '-p', spec], { cwd });
  return r.error || r.status !== 0 ? null : r.stdout;
}

// 只有確定「只附加在檔尾」的測試檔才算純新增：中段插 return; 或 .skip 也會弱化測試。
// 任何拿不準的情況（binary、比對基準不在、解析不到）都要重審；刪檔與改名由呼叫端先擋
function isPureAdd(cwd, file, isNew, readOld, diffArgs) {
  if (!isTestFile(file)) return false;
  if (isNew) return true;
  let oldBuf;
  try { oldBuf = readOld(); } catch { return false; }
  if (!oldBuf) return false;
  const r = spawnSync('git', ['diff', '--no-color', '--no-ext-diff', '-U0', ...diffArgs], { cwd, encoding: 'utf8' });
  // --no-index 有差異時 exit 1
  if (r.error || (r.status !== 0 && r.status !== 1)) return false;
  let oldLines = oldBuf.filter((b) => b === 0x0a).length;
  if (oldBuf.length && oldBuf[oldBuf.length - 1] !== 0x0a) oldLines++;
  const hunks = [...r.stdout.matchAll(/^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/gm)];
  return hunks.length > 0 && hunks.every((h) => h[2] === '0' && Number(h[1]) >= oldLines);
}

// 兩個 tree（派工當下與目前）之間的變更與其中要重審的檔；tree 物件不在（例如被 git gc 清掉）回 null
function treeChanges(root, from, to) {
  // --no-renames：改名拆成刪除加新增，舊路徑的刪除才看得到
  const out = gitOut(['diff', '--no-renames', '--name-status', '-z', `${from}^{tree}`, `${to}^{tree}`], root);
  if (out === null) return null;
  const parts = out.split('\0');
  const changed = [], reReviewFiles = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [code, f] = [parts[i], parts[i + 1]];
    changed.push(f);
    const pure = code !== 'D' && isPureAdd(root, f, code === 'A', () => gitBlob(root, `${from}:${f}`), [from, to, '--', `:(top,literal)${f}`]);
    if (!pure) reReviewFiles.push(f);
  }
  return { changed, reReviewFiles };
}

function diffSince(root, task, labelOpt) {
  const taskDir = root;
  const dir = snapDirOf(root, task);
  let label = labelOpt ? String(labelOpt).trim() : '';
  if (!label) {
    const all = listSnapshots(root, task);
    if (!all.length) throw new Error('這個任務還沒有任何修正前快照（請先跑 log.js --snapshot）');
    label = all[all.length - 1].label;
  }
  const snapPath = path.join(dir, `${label}.json`);
  const snap = lib.readJson(snapPath);
  if (!snap || typeof snap !== 'object' || !snap.files) {
    throw new Error(`找不到或無法讀取快照 ${label}`);
  }

  const list = gitStatusList(taskDir);
  if (!list) throw new Error(`無法在 ${lib.normalize(taskDir)} 執行 git status`);

  const cur = new Map();
  for (const { code, file } of list) {
    cur.set(file, { code, sig: lib.fileSig(path.join(taskDir, file)) });
  }

  const added = [];
  const modified = [];
  const deleted = [];
  const untrackedChanged = [];

  for (const f of new Set([...Object.keys(snap.files), ...cur.keys()])) {
    const prev = snap.files[f];
    const b = prev ? prev.sig : 'clean';
    const curEntry = cur.get(f);
    const a = curEntry ? curEntry.sig : 'clean';
    if (a === b) continue;
    const isDel = (curEntry && (a === 'missing' || curEntry.code.includes('D'))) || (!curEntry && prev && prev.code === '??');
    const isNew = !prev && curEntry && (curEntry.code === '??' || curEntry.code[0] === 'A');
    if (isDel) {
      deleted.push(f);
    } else if (isNew) {
      added.push(f);
      if (curEntry.code === '??') untrackedChanged.push(f);
    } else {
      modified.push(f);
      if (curEntry && curEntry.code === '??') untrackedChanged.push(f);
    }
  }

  added.sort();
  modified.sort();
  deleted.sort();
  untrackedChanged.sort();
  const changed = [...added, ...modified, ...deleted].sort();

  const gitRefValid = spawnSync('git', ['cat-file', '-e', `${snap.gitRef}^{commit}`], { cwd: taskDir }).status === 0;
  const backupRoot = path.join(dir, `${label}.untracked`);
  const pureAdd = (f) => {
    if (deleted.includes(f)) return false;
    const c = cur.get(f);
    if (!added.includes(f) && c && /[RC]/.test(c.code)) return false;
    const prev = snap.files[f];
    if (prev && prev.code === '??') {
      const bPath = path.join(backupRoot, f);
      return isPureAdd(taskDir, f, false, () => fs.readFileSync(bPath), ['--no-index', '--', bPath, path.join(taskDir, f)]);
    }
    return isPureAdd(taskDir, f, added.includes(f), () => gitBlob(taskDir, `${snap.gitRef}:${f}`), [snap.gitRef, '--', f]);
  };
  const reReviewFiles = changed.filter((f) => !pureAdd(f));
  const needReReview = reReviewFiles.length > 0;
  const baseSha = task.fields['起始SHA'] || 'HEAD';
  const normDir = lib.normalize(taskDir);
  const diffCmd = gitRefValid
    ? `git -C "${normDir}" diff ${snap.gitRef}`
    : `git -C "${normDir}" diff ${baseSha}`;

  const untrackedDiffs = untrackedChanged.map((f) => {
    const bPath = path.join(backupRoot, f);
    const cPath = path.join(taskDir, f);
    if (fs.existsSync(bPath) && fs.existsSync(cPath)) {
      return { file: f, kind: 'modified-untracked', cmd: `git diff --no-index -- "${lib.normalize(bPath)}" "${lib.normalize(cPath)}"` };
    }
    return { file: f, kind: 'new-untracked', cmd: null };
  });

  return {
    label,
    snap,
    taskDir: normDir,
    added,
    modified,
    deleted,
    changed,
    untrackedChanged,
    reReviewFiles,
    needReReview,
    gitRefValid,
    diffCmd,
    untrackedDiffs,
  };
}

// 目前工作樹內容（不含 .doit、照 .gitignore）的 tree SHA；用暫存 index 算，不動真正的 index 與工作樹。
// 同內容不論有沒有 commit 都同值；算不出回 null，git 的 stderr 推進 errs
// git < 2.31 不認得 --path-format 時不會失敗，而是把旗標原樣印在第一行；相對路徑以工作目錄解析
function gitPathFromRevParse(out, root) {
  const first = out === null ? '' : out.split('\n')[0].trim();
  if (!first || first.startsWith('--')) return null;
  return path.resolve(root, first);
}

function treeId(root, errs = []) {
  const idx = gitPathFromRevParse(gitOut(['rev-parse', '--path-format=absolute', '--git-path', 'index'], root), root)
    || gitPathFromRevParse(gitOut(['rev-parse', '--git-path', 'index'], root), root);
  if (!idx) { errs.push('git rev-parse --git-path index 失敗'); return null; }
  const tmp = path.join(os.tmpdir(), `doit-index-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
  try {
    if (fs.existsSync(idx)) fs.copyFileSync(idx, tmp);
    const env = { ...process.env, GIT_INDEX_FILE: tmp };
    const run = (args) => {
      const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', env });
      if (!r.error && r.status === 0) return r.stdout;
      errs.push(`git ${args[0]}：${String(r.stderr || (r.error && r.error.message) || '').trim()}`);
      return null;
    };
    // 不用 :(exclude).doit：.doit 已被忽略時 git add 會因 pathspec 指到被忽略的路徑而 exit 1
    if (run(['add', '-A', '--', '.']) === null) return null;
    if (run(['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', lib.WF_DIR]) === null) return null;
    const tree = run(['write-tree']);
    return tree && tree.trim() ? tree.trim() : null;
  } catch (e) {
    errs.push(e.message);
    return null;
  } finally {
    try { fs.rmSync(tmp, { force: true }); } catch { /* 暫存檔刪不掉不影響結果 */ }
  }
}

function checkAllowed(changed, allowList) {
  const allowed = new Set(allowList.map((f) => lib.normalize(f).replace(/^\.\//, '').trim()).filter(Boolean));
  const outOfScope = changed.filter((f) => !allowed.has(lib.normalize(f).replace(/^\.\//, '')));
  return { ok: outOfScope.length === 0, outOfScope };
}

module.exports = {
  REV_SNAP_DIR,
  gitStatusList,
  isTestFile,
  snapDirOf,
  listSnapshots,
  createSnapshot,
  diffSince,
  treeChanges,
  treeId,
  gitPathFromRevParse,
  checkAllowed,
};
