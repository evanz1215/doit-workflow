#!/usr/bin/env node
'use strict';
// 任務檔的頂端欄位與紀錄行只能用這個工具寫；其餘小節（需求原文、基準檢查、
// 影響範圍、## 計畫 vN）可以直接用 Edit 寫，因為 .doit/ 不是敏感目錄。

const fs = require('fs');
const path = require('path');
const { execSync, execFileSync } = require('child_process');
const lib = require('../hooks/lib.js');

const SESSION = lib.sessionKey(process.env.CLAUDE_CODE_SESSION_ID);

const HELP = `log.js：doit 任務檔寫入工具

用法：
  node log.js --new <slug> [--set 欄位=值 ...]        依設定 worktree 建立 worktree（.doit/worktrees/<日期>-<slug>，分支 <類型>/<slug>，沒給類型用 doit/<slug>；off 時不建、分支「尚未建立」）、
                                                       任務檔與這個 session 的指標 .doit/sessions/<session id>（自動把 .doit/ 加進 .git/info/exclude）
  node log.js [--set 欄位=值 ...] "[標籤] 文字" ...     追加紀錄行到「## 紀錄」小節、更新頂端欄位
  node log.js --show                                   印出這個 session 的任務頂端欄位與檔案路徑；沒有任務或任務已結束時列出其他 session 未結束、可接手的任務
  node log.js --claim <任務檔名>                        把別的 session 未結束的任務接手到這個 session（不給名稱會列出可接手的任務；需要 CLAUDE_CODE_SESSION_ID）
  node log.js --timing [--all]                         從紀錄行時間戳算各階段耗時、每步耗時、審查輪數；--all 彙整 .doit/tasks 與 archive（使用者手動搬入，doit 不會自動寫入）下所有任務
  node log.js --close 完成|中止 ["[標籤] 文字"]         結束任務（狀態改為完成／中止；完成要過下方「完成門檻」）
  node log.js --dirty-ok "<使用者原話>"                 使用者確認 guard-dirty 列出的變更不用處理後，清空這個 session 的未解決清單與背景指令旗標並記一行紀錄；
                                                       原話必填，只有使用者在對話中明確同意後才可以跑
  node log.js --lessons                                印出專案與全域教訓檔內容
  node log.js --lesson project|global < 內容            把一條教訓（stdin，markdown）追加到專案或全域教訓檔
  node log.js --lesson-bump project|global <編號> [--hit]  既有教訓再犯：犯錯次數 +1（--hit 則遇到次數 +1），「最近」改成今天
  node log.js --new-plan <slug>                        建立 .doit/plans/<日期>-<slug>.md 骨架並印出路徑（給 /doit:plan 用；不動 .doit/sessions/ 的任務指標）
  node log.js --new-report <slug>                      建立 .doit/reports/<日期>-<slug>.md 骨架並印出路徑（給 /doit:explain 用；不動 .doit/sessions/ 的任務指標）
  node log.js --config                                 印出目前設定（沒有設定檔時是預設值）
  node log.js --config <鍵>=<值> ...                    修改設定，寫進 .doit/config.json（鍵與值見下方「設定」）
  node log.js --ref [名稱]                              印出 plugin 內的參考檔或 skill 全文（Read 被權限擋下時用）；不給名稱就列出可用名稱
  node log.js --help                                   這份說明

任務狀態只放在主目錄的 .doit/；在 worktree 裡執行也是讀寫主目錄的那一份。
session id 取自環境變數 CLAUDE_CODE_SESSION_ID，取不到時用 nosession（對所有 session 生效）。

參考檔（--ref）：名稱是檔名去掉 .md，例如 --ref tiering、--ref review；skill 用目錄名，例如 --ref go 印出主流程 SKILL.md。
plugin 目錄常常不在 session 的允許目錄內，Read 會被擋；這個指令不需要額外權限。

教訓檔位置：專案 <repo>/.doit/LESSONS.md；全域 ~/.doit/LESSONS.md（兩者都不在 .claude/ 下，不會被擋）。
寫教訓請用 --lesson 搭配 heredoc，不要直接 Write 全域檔（在專案目錄外會被權限擋下）。
同一個坑再犯用 --lesson-bump（例如 --lesson-bump global G-001），不要手改次數或另建重複條目。

欄位（--set）：
  狀態      探索中 | 待使用者 | 待批准 | 已批准 | 實作中 | 待審查 | 完成 | 中止
  模式      brownfield | greenfield
  等級      低 | 中 | 高
  命中條件  定成這一級的依據（高或中風險條件原文）；低風險寫「無」
  類型      feat | fix | refactor | test | perf | docs | chore
  計畫版本  整數
  批准      無 | v1「使用者原話」
  分支      <分支名>（--new 建 worktree 時填；舊格式任務可能是「尚未建立」）
  worktree  worktree 相對主目錄的路徑（--new 填，例如 .doit/worktrees/20261127-a；舊格式任務沒有這一欄）
  base      base 分支（--new 沒給時填主目錄目前的分支；主目錄被另一個未結束任務佔用而要建 worktree 時填那個任務的 base）
  起始SHA   worktree 的起點（--new 沒給時填主目錄的 HEAD；主目錄被佔用而要建 worktree 時填那個任務 base 的 HEAD）
  下一步    一句話，接續時第一件要做的事（Stop hook 檢查它不能為空）
            --set 狀態 改成不同的值（完成、中止除外）而同一次沒帶 --set 下一步=… 時，下一步會被清空；
            改狀態時請一起寫下一步

紀錄行標籤：
  [完成] 步驟 N：…
  [紀錄] …
  [證據 標準N] …        [證據 標準N 說明] …（編號後可接說明，如「基準側」「修改後」）
  [證據 基準] …（基準檢查無新失敗）
  [錯誤 來源：agent|使用者|環境 分類：需求|實作|工具|環境|流程] …
  [審查 reviewer @<sha>] 結論：…        [審查 verifier @<sha>] 結論：…（高風險）
  [審查 plan-critic @vN] 結論：…（高風險，階段 3）
  [批准 vN] 「原話」
  [升級] 低→中：原因
  [範圍外] …
  [停止] …

設定（--config）：
  commit    on（預設）| off   off 時不做 wip 檢查點與交付 commit，變更留在工作目錄
  pr        off（預設）| on   on 時完成後 push 並開 PR；需要 commit=on
  implementer        medium（預設）| high   從哪一級開始每步派 doit:implementer 實作；high 時中風險由主 context 自己改
  implementer_model  inherit（預設）| fable | opus | sonnet | haiku   doit:implementer 用的模型；inherit 跟主 session 相同
  worktree  off（預設）| auto | always   off：任務在主目錄的分支上做，主目錄已有未結束任務時 --new 被拒；
            auto：主目錄已被未結束任務佔用時才替新任務建 worktree；always：每個任務都建 worktree

紀錄行會自動加上時間戳，並插入「## 紀錄」小節尾端（在 ## 計畫 vN 之前）。

完成門檻（狀態從非完成改成完成時檢查，含 --close 完成；--close 中止不檢查）：
  - 計畫版本 ≥ 1（缺欄當 0）；紀錄（含這次帶的行）至少一行 [證據 標準N]
  - 等級取「等級」欄與紀錄裡所有「[紀錄] 等級 → X」中最高的（缺欄當中）；同一次呼叫改等級又設完成會被拒
  - 中風險要 reviewer、高風險要 verifier 與 reviewer 的結論行 [審查 <who> @<sha>] 結論：…；低風險不查審查
  - 最後一輪結論行之後的 [審查 <who>] [blocker|major] 意見：寫「→ 已修正」或（只限 major）「→ 不採納：<理由>」算已處理；
    其餘每條修完各記一行 [紀錄] 已修正 <who> <blocker|major>：<意見摘要> → <怎麼改>；blocker 不能不採納
  - 結論不是「可合併」「通過」時，該輪至少要有一條已處理的 blocker／major
  被拒時 exit 1、逐項列出缺什麼，任務檔不變（這次帶的紀錄行也沒寫入）。沒有跳過旗標。
  --new 不能帶 --set 狀態=完成 或 狀態=中止；--new 明確帶 --set 等級=X 時記一行 [紀錄] 等級 → X。
`;

