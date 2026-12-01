#!/usr/bin/env node
'use strict';
// PreToolUse／PostToolUse／PostToolUseFailure (Bash|PowerShell)
// 硬規則 1 的補強：guard-edit 只管 Edit/Write，用 Bash 寫檔（sed -i、> 重導向、腳本）擋不到。
// 只看這個 session 的任務、只在實作還沒開始時檢查任務目錄（有 worktree 看 worktree，沒有看主目錄）：
// Pre 對 git status 列出的檔拍快照（.doit/snapshots/<session>/<tool_use_id>.json），Post 再拍一次，
// 只有這個指令執行期間有變化的檔才算數，記進未解決清單（pending.json）；清單不空就擋，
// 檔案回到改動前的狀態或使用者確認後跑 log.js --dirty-ok 才清空。
// 沒有快照可比（快照壞掉、tool_use_id 不合法、跑過背景指令、檔案太多）時退回看整個目錄。
// 進過「實作中」又回到鎖定狀態刻意不檢查：那時的變更是實作產物；離開「實作還沒開始」時清單與背景旗標清掉。
// 沒有 worktree 的任務（worktree 欄空白）條件是鎖定或已批准且分支尚未建立。
// 例外：無人看管模式且等級為低（同 guard-edit）。

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const lib = require('./lib.js');

const MAX_FILES = 2000;
const DAY_MS = 24 * 3600 * 1000;
// 指標檔的修改時間與事件的 duration_ms 之間的誤差
const SLACK_MS = 2000;
const MAX_LISTED = 20;

const quiet = (f) => { try { return f(); } catch { return undefined; } };
const isDir = (p) => !!quiet(() => fs.statSync(p).isDirectory());
const isFile = (p) => !!quiet(() => fs.statSync(p).isFile());

const input = lib.readStdinJson();
const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
const root = lib.mainRoot(cwd);
if (!root) lib.allow();
const key = lib.sessionKey(input.session_id);
const sDir = lib.snapDir(root, key);
const id = String(input.tool_use_id || '');
const idOk = /^[\w-]{1,200}$/.test(id);
const snapPath = idOk ? path.join(sDir, `${id}.json`) : '';
const pendPath = path.join(sDir, lib.PENDING_FILE);
const bgPath = path.join(sDir, 'background');

// 這個 session 的任務在「實作還沒開始」的狀態時回檢查資訊，否則回 null
function tracked() {
  const task = lib.findTask(root, key);
  if (lib.isClosed(task)) return null;
  const status = task.fields['狀態'] || '';
  const approved = status === lib.STATUS.APPROVED;
  const locked = lib.LOCKED_STATUSES.includes(status);
  const wtAbs = lib.worktreeOf(root, task);
  const notStarted = wtAbs ? approved || (locked && !lib.everImplemented(task)) : (locked || approved) && task.fields['分支'] === '尚未建立';
  if (!notStarted) return null;
  if (task.fields['無人看管'] === '是' && task.fields['等級'] === '低') return null;
  return { task, status, approved, wtAbs, dir: wtAbs || root };
}

function clearState() {
  quiet(() => fs.rmSync(pendPath, { recursive: true, force: true }));
  quiet(() => fs.rmSync(bgPath, { recursive: true, force: true }));
  quiet(() => fs.rmdirSync(sDir));
}

// 回 [{ code, file }]（不含 .doit/ 下的檔）；git 失敗回 null
function gitStatus(dir) {
  const r = spawnSync('git', ['--no-optional-locks', 'status', '--porcelain', '-z', '--untracked-files=all'], { cwd: dir, encoding: 'utf8' });
  if (r.error || r.status !== 0) return null;
  const parts = r.stdout.split('\0');
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (!e) continue;
    const code = e.slice(0, 2);
    const file = e.slice(3);
    // 改名與複製的下一段是原路徑
    if (code[0] === 'R' || code[0] === 'C') i++;
    if (file === lib.WF_DIR || file.startsWith(lib.WF_DIR + '/')) continue;
    out.push({ code, file });
  }
  return out;
}

