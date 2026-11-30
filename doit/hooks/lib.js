'use strict';
// hooks 與 tools 共用的小工具：讀 stdin、找任務檔、解析頂端欄位。
// 不依賴任何第三方套件。

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// 狀態目錄放 repo 根目錄的 .doit/，不放 .claude/：Claude Code 把 .claude/ 視為敏感區，
// 直接 Edit 會跳權限詢問。
const WF_DIR = '.doit';
const ACTIVE_FILE = 'ACTIVE';
// 指標目錄不能叫 active：Windows／macOS 檔名不分大小寫，會和舊的 ACTIVE 檔撞名
const SESSIONS_DIR = 'sessions';
const NO_SESSION = 'nosession';
// 全域教訓檔也不放 ~/.claude/（同樣是敏感區），改放 ~/.doit/
const GLOBAL_LESSONS = path.join(require('os').homedir(), '.doit', 'LESSONS.md');

const STATUS = {
  EXPLORING: '探索中',
  WAIT_USER: '待使用者',
  WAIT_APPROVAL: '待批准',
  APPROVED: '已批准',
  IMPLEMENTING: '實作中',
  WAIT_REVIEW: '待審查',
  DONE: '完成',
  ABORTED: '中止',
};
const ALL_STATUSES = Object.values(STATUS);
// 這些狀態下不得修改專案程式碼
const LOCKED_STATUSES = [STATUS.EXPLORING, STATUS.WAIT_USER, STATUS.WAIT_APPROVAL];
// 這些狀態代表任務已結束，hooks 不再限制
const CLOSED_STATUSES = [STATUS.DONE, STATUS.ABORTED];

const TIERS = ['低', '中', '高'];

