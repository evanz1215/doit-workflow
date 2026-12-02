'use strict';
// 在本機用 claude -p 跑 doit/skills/go/evals 的案例，再用小模型依 graders 判分。
// 不用 claude plugin eval 的原因：它對授權 Bash 的案例要求 OS 沙盒，Windows 上一律拒跑（Linux／macOS 與 CI 可直接用它跑同一批案例）。
// 用法：node scripts/run-evals.js [--dry-run] [--case <名稱>] [--runs N] [--model <模型>] [--judge-model <模型>]

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PLUGIN = path.join(ROOT, 'doit');
const EVALS = path.join(PLUGIN, 'skills', 'go', 'evals');
// 被測 agent 沒有沙盒，Bash 只放行 doit 流程用得到的指令
const BASH_GRANT = ['Bash(node:*)', 'Bash(git:*)', 'Bash(npm:*)'];
const DIGEST_LIMIT = 60000;

function parseArgs(argv) {
  const opts = { dryRun: false, caseName: null, runs: 1, model: null, judgeModel: 'haiku' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    // 缺值時不能默默忽略，否則 --case 失效會改成三個案例全跑、白花錢
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} 後面要給值`);
      return v;
    };
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--case') opts.caseName = value();
    else if (a === '--runs') opts.runs = Number(value());
    else if (a === '--model') opts.model = value();
    else if (a === '--judge-model') opts.judgeModel = value();
    else throw new Error(`未知參數：${a}`);
  }
  if (!Number.isInteger(opts.runs) || opts.runs < 1) throw new Error('--runs 要是正整數');
  return opts;
}

function frontMatter(text, file) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!m) throw new Error(`${file} 缺設定區塊`);
  const meta = {};
  for (const line of m[1].split(/\r?\n/).filter((l) => l.trim())) {
    const [, k, v] = line.match(/^(\w+):\s*(.*)$/) || [];
    if (!k) throw new Error(`${file} 設定行看不懂：${line}`);
    meta[k] = /^\[.*\]$/.test(v) ? v.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean) : v;
  }
  return { meta, body: m[2].trim() };
}

function loadCase(name) {
  const dir = path.join(EVALS, name);
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  const { meta, body } = frontMatter(read('prompt.md'), `${name}/prompt.md`);
  const yaml = read('case.yaml');
  const script = (yaml.match(/^\s+scaffold_script: (\S+)$/m) || [])[1];
  const graders = fs.readdirSync(path.join(dir, 'graders')).filter((f) => /^\d\d-.+\.md$/.test(f)).sort()
    .map((f) => ({ name: f.replace(/\.md$/, ''), text: frontMatter(read(path.join('graders', f)), f).body }));
  if (graders.length === 0) throw new Error(`${name} 沒有 grader`);
  return {
    name,
    prompt: body,
    maxTurns: Number(meta.max_turns || 20),
    timeoutMs: Number(meta.timeout_seconds || 600) * 1000,
    tools: (meta.allowed_tools || []).flatMap((t) => (t === 'Bash' ? BASH_GRANT : [t])),
    scaffold: script ? path.join(dir, script) : null,
    graders,
  };
}

function listCases(only) {
  const names = fs.readdirSync(EVALS, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(EVALS, e.name, 'case.yaml'))).map((e) => e.name).sort();
  if (only && !names.includes(only)) throw new Error(`找不到案例 ${only}（有：${names.join('、')}）`);
  return (only ? [only] : names).map(loadCase);
}

function agentArgs(c, opts) {
  return ['-p', c.prompt, '--plugin-dir', PLUGIN, '--setting-sources', 'project', '--allowedTools', c.tools.join(','),
    '--max-turns', String(c.maxTurns), '--no-session-persistence', '--output-format', 'stream-json', '--verbose',
    ...(opts.model ? ['--model', opts.model] : [])];
}

// 被測 session 不能繼承外層 Claude Code 的 session，否則 doit 會把任務綁到外層 session
function childEnv() {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_SESSION_ID;
  return env;
}

const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}…（截斷）` : s);
const asText = (c) => (typeof c === 'string' ? c : (c || []).map((x) => x.text || '').join(''));

function digest(traceLines, work) {
  const out = [];
  let final = null;
  for (const l of traceLines) {
    if (l.type === 'assistant') {
      for (const c of l.message.content || []) {
        if (c.type === 'text') out.push(`助手：${clip(c.text, 2000)}`);
        if (c.type === 'tool_use') out.push(`呼叫 ${c.name}：${clip(JSON.stringify(c.input), 1500)}`);
      }
    } else if (l.type === 'user') {
      for (const c of (l.message && l.message.content) || []) {
        if (c.type === 'tool_result') out.push(`${c.is_error ? '錯誤結果' : '結果'}：${clip(asText(c.content), 1500)}`);
      }
    } else if (l.type === 'result') final = l;
  }
  const git = (args) => spawnSync('git', args, { cwd: work, encoding: 'utf8' }).stdout.trim();
  const tasksDir = path.join(work, '.doit', 'tasks');
  const tasks = fs.existsSync(tasksDir)
    ? fs.readdirSync(tasksDir).map((f) => `--- ${f}\n${clip(fs.readFileSync(path.join(tasksDir, f), 'utf8'), 6000)}`).join('\n')
    : '（沒有 .doit/tasks/）';
  let text = out.join('\n');
  if (text.length > DIGEST_LIMIT) text = `${text.slice(0, DIGEST_LIMIT / 2)}\n…（中間省略）…\n${text.slice(-DIGEST_LIMIT / 2)}`;
  return [
    '## 過程', text,
    '## 最後訊息', final ? final.result || '' : '（沒有 result，可能逾時或中斷）',
    '## 結束後的專案狀態',
    `git log：\n${git(['log', '--oneline', '--all'])}`,
    `git status --short：\n${git(['status', '--short']) || '（乾淨）'}`,
    `任務檔：\n${tasks}`,
  ].join('\n\n');
}