// 刪掉超過 24 小時的快照檔與標記檔、空的 session 目錄；pending.json 不因時間刪
function cleanup() {
  const top = path.join(lib.wfDir(root), lib.SNAP_DIR);
  if (!isDir(top)) return;
  for (const s of fs.readdirSync(top)) {
    const d = path.join(top, s);
    if (!isDir(d)) continue;
    for (const f of quiet(() => fs.readdirSync(d)) || []) {
      if (f === lib.PENDING_FILE) continue;
      const p = path.join(d, f);
      quiet(() => { const st = fs.statSync(p); if (st.isFile() && Date.now() - st.mtimeMs > DAY_MS) fs.rmSync(p); });
    }
    quiet(() => fs.rmdirSync(d));
  }
}

function pre() {
  quiet(cleanup);
  const t = tracked();
  if (!t) { clearState(); return; }
  if (input.tool_input && input.tool_input.run_in_background === true) { lib.writeJson(bgPath, { since: Date.now() }); return; }
  if (!idOk || fs.existsSync(bgPath)) return;
  const list = gitStatus(t.dir);
  if (!list) return;
  const snap = list.length > MAX_FILES ? { over: list.length }
    : { files: Object.fromEntries(list.map((e) => [e.file, { code: e.code, sig: lib.fileSig(path.join(t.dir, e.file)) }])) };
  lib.writeJson(snapPath, snap);
}

// 這個 session 的指標檔在這個指令執行期間才寫入：任務是這個指令（--new、--claim）建立或接手的
function justCreated() {
  const ms = Number(input.duration_ms);
  if (!Number.isFinite(ms) || ms < 0) return false;
  const st = quiet(() => fs.statSync(path.join(lib.wfDir(root), lib.SESSIONS_DIR, key)));
  return !!st && st.isFile() && st.mtimeMs >= Date.now() - ms - SLACK_MS;
}

const validEntry = (p) => p && typeof p.file === 'string' && typeof p.before === 'string';
const validSnap = (s) => s && typeof s.files === 'object' && s.files !== null && !Array.isArray(s.files) &&
  Object.values(s.files).every((v) => v && typeof v.sig === 'string');

function post() {
  const snap = idOk ? lib.readJson(snapPath) : undefined;
  if (idOk) quiet(() => { if (isFile(snapPath)) fs.rmSync(snapPath); });
  const t = tracked();
  if (!t) { clearState(); lib.allow(); }
  const list = gitStatus(t.dir);
  if (!list) lib.allow();
  const cur = new Map(list.map((e) => [e.file, e.code]));
  const sigs = new Map();
  const curSig = (f) => {
    if (!cur.has(f)) return 'clean';
    if (!sigs.has(f)) sigs.set(f, lib.fileSig(path.join(t.dir, f)));
    return sigs.get(f);
  };

  let fallback = '';
  // 決定 block 訊息給哪種解除方式：pending／bg 可用 --dirty-ok 清，over 要 gitignore，其餘只擋這一次
  let kind = '';
  let pending = lib.readJson(pendPath);
  if (pending === undefined) pending = [];
  else if (!Array.isArray(pending) || !pending.every(validEntry)) { pending = []; fallback = '未解決清單 pending.json 壞掉'; kind = 'pending'; }
  // 已回到改動前的狀態：移出清單，這一輪也不再把它算成新的變更
  const restored = new Set(pending.filter((p) => curSig(p.file) === p.before).map((p) => p.file));
  let changed = restored.size > 0;
  pending = pending.filter((p) => !restored.has(p.file));

  if (!fallback) {
    if (!idOk) fallback = 'tool_use_id 不合法';
    else if (fs.existsSync(bgPath)) { fallback = '這個 session 跑過背景指令，背景程序可能在指令結束後才寫檔'; kind = 'bg'; }
    else if (snap === undefined) { if (!justCreated()) fallback = '找不到這個指令執行前的快照'; }
    else if (snap && Number.isInteger(snap.over)) { kind = 'over'; fallback = `指令執行前任務目錄有 ${snap.over} 個有變更的檔，超過 ${MAX_FILES} 個不拍快照；多半是依賴或建置產物沒被 gitignore，加進 .gitignore 或 .git/info/exclude 就能恢復逐指令比對`; }
    else if (!validSnap(snap)) fallback = '快照檔壞掉';
    else {
      const before = snap.files;
      for (const f of new Set([...Object.keys(before), ...cur.keys()])) {
        if (restored.has(f)) continue;
        const b = before[f] ? before[f].sig : 'clean';
        const a = curSig(f);
        if (a === b) continue;
        const old = pending.find((p) => p.file === f);
        if (old) old.after = a;
        else pending.push({ file: f, before: b, after: a, orig: before[f] ? 'dirty' : cur.get(f) === '??' ? 'new' : 'clean' });
        changed = true;
      }
    }
  }
  // shortcut: 讀出、改完再整份寫回沒有鎖，同一個 session 平行跑兩個指令時後寫的會蓋掉先寫的，平行 Bash 常見到漏報時改成加鎖或逐檔 append
  if (changed) quiet(() => (pending.length ? lib.writeJson(pendPath, pending) : fs.rmSync(pendPath, { force: true })));

  const dirty = fallback ? list : [];
  if (!pending.length && !dirty.length) lib.allow();
  lib.blockStop(message(t, pending, fallback, dirty, kind));
}