function readStdinJson() {
  try {
    const raw = fs.readFileSync(0, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function normalize(p) {
  return String(p || '').replace(/\\/g, '/');
}

// 從 start 往上找到含 .doit/ACTIVE、.doit/sessions 或 .git 的目錄；找不到回 null
function findProjectRoot(start) {
  let dir = path.resolve(start || process.cwd());
  for (;;) {
    if (fs.existsSync(path.join(dir, WF_DIR, ACTIVE_FILE))) return dir;
    if (fs.existsSync(path.join(dir, WF_DIR, SESSIONS_DIR))) return dir;
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function wfDir(root) {
  return path.join(root, WF_DIR);
}

// 解析頂端 --- 包住的 key: value 欄位；回 { fields, bodyStart }
function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== '---') return { fields: {}, headerEnd: -1, lines };
  const fields = {};
  let i = 1;
  for (; i < lines.length; i++) {
    if (lines[i] === '---') break;
    const m = lines[i].match(/^([^:]+?):\s*(.*)$/);
    if (m) fields[m[1].trim()] = m[2].trim();
  }
  return { fields, headerEnd: i, lines };
}

// 解析 symlink／junction 後的實體路徑：git 回的是實體路徑，hook 收到的可能是連結形式，比對前兩邊都要過這裡。
// 路徑不存在時解析最近的既有祖先再接回剩下的部分；都失敗回原值
function realPath(p) {
  if (!p) return p;
  let dir = path.resolve(String(p));
  let rest = '';
  for (;;) {
    try { return path.join(fs.realpathSync.native(dir), rest); } catch { /* 不存在，往上找 */ }
    const parent = path.dirname(dir);
    if (parent === dir) return p;
    rest = path.join(path.basename(dir), rest);
    dir = parent;
  }
}

// 主目錄（.doit/ 只放這裡）：worktree 裡執行也回主目錄；不是 git repo 時退回 findProjectRoot
function mainRoot(cwd) {
  try {
    const out = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const m = out.match(/^worktree (.+)$/m);
    if (m) return realPath(path.resolve(m[1].trim()));
  } catch { /* 不是 git repo 或 git 不可用 */ }
  return realPath(findProjectRoot(cwd));
}

// session id 會拿來當檔名，不合法或取不到時用固定鍵
function sessionKey(id) {
  return /^[\w-]{1,100}$/.test(String(id || '')) ? String(id) : NO_SESSION;
}

// 依任務檔名讀任務；任務檔不存在或不是一般檔案（指標內容是 . 之類）回 null
function readTask(root, name) {
  if (!root || !name) return null;
  const taskPath = path.join(wfDir(root), 'tasks', name);
  if (!fs.existsSync(taskPath) || !fs.statSync(taskPath).isFile()) return null;
  const text = fs.readFileSync(taskPath, 'utf8');
  const { fields, headerEnd, lines } = parseFrontmatter(text);
  return { name, taskPath, fields, headerEnd, lines, text };
}

// 讀指標檔（內容是任務檔名）指向的任務；指標不是一般檔案、或任務檔不存在回 null
function readPointed(root, pointerPath) {
  if (!root || !fs.existsSync(pointerPath) || !fs.statSync(pointerPath).isFile()) return null;
  return readTask(root, fs.readFileSync(pointerPath, 'utf8').trim());
}

function readPointer(root, key) {
  return readPointed(root, path.join(wfDir(root || ''), SESSIONS_DIR, sessionKey(key)));
}

// 舊格式：.doit/ACTIVE 指向的任務，對所有 session 生效
function readLegacy(root) {
  return readPointed(root, path.join(wfDir(root || ''), ACTIVE_FILE));
}

function isClosed(task) {
  return !task || CLOSED_STATUSES.includes(task.fields['狀態']);
}

// 任務 worktree 的絕對路徑；舊格式任務沒有 worktree 欄，回 ''
function worktreeOf(root, task) {
  const w = task.fields['worktree'];
  return w ? path.resolve(root, w) : '';
}

// 進過「實作中」：看 log.js 改狀態時自動寫的紀錄行
function everImplemented(task) {
  return task.lines.some((l) => l.endsWith(`[紀錄] 狀態 → ${STATUS.IMPLEMENTING}`));
}

// 找任務的順序：自己 session 的未結束任務 → nosession 的 → 舊 ACTIVE 的（後兩種對所有 session 生效）。
// 都沒有未結束的就回自己的或舊 ACTIVE 的已結束任務（交付後還要看得到），再沒有回 null。
function findTask(root, key) {
  if (!root) return null;
  const own = readPointer(root, key);
  if (!isClosed(own)) return own;
  const legacy = readLegacy(root);
  for (const t of [readPointer(root, NO_SESSION), legacy]) if (!isClosed(t)) return t;
  return own || legacy;
}

// 所有指向未結束任務的指標
function listOpenTasks(root) {
  const dir = path.join(wfDir(root), SESSIONS_DIR);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return [];
  return fs.readdirSync(dir).sort()
    // 檔名不是合法鍵的會被 sessionKey 換成 nosession，等於把 nosession 的任務再列一次
    .filter((session) => sessionKey(session) === session)
    .map((session) => ({ session, task: readPointer(root, session) }))
    .filter((p) => !isClosed(p.task))
    .map(({ session, task }) => ({ session, name: task.name, status: task.fields['狀態'], worktree: task.fields['worktree'] || '' }));
}

// filePath 相對 root 的路徑，兩邊都先解析成實體路徑；所有「在不在 root 之內」的比對都走這裡
function relReal(root, filePath) {
  return path.relative(realPath(root), realPath(path.resolve(root, filePath)));
}

function isUnderWfDir(root, filePath) {
  const rel = normalize(relReal(root, filePath));
  return rel === normalize(WF_DIR) || rel.startsWith(normalize(WF_DIR) + '/');
}

// 檔案是否在專案根目錄之外（不同磁碟或 .. 開頭）
function isOutsideProject(root, filePath) {
  const rel = relReal(root, filePath);
  return rel.startsWith('..') || path.isAbsolute(rel);
}

// 去皮後引號字串的佔位字元：不是空白，帶引號的參數才仍是一個 token（git -C "<路徑>" push 的路徑不會消失）
const QUOTED = '\u0001';

// 把 shell 指令「去皮」：移除 heredoc 內文與引號字串，只留真正的指令結構。
// 用在判斷 git push / merge / commit 時，避免 commit 訊息或紀錄文字裡的字被誤判。
function stripShellLiterals(cmd) {
  let s = String(cmd);
  // 取代後等長，讓去皮後的位置能對回原始指令（guard-commit 逐個 commit 切段、取回 -C 的值要用）
  // heredoc：<<'EOF' ... EOF、<<EOF ... EOF、<<-EOF
  s = s.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g, (m) => ' '.repeat(m.length));
  // 雙引號與單引號字串
  const quoted = (m) => QUOTED.repeat(m.length);
  s = s.replace(/"(?:[^"\\]|\\.)*"/g, quoted);
  s = s.replace(/'[^']*'/g, quoted);
  return s;
}

// ---- guard-dirty 的快照：.doit/snapshots/<session key>/ 下放 <tool_use_id>.json、pending.json、background ----
const SNAP_DIR = 'snapshots';
const PENDING_FILE = 'pending.json';
const BIG_FILE = 5 * 1024 * 1024;

function snapDir(root, key) {
  return path.join(wfDir(root), SNAP_DIR, sessionKey(key));
}

// 檔案簽章：內容 sha1；不存在記 missing；5MB 以上只記大小與修改時間
function fileSig(abs) {
  let st;
  try { st = fs.statSync(abs); } catch { return 'missing'; }
  if (!st.isFile()) return 'other';
  if (st.size >= BIG_FILE) return `big:${st.size}:${st.mtimeMs}`;
  try { return 'sha1:' + require('crypto').createHash('sha1').update(fs.readFileSync(abs)).digest('hex'); } catch { return 'unreadable'; }
}

// 不存在回 undefined；是目錄、讀不到或不是 JSON 回 null
function readJson(p) {
  if (!fs.existsSync(p)) return undefined;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

function writeJson(p, value) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(value));
}

// ---- hook 輸出 ----
function denyPreToolUse(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }));
  process.exit(0);
}

function allow() {
  process.exit(0);
}

function blockStop(reason) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason }));
  process.exit(0);
}

function sessionContext(text) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text },
  }));
  process.exit(0);
}

function nowStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

module.exports = {
  WF_DIR, ACTIVE_FILE, SESSIONS_DIR, NO_SESSION, GLOBAL_LESSONS, STATUS, ALL_STATUSES, LOCKED_STATUSES, CLOSED_STATUSES, TIERS,
  readStdinJson, normalize, findProjectRoot, wfDir, parseFrontmatter,
  realPath, mainRoot, sessionKey, readTask, readPointer, readLegacy, findTask, listOpenTasks,
  isClosed, worktreeOf, everImplemented, relReal, isUnderWfDir, isOutsideProject, QUOTED, stripShellLiterals,
  denyPreToolUse, allow, blockStop, sessionContext, nowStamp,
  SNAP_DIR, PENDING_FILE, snapDir, fileSig, readJson, writeJson,
};