// [證據 標準N] 後面允許接說明，例如 [證據 標準1 基準側] 或 [證據 標準1（修改後）]
const TAG_RE = /^\[(完成|紀錄|證據 (標準\d+[^\]]*|基準)|錯誤 來源：(agent|使用者|環境) 分類：(需求|實作|工具|環境|流程)|審查 [^\]]+|批准 v\d+|升級|停止|範圍外)\]\s*\S/;

const FIELD_VALIDATORS = {
  '狀態': (v) => lib.ALL_STATUSES.includes(v) || `狀態必須是：${lib.ALL_STATUSES.join('、')}`,
  '等級': (v) => lib.TIERS.includes(v) || `等級必須是：${lib.TIERS.join('、')}`,
  '模式': (v) => ['brownfield', 'greenfield'].includes(v) || '模式必須是 brownfield 或 greenfield',
  '計畫版本': (v) => /^\d+$/.test(v) || '計畫版本必須是整數',
};

const DEFAULT_FIELDS = [
  ['狀態', lib.STATUS.EXPLORING],
  ['模式', 'brownfield'],
  ['等級', '中'],
  ['命中條件', '無'],
  ['類型', ''],
  ['計畫版本', '0'],
  ['批准', '無'],
  ['分支', ''],
  ['worktree', ''],
  ['base', ''],
  ['起始SHA', ''],
  ['下一步', ''],
];

const LOG_HEADING = '## 紀錄';

const CONFIG_FILE = 'config.json';
// 每個鍵的合法值，第一個是預設值
const CONFIG_VALUES = {
  commit: ['on', 'off'],
  pr: ['off', 'on'],
  implementer: ['medium', 'high'],
  implementer_model: ['inherit', 'fable', 'opus', 'sonnet', 'haiku'],
  worktree: ['off', 'auto', 'always'],
};
const CONFIG_DEFAULTS = Object.fromEntries(Object.entries(CONFIG_VALUES).map(([k, v]) => [k, v[0]]));
const CONFIG_USAGE = Object.entries(CONFIG_VALUES).map(([k, v]) => `${k}=${v.join('|')}`).join('、');
// 用 hasOwn 而不是 in：in 會把 toString 這類原型上的名稱也當成合法的鍵
const configOk = (k, v) => Object.hasOwn(CONFIG_VALUES, k) && CONFIG_VALUES[k].includes(v);