function message(t, pending, fallback, dirty, kind) {
  const ORIG = { clean: '原本乾淨', dirty: '原本就有未 commit 的變更', new: '新出現的未追蹤檔' };
  const cap = (arr) => arr.slice(0, MAX_LISTED).join('\n') + (arr.length > MAX_LISTED ? `\n…（另有 ${arr.length - MAX_LISTED} 個）` : '');
  const logJs = lib.normalize(path.join(process.env.CLAUDE_PLUGIN_ROOT || path.resolve(__dirname, '..'), 'tools', 'log.js'));
  const wt = lib.normalize(t.wtAbs);
  let msg = `[doit] 任務 ${t.task.name} 狀態為「${t.status}」，${!t.approved ? '計畫還沒批准' : t.wtAbs ? '已批准但狀態還沒改成「實作中」' : '已批准但還沒開分支'}、實作還沒開始，` +
    `${t.wtAbs ? `任務的 worktree（${wt}）` : `主目錄（${lib.normalize(t.dir)}）`}不該有專案檔變更。\n`;
  if (pending.length) msg += `這個 session 的 Bash 指令執行期間有變更、還沒處理的檔：\n${cap(pending.map((p) => `- ${p.file}（${ORIG[p.orig] || ORIG.clean}）`))}\n`;
  if (dirty.length) msg += `無法比對指令執行前後的差異（${fallback}），改看整個目錄，git status 有：\n${cap(dirty.map((e) => `${e.code} ${e.file}`))}\n`;
  return msg + '處理規則：\n' +
    `- 確定是這個 session 的指令造成的，才用 node "${logJs}" "[錯誤 來源：agent 分類：流程] <哪個指令改了什麼>" 記一行。\n` +
    (t.wtAbs ? `- 只有任務 worktree 裡原本乾淨的已追蹤檔，而且確定是這個指令造成的，才可以用 git -C "${wt}" checkout -- <檔> 還原。\n` : '') +
    '- 主目錄的檔（可能有使用者或別的 session 的修改）、原本就有未 commit 的變更的檔、未追蹤的檔：一律不還原、不刪，列出來問使用者。\n' +
    '- 分不出是誰改的、或使用者可能同時在改：不記錯誤、不還原，列出來問使用者。\n' +
    '- 是安裝依賴或基準測試留下的產物（例如 node_modules、build 輸出）：不記錯誤、不還原，列給使用者決定加進 .gitignore 或 .git/info/exclude。\n' +
    (pending.length || kind === 'pending'
      ? `- 清單裡的檔回到改動前的狀態之前，之後每個指令都會被擋。使用者確認這些變更不用處理時，才跑 node "${logJs}" --dirty-ok "<使用者原話>" 清空清單；` + agreed
      : kind === 'bg'
        ? `- 跑過背景指令後每個指令都改看整個目錄，目錄有變更就會被擋。使用者確認這些變更不用處理時，才跑 node "${logJs}" --dirty-ok "<使用者原話>" 清除背景指令旗標、恢復逐指令比對；` + agreed
        : kind === 'over'
          ? `- 這些變更不進未解決清單，只擋這一次：確認不是這個指令造成的就繼續；有變更的檔降到 ${MAX_FILES} 個以下（照上面的 gitignore 提示）之前，每個指令都會改看整個目錄。`
          : '- 這些變更不進未解決清單，只擋這一次：確認不是這個指令造成的就繼續，下一個指令會重新拍快照，指令前就有的變更不再擋。');
}

const agreed = '只有使用者在對話中明確同意後才可以跑，不能自己決定。';

if (input.hook_event_name === 'PreToolUse') {
  try { pre(); } catch { /* 拍快照失敗：放行，Post 走退回路徑 */ }
  lib.allow();
}
try { post(); } catch { lib.allow(); }