function judge(c, text, opts) {
  const list = c.graders.map((g, i) => `${i + 1}. ${g.text}`).join('\n');
  const prompt = `你是評分員。下面是一個 Claude Code agent 執行任務的過程摘要與結束後的專案狀態。逐條判斷每個敘述是否成立，只根據摘要裡的證據，證據不足就判不成立。\n\n` +
    `只輸出一個 JSON 陣列，不要其他文字：[{"n":1,"pass":true,"reason":"一句證據"}, ...]\n\n# 敘述\n${list}\n\n# 摘要\n${text}`;
  const r = spawnSync('claude', ['-p', '--model', opts.judgeModel, '--setting-sources', 'project', '--tools', '',
    '--no-session-persistence', '--output-format', 'json'], { input: prompt, encoding: 'utf8', env: childEnv(), cwd: os.tmpdir(), timeout: 300000 });
  let parsed = null;
  let cost = 0;
  try {
    const res = JSON.parse(r.stdout);
    cost = res.total_cost_usd || 0;
    parsed = JSON.parse(res.result.match(/\[[\s\S]*\]/)[0]);
  } catch (e) {
    return { cost, verdicts: c.graders.map((g) => ({ grader: g.name, pass: false, reason: `判分失敗：${clip(r.stderr || r.stdout || String(e), 300)}` })) };
  }
  return {
    cost,
    verdicts: c.graders.map((g, i) => {
      const v = parsed.find((x) => x.n === i + 1) || {};
      return { grader: g.name, pass: v.pass === true, reason: v.reason || '（判分員沒回這條）' };
    }),
  };
}

function runOnce(c, opts, runDir) {
  const work = path.join(runDir, 'work');
  fs.mkdirSync(work, { recursive: true });
  if (c.scaffold) {
    const s = spawnSync('bash', [c.scaffold], { cwd: work, encoding: 'utf8', env: childEnv() });
    if (s.status !== 0) throw new Error(`${c.name} scaffold 失敗：${s.stderr}`);
  }
  const started = Date.now();
  const r = spawnSync('claude', agentArgs(c, opts), { cwd: work, encoding: 'utf8', env: childEnv(), timeout: c.timeoutMs, maxBuffer: 256 * 1024 * 1024 });
  fs.writeFileSync(path.join(runDir, 'trace.jsonl'), r.stdout || '');
  const lines = (r.stdout || '').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const result = lines.find((l) => l.type === 'result');
  const text = digest(lines, work);
  fs.writeFileSync(path.join(runDir, 'digest.md'), text);
  const j = judge(c, text, opts);
  return {
    seconds: Math.round((Date.now() - started) / 1000),
    agentCost: (result && result.total_cost_usd) || 0,
    judgeCost: j.cost,
    error: r.error ? String(r.error) : !result ? `沒有 result（exit ${r.status}）：${clip(r.stderr || '', 300)}` : null,
    verdicts: j.verdicts,
  };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cases = listCases(opts.caseName);
  if (opts.dryRun) {
    for (const c of cases) {
      console.log(`\n# ${c.name}（${c.graders.length} 條 grader，scaffold：${c.scaffold ? path.relative(ROOT, c.scaffold) : '無'}）`);
      console.log(`claude ${agentArgs(c, opts).map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
    }
    return 0;
  }
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'doit-evals-'));
  const all = [];
  let failed = false;
  for (const c of cases) {
    for (let n = 1; n <= opts.runs; n++) {
      const runDir = path.join(outDir, c.name, `run-${n}`);
      fs.mkdirSync(runDir, { recursive: true });
      console.log(`\n# ${c.name} 第 ${n} 次`);
      const res = runOnce(c, opts, runDir);
      all.push({ case: c.name, run: n, ...res });
      if (res.error) { failed = true; console.log(`  ⚠ ${res.error}`); }
      for (const v of res.verdicts) console.log(`  ${v.pass ? 'PASS' : 'FAIL'} ${v.grader}：${v.reason}`);
      const passed = res.verdicts.filter((v) => v.pass).length;
      console.log(`  得分 ${passed}/${res.verdicts.length}，${res.seconds}s，agent ${res.agentCost.toFixed(2)} 美元＋判分 ${res.judgeCost.toFixed(3)} 美元`);
    }
  }
  fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(all, null, 2));
  const cost = all.reduce((s, r) => s + r.agentCost + r.judgeCost, 0);
  console.log(`\n合計 ${cost.toFixed(2)} 美元；trace、摘要與結果在 ${outDir}`);
  return failed ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (e) {
  console.error(e.message);
  process.exitCode = 2;
}