function die(msg) {
  process.stderr.write(`log.js: ${msg}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  const out = { sets: [], lines: [], new: null, show: false, close: null, help: false, lessons: false, lesson: null, bump: null, hit: false, config: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--set') {
      const kv = argv[++i];
      if (!kv || !kv.includes('=')) die('--set 需要 欄位=值');
      const idx = kv.indexOf('=');
      out.sets.push([kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()]);
    } else if (a === '--new') {
      out.new = argv[++i];
      if (!out.new) die('--new 需要 slug');
    } else if (a === '--timing') {
      out.timing = true;
    } else if (a === '--all') {
      out.all = true;
    } else if (a === '--show') {
      out.show = true;
    } else if (a === '--lessons') {
      out.lessons = true;
    } else if (a === '--lesson') {
      out.lesson = argv[++i];
      if (!['project', 'global'].includes(out.lesson)) die('--lesson 需要 project 或 global');
    } else if (a === '--lesson-bump') {
      const scope = argv[++i];
      const id = argv[++i];
      if (!['project', 'global'].includes(scope)) die('--lesson-bump 需要 project 或 global');
      if (!id || !/^[GP]-\d+$/.test(id)) die('--lesson-bump 需要教訓編號，例如 G-001 或 P-002');
      out.bump = { scope, id };
    } else if (a === '--new-plan') {
      out.newPlan = argv[++i];
      if (!out.newPlan) die('--new-plan 需要 slug');
    } else if (a === '--new-report') {
      out.newReport = argv[++i];
      if (!out.newReport) die('--new-report 需要 slug');
    } else if (a === '--config') {
      out.config = true;
    } else if (a === '--ref') {
      // 名稱可省略（列出可用名稱）；下一個參數是另一個選項時不吃掉它
      const next = argv[i + 1];
      out.ref = next && !next.startsWith('--') ? argv[++i] : '';
    } else if (a === '--claim') {
      // 名稱必填，但留到 main 才報錯：要先列出可接手的任務
      const next = argv[i + 1];
      out.claim = next && !next.startsWith('--') ? argv[++i] : '';
    } else if (a === '--dirty-ok') {
      // 原話必填，但留到 main 才報錯：訊息要一起說明規則
      const next = argv[i + 1];
      out.dirtyOk = next && !next.startsWith('--') ? argv[++i] : '';
    } else if (a === '--hit') {
      out.hit = true;
    } else if (a === '--help' || a === '-h') {
      out.help = true;
    } else if (a === '--close') {
      out.close = argv[++i];
      if (![lib.STATUS.DONE, lib.STATUS.ABORTED].includes(out.close)) die('--close 需要 完成 或 中止');
    } else if (a.startsWith('--')) {
      die(`不認識的選項 ${a}（--help 看用法）`);
    } else {
      out.lines.push(a);
    }
  }
  return out;
}

function ensureExcluded(root) {
  const entry = lib.WF_DIR + '/';
  try {
    const excludePath = execSync('git rev-parse --git-path info/exclude', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString().trim();
    const abs = path.resolve(root, excludePath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const cur = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    if (!cur.split(/\r?\n/).some((l) => l.trim() === entry)) {
      fs.writeFileSync(abs, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + entry + '\n');
    }
  } catch {
    // 不是 git repo 或 git 不可用：由 skill 的階段 0 另行處理
  }
}

// 報告記下寫的當下是哪個 commit，之後讀的人才知道內容可能過時
function headSha(root) {
  try { return execSync('git rev-parse --short HEAD', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return '（無）'; }
}

function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

function serialize(fields, bodyLines) {
  const head = ['---', ...Object.entries(fields).map(([k, v]) => `${k}: ${v}`), '---'];
  const body = bodyLines.slice();
  while (body.length && body[body.length - 1] === '') body.pop();
  return head.concat(body).join('\n') + '\n';
}

function applySets(fields, sets) {
  for (const [k, v] of sets) {
    // 頂端欄位一行一個；換行會被解析成另一個欄位（例如夾帶「狀態: 完成」）
    if (/[\r\n]/.test(k + v)) die(`${k}：欄位名與值不能含換行`);
    const val = FIELD_VALIDATORS[k];
    if (val) {
      const r = val(v);
      if (r !== true) die(`${k}=${v}：${r}`);
    }
    fields[k] = v;
  }
}

// 把新紀錄行插進「## 紀錄」小節尾端（下一個 ## 標題之前），沒有該小節就補在檔尾。
function appendLogLines(bodyLines, newLines) {
  const body = bodyLines.slice();
  let start = body.findIndex((l) => l.trim() === LOG_HEADING);
  if (start === -1) {
    while (body.length && body[body.length - 1] === '') body.pop();
    body.push('', LOG_HEADING);
    start = body.length - 1;
  }
  let end = body.length;
  for (let i = start + 1; i < body.length; i++) {
    if (/^## /.test(body[i])) { end = i; break; }
  }
  const section = body.slice(start + 1, end);
  while (section.length && section[section.length - 1] === '') section.pop();
  section.push(...newLines);
  const rest = body.slice(end);
  const tail = rest.length ? ['', ...rest] : [];
  return body.slice(0, start + 1).concat(section, tail);
}

function stamp(line) {
  return `[${lib.nowStamp()}] ${line}`;
}

function printLessons(root) {
  const files = [
    ['專案教訓', path.join(lib.wfDir(root), 'LESSONS.md')],
    ['全域教訓', lib.GLOBAL_LESSONS],
  ];
  for (const [label, p] of files) {
    process.stdout.write(`===== ${label}：${p} =====\n`);
    if (fs.existsSync(p)) process.stdout.write(fs.readFileSync(p, 'utf8').trimEnd() + '\n');
    else process.stdout.write('（無）\n');
  }
}

function lessonFile(root, scope) {
  return scope === 'global' ? lib.GLOBAL_LESSONS : path.join(lib.wfDir(root), 'LESSONS.md');
}

// 既有教訓再犯：找到「### <編號> 」那一條，次數 +1、「最近」改成今天。
function bumpLesson(root, scope, id, hit) {
  const target = lessonFile(root, scope);
  if (!fs.existsSync(target)) die(`教訓檔不存在：${lib.normalize(target)}`);
  const raw = fs.readFileSync(target, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);
  const headRe = new RegExp(`^###\\s+${id}(\\s|$)`);
  const start = lines.findIndex((l) => headRe.test(l));
  if (start === -1) die(`教訓檔裡沒有 ${id}（${lib.normalize(target)}）`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##/.test(lines[i])) { end = i; break; }
  }
  const field = hit ? '遇到次數' : '犯錯次數';
  const countRe = new RegExp(`^(\\s*-\\s*${field}：)(\\d+)(.*)$`);
  const dateRe = /^(\s*-\s*首次：.*?／\s*最近：)(\d{4}-\d{2}-\d{2})(.*)$/;
  const todayStr = lib.nowStamp().slice(0, 10);
  let counted = false;
  let dated = false;
  for (let i = start + 1; i < end; i++) {
    const c = lines[i].match(countRe);
    if (c && !counted) { lines[i] = `${c[1]}${Number(c[2]) + 1}${c[3]}`; counted = true; continue; }
    const d = lines[i].match(dateRe);
    if (d && !dated) { lines[i] = `${d[1]}${todayStr}${d[3]}`; dated = true; }
  }
  if (!counted) die(`${id} 裡找不到「- ${field}：N」這一行`);
  fs.writeFileSync(target, lines.join(eol));
  process.stdout.write(`已更新 ${id}：${field} +1` + (dated ? `，最近 → ${todayStr}` : '（沒有「首次／最近」行，日期未更新）') + '\n');
}

function appendLesson(root, scope) {
  const target = lessonFile(root, scope);
  let content = '';
  try { content = fs.readFileSync(0, 'utf8'); } catch { /* 沒有 stdin */ }
  content = content.replace(/\r\n/g, '\n').trim();
  if (!content) die('--lesson 需要從 stdin 讀到教訓內容（用 heredoc）');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  let out = existing;
  if (!existing.trim()) out = `# ${scope === 'global' ? '全域' : '專案'}教訓\n`;
  if (!out.endsWith('\n')) out += '\n';
  out += '\n' + content + '\n';
  fs.writeFileSync(target, out);
  process.stdout.write(`已追加到 ${lib.normalize(target)}\n`);
}

// 設定檔只存 CONFIG_VALUES 列的字串；缺的鍵用預設值補
function readConfig(root) {
  const p = path.join(lib.wfDir(root), CONFIG_FILE);
  if (!fs.existsSync(p)) return { ...CONFIG_DEFAULTS };
  let saved;
  try { saved = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { saved = null; }
  const ok = saved && typeof saved === 'object' && !Array.isArray(saved) &&
    Object.entries(saved).every(([k, v]) => configOk(k, v));
  if (!ok) die(`設定檔格式錯誤：${lib.normalize(p)}（可用：${CONFIG_USAGE}；刪掉它就會回到預設值）`);
  return { ...CONFIG_DEFAULTS, ...saved };
}

function configCmd(root, pairs) {
  const cfg = readConfig(root);
  for (const kv of pairs) {
    const m = kv.match(/^(\w+)=(\w+)$/);
    if (!m || !configOk(m[1], m[2])) die(`設定格式不符：${kv}（可用：${CONFIG_USAGE}）`);
    cfg[m[1]] = m[2];
  }
  if (cfg.pr === 'on' && cfg.commit === 'off') die('pr=on 需要 commit=on：開 PR 前要先有 commit');
  const p = path.join(lib.wfDir(root), CONFIG_FILE);
  if (pairs.length) {
    fs.mkdirSync(lib.wfDir(root), { recursive: true });
    ensureExcluded(root);
    fs.writeFileSync(p, JSON.stringify(cfg, null, 2) + '\n');
  }
  for (const k of Object.keys(CONFIG_DEFAULTS)) {
    process.stdout.write(`${k}: ${cfg[k]}${cfg[k] === CONFIG_DEFAULTS[k] ? '（預設）' : ''}\n`);
  }
  process.stdout.write(`檔案: ${lib.normalize(path.relative(root, p))}${fs.existsSync(p) ? '' : '（不存在，使用預設值）'}\n`);
}

// 計畫檔是 /doit:plan 的產出、報告是 /doit:explain 的產出。都不是任務檔，不動 .doit/sessions/ 的任務指標，hooks 也不管它們。
function newDoc(root, rawSlug, subdir, kind, title, headLines, sections) {
  const slug = rawSlug.replace(/[^a-z0-9-]/gi, '-').toLowerCase();
  const p = path.join(lib.wfDir(root), subdir, `${today()}-${slug}.md`);
  if (fs.existsSync(p)) die(`${kind}已存在：${lib.normalize(path.relative(root, p))}（要修改就直接編輯它，或換一個 slug）`);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  ensureExcluded(root);
  const body = [`# ${title}：${slug}`, '', `- 建立：${lib.nowStamp()}`, ...headLines, ...sections.flatMap((s) => ['', `## ${s}`])];
  fs.writeFileSync(p, body.join('\n') + '\n');
  process.stdout.write(`已建立 ${lib.normalize(path.relative(root, p))}\n`);
}

const PLAN_SECTIONS = ['需求原文', '現況', '做法', '需要你決定', '假設', '任務清單', '範圍外', '風險與未知', '變更紀錄'];
const REPORT_SECTIONS = ['分析目標', '結論', '職責', '對外介面', '誰在用', '運作流程', '依賴', '邊界與風險', '測試', '依據', '不確定的地方'];

// ---- 耗時：只讀紀錄行的時間戳，不另外記錄 ----
// 舊任務檔的時間戳只到分鐘，新的到秒，兩種都收
const STAMP_RE = /^\[(\d{4}-\d\d-\d\d) (\d\d:\d\d)(:\d\d)?\] (.*)$/;
const WAIT_STATUSES = [lib.STATUS.WAIT_APPROVAL, lib.STATUS.WAIT_USER];

function fmtDur(ms) {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}h${m}m` : m ? `${m}m${String(sec).padStart(2, '0')}s` : `${sec}s`;
}

function timingOf(text) {
  const events = [];
  for (const l of text.split(/\r?\n/)) {
    const m = l.match(STAMP_RE);
    if (m) events.push({ t: new Date(`${m[1]}T${m[2]}${m[3] || ':00'}`).getTime(), msg: m[4] });
  }
  if (!events.length) return null;
  const stages = new Map(); // 狀態 → 毫秒，保留第一次出現的順序
  const steps = [];
  const rounds = {};
  let cur = lib.STATUS.EXPLORING, since = events[0].t, lastMark = null;
  const add = (k, v) => stages.set(k, (stages.get(k) || 0) + v);
  for (const e of events) {
    const s = e.msg.match(/^\[紀錄\] 狀態 → (\S+)/);
    if (s) {
      add(cur, e.t - since);
      cur = s[1]; since = e.t;
      if (cur === lib.STATUS.IMPLEMENTING && lastMark === null) lastMark = e.t;
      continue;
    }
    // shortcut: 平行派工同一批的步驟會算成「距上一步完成」，不是各自的實際耗時；要精確得讓 implementer 回報起訖時間
    const st = e.msg.match(/^\[完成\] 步驟 (\d+)/);
    if (st && lastMark !== null) { steps.push([st[1], e.t - lastMark]); lastMark = e.t; }
    const r = e.msg.match(/^\[審查 (\S+) @/);
    if (r) rounds[r[1]] = (rounds[r[1]] || 0) + 1;
  }
  const end = events[events.length - 1].t;
  if (!lib.CLOSED_STATUSES.includes(cur)) add(cur, end - since);
  const total = end - events[0].t;
  let wait = 0;
  for (const [k, v] of stages) if (WAIT_STATUSES.includes(k)) wait += v;
  stages.delete(lib.STATUS.DONE); stages.delete(lib.STATUS.ABORTED);
  return { total, wait, stages, steps, rounds };
}

function printTiming(name, t) {
  const stages = [...t.stages].map(([k, v]) => `${k} ${fmtDur(v)}${WAIT_STATUSES.includes(k) ? '*' : ''}`).join(' | ');
  process.stdout.write(`${name}：總 ${fmtDur(t.total)}（agent ${fmtDur(t.total - t.wait)}、等使用者 ${fmtDur(t.wait)}）\n`);
  process.stdout.write(`  階段：${stages || '無'}（* 是等使用者）\n`);
  if (t.steps.length) process.stdout.write(`  步驟：${t.steps.map(([n, v]) => `${n} ${fmtDur(v)}`).join(' | ')}\n`);
  const r = Object.entries(t.rounds);
  if (r.length) process.stdout.write(`  審查輪數：${r.map(([k, v]) => `${k} ${v}`).join(' | ')}\n`);
}

function listTaskFiles(dir) {
  const out = [];
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p); else if (f.name.endsWith('.md')) out.push(p);
    }
  };
  walk(path.join(dir, 'tasks'));
  walk(path.join(dir, 'archive'));
  return out.sort();
}

function timingCmd(root, all) {
  if (!all) {
    const task = lib.findTask(root, SESSION);
    if (!task) die('沒有任務（這個 session 沒有任務指標，也沒有共用的任務）；看所有任務用 --timing --all');
    const t = timingOf(task.text);
    if (!t) die(`${task.name} 沒有帶時間戳的紀錄行`);
    printTiming(task.name, t);
    return;
  }
  const sum = new Map();
  let n = 0, total = 0, wait = 0;
  for (const f of listTaskFiles(lib.wfDir(root))) {
    const text = fs.readFileSync(f, 'utf8');
    if (!text.includes(LOG_HEADING)) continue; // 不是任務檔（例如 archive 裡的其他文件）
    const t = timingOf(text);
    if (!t) continue;
    printTiming(lib.normalize(path.relative(lib.wfDir(root), f)), t);
    n++; total += t.total; wait += t.wait;
    for (const [k, v] of t.stages) sum.set(k, (sum.get(k) || 0) + v);
  }
  if (!n) { process.stdout.write('沒有帶時間戳的任務檔\n'); return; }
  const sorted = [...sum].sort((a, b) => b[1] - a[1]);
  const agentStages = sorted.filter(([k]) => !WAIT_STATUSES.includes(k));
  const waitStages = sorted.filter(([k, v]) => WAIT_STATUSES.includes(k) && v > 0);
  // 分母用 agent 階段加總，等使用者的時間不稀釋 agent 各階段的比例
  const agentSum = agentStages.reduce((s, [, v]) => s + v, 0);
  const ranked = agentSum > 0
    ? agentStages.map(([k, v]) => `${k} ${fmtDur(v)}（${Math.round((v / agentSum) * 100)}%）`).join(' | ')
    : '（無 agent 時間）';
  process.stdout.write(`\n合計 ${n} 個任務：總 ${fmtDur(total)}（agent ${fmtDur(total - wait)}、等使用者 ${fmtDur(wait)}）\n  各階段由多到少：${ranked}\n`);
  if (waitStages.length) process.stdout.write(`  等使用者：${waitStages.map(([k, v]) => `${k} ${fmtDur(v)}`).join(' | ')}\n`);
}

// plugin 內可以用 --ref 印出的檔案：skills/go/references/*.md（名稱＝檔名去掉 .md）與 skills/<名稱>/SKILL.md。
// 只認這張表裡的名稱，不拿使用者給的字串去組路徑。
function refTable() {
  const skillsDir = path.resolve(__dirname, '..', 'skills');
  const table = new Map();
  const refsDir = path.join(skillsDir, 'go', 'references');
  if (fs.existsSync(refsDir)) {
    for (const f of fs.readdirSync(refsDir).sort()) {
      if (f.endsWith('.md')) table.set(f.slice(0, -3), path.join(refsDir, f));
    }
  }
  if (fs.existsSync(skillsDir)) {
    for (const d of fs.readdirSync(skillsDir).sort()) {
      const p = path.join(skillsDir, d, 'SKILL.md');
      if (fs.existsSync(p) && !table.has(d)) table.set(d, p);
    }
  }
  return table;
}

function printRef(name) {
  const table = refTable();
  const names = [...table.keys()].join('、');
  if (!name) { process.stdout.write(`可用名稱：${names}\n用法：node log.js --ref <名稱>\n`); return; }
  if (!table.has(name)) die(`沒有叫「${name}」的參考檔。可用名稱：${names}`);
  process.stdout.write(fs.readFileSync(table.get(name), 'utf8'));
}

// ---- 完成門檻：只做機械檢查（計畫版本、證據、審查結論與 blocker／major 的處理），不驗紀錄行真實性 ----
const TIER_RANK = { '低': 0, '中': 1, '高': 2 };
const FIX_BACK = '補記後重跑，或 --set 狀態=實作中 --set "下一步=…" 回階段 7 補做';
const FIX_USER = 'agent 補不了，--set 狀態=待使用者 --set "下一步=…" 交使用者決定';

// fields 是寫入後的頂端欄位；body 是舊內容加這次的新紀錄行
function gateProblems(fields, body, tierChanged) {
  const lines = body.map((l) => l.match(STAMP_RE)).filter(Boolean).map((m) => m[4]);
  const out = [];
  if (tierChanged) out.push(`同一次呼叫改了等級又設完成，不允許；先另一次呼叫改等級（門檻仍依紀錄裡最高的等級）`);
  if (!(Number(fields['計畫版本'] || 0) >= 1)) out.push(`計畫版本是 ${fields['計畫版本'] || '（缺欄）'}，要 ≥ 1：--set 計畫版本=N ${FIX_BACK}`);
  if (!lines.some((l) => l.startsWith('[證據 標準'))) out.push(`缺證據：至少要一行 [證據 標準N] …；${FIX_BACK}`);
  // 缺欄當成中；紀錄裡出現過更高的等級就照最高的，事後降級不會放寬門檻
  let tier = TIER_RANK[fields['等級']] ?? 1;
  for (const l of lines) {
    const m = l.match(/^\[紀錄\] 等級 → (\S+)/);
    if (m && TIER_RANK[m[1]] !== undefined) tier = Math.max(tier, TIER_RANK[m[1]]);
  }
  const who = tier === 2 ? ['verifier', 'reviewer'] : tier === 1 ? ['reviewer'] : [];
  for (const w of who) out.push(...reviewProblems(lines, w));
  return out;
}

// 換行後的行不會經 stamp() 加時間戳，完成門檻看不到它們
function checkLine(l) {
  if (/[\r\n]/.test(l)) die('紀錄行不能含換行：一行紀錄只能是一行，多行請拆成多個參數');
  if (!TAG_RE.test(l)) die(`紀錄行格式不符：${l}\n合法標籤見 --help`);
}

function reviewProblems(lines, who) {
  const concRe = new RegExp(`^\\[審查 ${who} @[^\\]]+\\].*?結論：(.*)$`);
  let last = -1, verdict = '';
  lines.forEach((l, i) => { const m = l.match(concRe); if (m) { last = i; verdict = m[1].trimStart().split(/[\s（）()，,。.]/)[0]; } });
  if (last === -1) return [`缺 ${who} 的審查結論行 [審查 ${who} @<sha>] 結論：…；${FIX_BACK}`];
  const out = [];
  const pending = { blocker: 0, major: 0 }, fixes = { blocker: 0, major: 0 };
  let handled = 0, opinions = 0;
  const opRe = new RegExp(`^\\[審查 ${who}\\] \\[(blocker|major)\\] (.*)$`);
  const fixRe = new RegExp(`^\\[紀錄\\] 已修正 ${who} (blocker|major)：`);
  for (const l of lines.slice(last + 1)) {
    const f = l.match(fixRe);
    if (f) { fixes[f[1]]++; continue; }
    const m = l.match(opRe);
    if (!m) continue;
    opinions++;
    const [, lv, text] = m;
    const rej = text.indexOf('→ 不採納');
    const reason = rej === -1 ? null : text.slice(rej + 5).match(/^[：:](.*)$/);
    if (text.includes('→ 已修正')) handled++;
    else if (rej !== -1 && lv === 'blocker') out.push(`${who} 的 blocker 標了不採納（blocker 不能不採納）：${text}；${FIX_USER}`);
    else if (reason && reason[1].trim()) handled++;
    else if (reason) out.push(`${who} 的 major 標了不採納但沒寫理由：${text}；紀錄只能追加，回階段 7 修掉後重審，或 --set 狀態=待使用者 --set "下一步=…" 交使用者決定`);
    else pending[lv]++;
  }
  for (const lv of ['blocker', 'major']) {
    if (fixes[lv] < pending[lv]) {
      out.push(`${who} 有 ${pending[lv]} 條待處理的 ${lv}，只有 ${fixes[lv]} 行修正紀錄；每條修完補一行 [紀錄] 已修正 ${who} ${lv}：<意見摘要> → <怎麼改>，或 --set 狀態=實作中 --set "下一步=…" 回階段 7 補做`);
    }
    handled += Math.min(fixes[lv], pending[lv]);
  }
  if (!['可合併', '通過'].includes(verdict) && !handled) {
    out.push(opinions
      ? `${who} 最後一輪結論是「${verdict}」，但沒有一條已處理的 blocker／major；${FIX_BACK}`
      : `${who} 最後一輪結論是「${verdict}」，卻沒有任何 blocker／major 意見行；${FIX_USER}`);
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { process.stdout.write(HELP); return; }
  // --ref 不需要專案根目錄：讀的是 plugin 自己的檔案
  if (args.ref !== undefined) { printRef(args.ref); return; }

  const root = lib.mainRoot(process.cwd());
  if (!root) die(`找不到專案根目錄（沒有 .git 也沒有 ${lib.WF_DIR}/${lib.SESSIONS_DIR}/）`);
  const dir = lib.wfDir(root);
  const sessionsDir = path.join(dir, lib.SESSIONS_DIR);

  if (args.newPlan) { newDoc(root, args.newPlan, 'plans', '計畫檔', '計畫', ['- 狀態：草稿'], PLAN_SECTIONS); return; }
  if (args.newReport) { newDoc(root, args.newReport, 'reports', '報告', '報告', [`- 基準 SHA：${headSha(root)}`], REPORT_SECTIONS); return; }
  if (args.timing) { timingCmd(root, args.all); return; }
  if (args.config) { configCmd(root, args.lines); return; }
  if (args.lessons) { printLessons(root); return; }
  if (args.lesson) { appendLesson(root, args.lesson); return; }
  if (args.bump) { bumpLesson(root, args.bump.scope, args.bump.id, args.hit); return; }

  if (args.new) {
    const slug = args.new.replace(/[^a-z0-9-]/gi, '-').toLowerCase();
    const base = `${today()}-${slug}`;
    const name = `${base}.md`;
    const taskPath = path.join(dir, 'tasks', name);
    if (fs.existsSync(taskPath)) die(`任務檔已存在：${name}`);
    // 有 session id 的呼叫者只被自己的任務擋；共用任務（nosession、舊 ACTIVE）只擋沒有 session id 的
    const cur = SESSION === lib.NO_SESSION ? lib.findTask(root, SESSION) : lib.readPointer(root, SESSION);
    if (!lib.isClosed(cur)) die(`已有進行中的任務 ${cur.name}（狀態「${cur.fields['狀態']}」）。先接續它，或用 --close 完成|中止 結束後再 --new`);

    const fields = Object.fromEntries(DEFAULT_FIELDS);
    applySets(fields, args.sets);
    // 直接建成已結束的任務會繞過完成門檻
    if (lib.CLOSED_STATUSES.includes(fields['狀態'])) die(`--new 不能帶 --set 狀態=${fields['狀態']}：任務要走完流程，完成時過完成門檻`);
    args.lines.forEach(checkLine);

    // 主目錄一次只能 checkout 一個分支：已有未結束、沒有 worktree 的任務就算被佔用
    const occupied = lib.listOpenTasks(root).filter((p) => !p.worktree).map((p) => p.name);
    const legacy = lib.readLegacy(root);
    if (!lib.isClosed(legacy) && !legacy.fields['worktree']) occupied.push(legacy.name);
    const mode = readConfig(root).worktree;
    const useWt = mode === 'always' || (mode === 'auto' && occupied.length > 0);
    if (!useWt && occupied.length) die(`主目錄已有未結束的任務 ${occupied[0]}，設定 worktree=off 時一個專案一次只能有一個任務。先完成、中止或用 --claim 接手它；要同時做兩個任務就 --config worktree=auto，新任務會建在自己的 worktree`);

    // 先建 worktree，成功才寫指標與任務檔；寫入失敗會把 worktree 與分支收掉，不留殘骸
    const git = (a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    // 主目錄被佔用時它目前的分支是那個任務的（可能做到一半），起點改用那個任務的 base
    const occBase = useWt && occupied.length ? (lib.readTask(root, occupied[0]) || { fields: {} }).fields['base'] || '' : '';
    const startBase = useWt && occupied.length ? fields['base'] || (occBase === 'HEAD' ? '' : occBase) : '';
    if (startBase) {
      fields['base'] = startBase;
      try {
        fields['起始SHA'] = fields['起始SHA'] || git(['rev-parse', '--verify', `${startBase}^{commit}`]);
      } catch {
        die(`主目錄被任務 ${occupied[0]} 佔用，新任務的 base 分支 ${startBase} 不存在；用 --set base=<分支> --set 起始SHA=<完整 sha> 指定新任務的起點`);
      }
    }
    try {
      fields['起始SHA'] = fields['起始SHA'] || git(['rev-parse', 'HEAD']);
      fields['base'] = fields['base'] || git(['branch', '--show-current']) || 'HEAD';
    } catch (e) {
      die(`--new 需要 git repo 且至少有一個 commit：${String(e.stderr || e.message).trim()}`);
    }
    const branch = `${fields['類型'] || 'doit'}/${slug}`;
    const wtRel = `${lib.WF_DIR}/worktrees/${base}`;
    const wtAbs = path.join(root, wtRel);
    const hint = `換一個 slug；或確認分支 ${branch} 與目錄 ${wtRel} 都不要了，刪掉目錄並 git branch -D ${branch} 後重試`;
    // 目錄是空的時 git 會直接拿來用，所以自己先擋
    ensureExcluded(root);
    if (useWt) {
      if (fs.existsSync(wtAbs)) die(`worktree 目錄已存在：${wtRel}。${hint}`);
      try {
        git(['worktree', 'add', '-b', branch, wtRel, fields['起始SHA']]);
      } catch (e) {
        try { fs.rmSync(wtAbs, { recursive: true, force: true }); } catch { /* 盡力清理 */ }
        die(`建不了 worktree（分支 ${branch}）：${String(e.stderr || e.message).trim()}\n${hint}`);
      }
      fields['分支'] = branch;
      fields['worktree'] = wtRel;
    } else {
      // 沒有 worktree 的任務在主目錄做，分支到階段 5 才開
      fields['分支'] = fields['分支'] || '尚未建立';
    }
    const body = [
      '',
      '## 需求原文',
      '',
      '## 基準檢查',
      '',
      '## 影響範圍',
      '',
      LOG_HEADING,
      stamp('[紀錄] 任務建立'),
      // 明確給的等級要留紀錄：完成門檻依紀錄裡最高的等級，防止事後降級
      ...(args.sets.some(([k]) => k === '等級') ? [stamp(`[紀錄] 等級 → ${fields['等級']}`)] : []),
      ...args.lines.map(stamp),
    ];
    const ptrPath = path.join(sessionsDir, SESSION);
    // 同 session 指向已結束任務的舊指標：失敗時要還原
    const oldPtr = fs.existsSync(ptrPath) && fs.statSync(ptrPath).isFile() ? fs.readFileSync(ptrPath) : null;
    let wrotePtr = false;
    try {
      fs.mkdirSync(sessionsDir, { recursive: true });
      fs.writeFileSync(ptrPath, name + '\n');
      wrotePtr = true;
      fs.mkdirSync(path.dirname(taskPath), { recursive: true });
      fs.writeFileSync(taskPath, serialize(fields, body));
    } catch (e) {
      // 收掉這次 --new 建的東西；每一項各自嘗試，一項失敗不擋其他項
      const quiet = (f) => { try { f(); } catch { /* 盡力清理 */ } };
      quiet(() => fs.rmSync(taskPath, { force: true }));
      if (wrotePtr) quiet(() => (oldPtr ? fs.writeFileSync(ptrPath, oldPtr) : fs.rmSync(ptrPath, { force: true })));
      if (!useWt) die(`寫不了指標或任務檔：${e.message}`);
      quiet(() => git(['worktree', 'remove', '--force', wtRel]));
      quiet(() => git(['branch', '-D', branch]));
      die(`寫不了指標或任務檔：${e.message}\n已收掉這次建的 worktree ${wtRel} 與分支 ${branch}`);
    }
    process.stdout.write(`已建立 ${lib.normalize(path.relative(root, taskPath))}，指標 ${lib.WF_DIR}/${lib.SESSIONS_DIR}/${SESSION} 已指向它\n` +
      (useWt ? `worktree: ${lib.normalize(wtAbs)}\n分支: ${branch}\n` : `worktree: 無（在主目錄做；設定 worktree=${mode}）\n分支: ${fields['分支']}\n`));
    return;
  }

  // 可接手：別的 session 的未結束任務；nosession 與舊格式任務對所有 session 生效，不用也不能接手
  const claimable = () => lib.listOpenTasks(root).filter((p) => p.session !== lib.NO_SESSION && p.session !== SESSION);

  if (args.claim !== undefined) {
    // 沒有 session id 時指標會寫到 nosession，等於把別人的任務變成對所有 session 生效
    if (SESSION === lib.NO_SESSION) die('--claim 需要環境變數 CLAUDE_CODE_SESSION_ID（這個 session 的 id）；取不到時不能接手');
    const names = [...new Set(claimable().map((p) => p.name))];
    if (!args.claim) die(`--claim 需要任務檔名。可接手的任務：${names.join('、') || '（無）'}`);
    if (!fs.existsSync(path.join(dir, 'tasks', path.basename(args.claim)))) die(`任務檔不存在：${args.claim}。可接手的任務：${names.join('、') || '（無）'}`);
    const name = path.basename(args.claim);
    const own = lib.readPointer(root, SESSION);
    if (!lib.isClosed(own) && own.name !== name) die(`已有進行中的任務 ${own.name}（狀態「${own.fields['狀態']}」）。先用 --close 完成|中止 結束它再 --claim`);
    const holders = fs.existsSync(sessionsDir)
      ? fs.readdirSync(sessionsDir, { withFileTypes: true }).filter((e) => e.isFile() && lib.sessionKey(e.name) === e.name && fs.readFileSync(path.join(sessionsDir, e.name), 'utf8').trim() === name).map((e) => e.name)
      : [];
    if (!holders.length || holders.includes(lib.NO_SESSION)) die(`${name} 是 ${lib.NO_SESSION} 或舊格式任務，對所有 session 生效，不能接手`);
    if (lib.isClosed(lib.readPointer(root, holders[0]))) die(`任務已結束，不能接手：${name}`);
    // 先寫自己的再刪別人的：中斷在中間時兩邊都擁有任務，重跑一次 --claim 會清掉
    try { fs.writeFileSync(path.join(sessionsDir, SESSION), name + '\n'); } catch (e) { die(`寫不了指標：${e.message}`); }
    const stuck = [];
    for (const s of holders) if (s !== SESSION) { try { fs.rmSync(path.join(sessionsDir, s), { force: true }); } catch { stuck.push(s); } }
    process.stdout.write(`已接手 ${name}，指標 ${lib.WF_DIR}/${lib.SESSIONS_DIR}/${SESSION} 已指向它\n`);
    for (const s of stuck) process.stdout.write(`舊指標刪不掉：${lib.WF_DIR}/${lib.SESSIONS_DIR}/${s}，重跑一次 --claim 可清\n`);
    return;
  }

  // 寫入對象：自己的指標存在就是它（即使已結束，交付 commit 失敗後要能改回待審查），不存在才用共用的
  const task = args.show ? lib.findTask(root, SESSION) : lib.readPointer(root, SESSION) || lib.findTask(root, SESSION);
  if (args.show) {
    // 階段 0 用 --show 檢查有沒有可接續的任務，「沒有」是正常結果，不算錯誤
    if (!task) process.stdout.write('（無進行中任務：這個 session 沒有任務指標，也沒有共用的任務）\n');
    else {
      for (const [k, v] of Object.entries(task.fields)) process.stdout.write(`${k}: ${v}\n`);
      process.stdout.write(`檔案: ${lib.normalize(path.relative(root, task.taskPath))}\n`);
    }
    // 顯示的任務已結束時也列：否則舊 ACTIVE 已結束的 repo 裡，新 session 永遠看不到可接手清單
    const others = lib.isClosed(task) ? claimable() : [];
    if (others.length) process.stdout.write('其他 session 未結束、可用 --claim <任務檔名> 接手的任務：\n' + others.map((p) => `  ${p.name}（狀態「${p.status}」，worktree ${p.worktree || '無（在主目錄）'}）\n`).join(''));
    return;
  }
  if (!task) die('沒有進行中的任務（這個 session 沒有任務指標，也沒有共用的任務；--show 可列出能接手的任務）');

  if (args.dirtyOk !== undefined) {
    const quote = args.dirtyOk.replace(/\s*[\r\n]+\s*/g, ' ').trim();
    if (!quote) die('--dirty-ok 需要使用者的原話，例如 --dirty-ok "沒關係，那是我改的"；只有使用者在對話中明確同意後才可以跑');
    const pendPath = path.join(lib.snapDir(root, SESSION), lib.PENDING_FILE);
    // 與 guard-dirty.js 的 bgPath 同名：有這個旗標時 guard-dirty 一直看整個目錄
    const bgPath = path.join(lib.snapDir(root, SESSION), 'background');
    const pending = lib.readJson(pendPath);
    const hasBg = fs.existsSync(bgPath);
    if (pending === undefined && !hasBg) die('這個 session 沒有 guard-dirty 未解決的變更，也沒有背景指令旗標，不需要 --dirty-ok');
    const files = Array.isArray(pending) ? pending.map((p) => p && p.file).filter((f) => typeof f === 'string') : [];
    const what = [pending !== undefined && (files.join('，') || '（清單無法讀取）'), hasBg && '並恢復逐指令比對（清除背景指令旗標）'].filter(Boolean).join('；');
    const line = stamp(`[紀錄] 使用者確認 guard-dirty 列出的變更不需處理（原話「${quote}」）：${what}`);
    fs.writeFileSync(task.taskPath, serialize(task.fields, appendLogLines(task.lines.slice(task.headerEnd + 1), [line])));
    for (const p of [pendPath, bgPath]) {
      try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) { die(`已記下紀錄，但清不掉 ${lib.normalize(path.relative(root, p))}：${e.message}`); }
    }
    process.stdout.write(`已清除 guard-dirty 未解決的變更：${what}\n`);
    return;
  }

  if (args.close) args.sets.push(['狀態', args.close]);
  if (!args.sets.length && !args.lines.length) die('沒有要做的事：給 --set 或至少一行紀錄（--help 看用法）');

  const fields = { ...task.fields };
  applySets(fields, args.sets);
  // 換了狀態卻沒同時寫下一步：舊的下一步多半已過期，清空讓 guard-stop 逼 agent 重寫
  const sets = new Map(args.sets);
  const newStatus = sets.get('狀態');
  if (newStatus !== undefined && newStatus !== task.fields['狀態'] && !sets.has('下一步') &&
      ![lib.STATUS.DONE, lib.STATUS.ABORTED].includes(newStatus)) fields['下一步'] = '';

  args.lines.forEach(checkLine);
  const newLines = args.lines.map(stamp);
  for (const [k, v] of args.sets) {
    // 批准不自動留紀錄：階段 4 已要求 agent 手寫 [批准 vN] 「原話」，避免重複兩行
    if (['狀態', '計畫版本', '等級'].includes(k)) newLines.push(stamp(`[紀錄] ${k} → ${v}`));
  }
  if (fields['狀態'] === lib.STATUS.DONE && task.fields['狀態'] !== lib.STATUS.DONE) {
    const tierChanged = args.sets.some(([k, v]) => k === '等級' && v !== task.fields['等級']);
    const problems = gateProblems(fields, task.lines.slice(task.headerEnd + 1).concat(newLines), tierChanged);
    if (problems.length) {
      die(`完成門檻沒過，狀態沒有改成完成：\n${problems.map((p, i) => `  ${i + 1}. ${p}`).join('\n')}\n` +
        '這次帶的紀錄行沒有寫入，補齊後要重新帶。沒有跳過旗標；真要跳過由使用者手改任務檔。');
    }
  }

  const bodyLines = appendLogLines(task.lines.slice(task.headerEnd + 1), newLines);
  fs.writeFileSync(task.taskPath, serialize(fields, bodyLines));
  process.stdout.write(`已更新 ${task.name}` + (args.sets.length ? `（${args.sets.map(([k, v]) => `${k}=${v}`).join(', ')}）` : '') + '\n');
}

main();
