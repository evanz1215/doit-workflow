#!/usr/bin/env node
'use strict';
// 完成門檻（[22]）：重審與審查結論；審查結論行的寫入格式（[22e]）。

const fs = require('fs');
const path = require('path');
const { STATE, check, done, runLog, mkRepo, ptrText, fieldOf, mkGate, GATE } = require('./helpers');

console.log('\n[22] 完成門檻：重審與審查結論');
{
const { ga, gFile, gText, gate, nextSlug } = mkGate('doit-gater-');
const { PV, EV, NF, MJ } = GATE;
gate('M1：blocker 同行同時含「→ 已修正」與「→ 不採納」仍被拒', [...PV, EV, NF, '[審查 reviewer] [blocker] a → 已修正 → 不採納：x'], [], null, false, ['blocker 不能不採納']);
gate('M1：宣告 [紀錄] 重審：reviewer 但未看到新結論行 → 被拒', [...PV, EV, NF, MJ('a'), '[紀錄] 已修正 reviewer major：a → 改了 a.js', '[紀錄] 重審：reviewer'], [], null, false, ['[紀錄] 重審', '尚未看到新的審查結論行']);
gate('M1：宣告 [紀錄] 重審：reviewer 後補新一輪可合併結論 → 通過', [...PV, EV, NF, MJ('a'), '[紀錄] 已修正 reviewer major：a → 改了 a.js', '[紀錄] 重審：reviewer', '[審查 reviewer @HEAD] 結論：可合併'], [], null, true);
gate('M1：高風險宣告 [紀錄] 重審：verifier、reviewer 只重審 reviewer 漏 verifier → 被拒', ['--set', '等級=高', ...PV, EV, '[審查 verifier @HEAD] 結論：通過', NF, MJ('a'), '[紀錄] 已修正 reviewer major：a → 改了 a.js', '[紀錄] 重審：verifier、reviewer', '[審查 reviewer @HEAD] 結論：可合併'], [], null, false, ['verifier 在最後一輪結論後有「[紀錄] 重審：…」']);
gate('M1：高風險宣告 [紀錄] 重審：verifier、reviewer 兩邊都補新結論 → 通過', ['--set', '等級=高', ...PV, EV, '[審查 verifier @HEAD] 結論：通過', NF, MJ('a'), '[紀錄] 已修正 reviewer major：a → 改了 a.js', '[紀錄] 重審：verifier、reviewer', '[審查 verifier @HEAD] 結論：通過', '[審查 reviewer @HEAD] 結論：可合併'], [], null, true);
// 標準 7
gate('標準 7：結論「需修正」而沒有 blocker／major 行被拒，交使用者', [...PV, EV, NF], [], null, false, ['需修正', '沒有任何 blocker／major', '--set 狀態=待使用者']);
// 「第 2 輪結論：」寫入時就被拒，直接寫進任務檔的舊行仍由門檻判讀
{
  runLog(['--new', nextSlug(), ...PV, EV], ga, 'G');
  const w = runLog(['[審查 reviewer @HEAD] 第 2 輪結論：未通過（還有問題）'], ga, 'G');
  check('標準 5：經 log.js 寫「第 2 輪結論：未通過」被拒', w.code === 1 && w.err.includes('[審查 <who> @<ref>] 結論：'), w.err);
  fs.writeFileSync(gFile(), gText().replace('## 紀錄\n', '## 紀錄\n[2026-12-01 10:00:00] [審查 reviewer @abc1234] 第 2 輪結論：未通過（還有問題）\n'));
  const before = gText();
  const r = runLog(['--close', '完成'], ga, 'G');
  check('標準 7：直接寫進的「第 2 輪結論：未通過（…）」而沒有 blocker／major 行被拒', r.code === 1 && gText() === before && r.err.includes('「未通過」'), r.err);
  runLog(['--close', '中止'], ga, 'G');
}
gate('標準 7：前一輪有待處理意見，最後一輪重審結論可合併且無 blocker／major 時通過', [...PV, EV, NF, MJ('a'), '[審查 reviewer @HEAD] 結論：可合併（第 2 輪）'], [], null, true);
gate('標準 7：「結論： 可合併」冒號後多空白仍通過', [...PV, EV, '[審查 reviewer @HEAD] 結論： 可合併'], [], null, true);
// 標準 5：半形冒號
gate('標準 5：major 標「→ 不採納: <理由>」（半形冒號）通過', [...PV, EV, NF, '[審查 reviewer] [major] 命名不清 → 不採納: 沿用既有命名'], [], null, true);
gate('標準 5：major 標「→ 不採納:」（半形）冒號後空白被拒', [...PV, EV, NF, '[審查 reviewer] [major] 命名不清 → 不採納:  '], [], null, false, ['沒寫理由']);
gate('標準 5：blocker 標「→ 不採納: x」（半形）被拒', [...PV, EV, NF, '[審查 reviewer] [blocker] a.js 會崩 → 不採納: x'], [], null, false, ['blocker 不能不採納']);
fs.rmSync(ga, { recursive: true, force: true });
}

console.log('\n[22e] 審查結論行：寫入時驗格式與結論詞，@ref 換成實際短 SHA；已寫入的舊行照舊判讀');
{
const { git } = require('./helpers');
const ge = mkRepo('doit-gatee-');
const eFile = () => path.join(ge, STATE, 'tasks', ptrText('E', ge));
const eText = () => fs.readFileSync(eFile(), 'utf8');
const short = git(['rev-parse', '--short', 'HEAD'], ge).stdout.trim();
const branch = git(['branch', '--show-current'], ge).stdout.trim();
runLog(['--new', 'e1', '--set', '計畫版本=1'], ge, 'E');
const FMT = '[審查 <who> @<ref>] 結論：';
// 被拒：exit 1、任務檔不變（同一次帶的 [紀錄] 也沒寫入）、訊息含 must
const rejected = (name, line, must) => {
  const before = eText();
  const r = runLog(['[紀錄] 這行不該寫入', line], ge, 'E');
  check(name, r.code === 1 && eText() === before && must.every((s) => r.err.includes(s)), `exit ${r.code}：${r.err}缺：${must.filter((s) => !r.err.includes(s)).join('｜')}`);
};
const accepted = (name, line, expect) => {
  const r = runLog([line], ge, 'E');
  check(name, r.code === 0 && eText().includes(`] ${expect}\n`), r.err + eText().split('\n').slice(-3).join('｜'));
};
accepted('標準 3：[審查 reviewer @HEAD] 結論：可合併 → 寫成 @<git rev-parse --short HEAD>', '[審查 reviewer @HEAD] 結論：可合併', `[審查 reviewer @${short}] 結論：可合併`);
accepted('標準 3：分支名當 ref 也換成短 SHA', `[審查 reviewer @${branch}] 結論：可合併`, `[審查 reviewer @${short}] 結論：可合併`);
const full = git(['rev-parse', 'HEAD'], ge).stdout.trim();
accepted('標準 3：完整 SHA 換成短 SHA', `[審查 verifier @${full}] 結論：通過`, `[審查 verifier @${short}] 結論：通過`);
rejected('標準 4：@0000000 不存在 → 被拒、同一次的紀錄行沒寫入', '[審查 reviewer @0000000] 結論：可合併', ['不存在']);
rejected('標準 4：@zzzzzzz 不存在 → 被拒', '[審查 reviewer @zzzzzzz] 結論：可合併', ['不存在']);
rejected('標準 4：- 開頭的 ref 被拒', '[審查 reviewer @--all] 結論：可合併', ['@--all']);
rejected('標準 5：結論（重審）： 被拒，訊息含正確寫法', '[審查 reviewer @HEAD] 結論（重審）：可合併', [FMT]);
rejected('標準 5：第 2 輪結論： 被拒，訊息含正確寫法', '[審查 reviewer @HEAD] 第 2 輪結論：未通過', [FMT]);
rejected('標準 5：沒有 @ 的 [審查 reviewer] 結論： 被拒，訊息含正確寫法', '[審查 reviewer] 結論：可合併', [FMT]);
accepted('標準 5：結論： 可合併（第 2 輪）可以寫入', '[審查 reviewer @HEAD] 結論： 可合併（第 2 輪）', `[審查 reviewer @${short}] 結論： 可合併（第 2 輪）`);
accepted('標準 5：結論：需修正 可以寫入', '[審查 reviewer @HEAD] 結論：需修正', `[審查 reviewer @${short}] 結論：需修正`);
rejected('標準 6：reviewer 結論 LGTM 被拒，列出可用詞', '[審查 reviewer @HEAD] 結論：LGTM', ['可合併', '需修正', '通過', '未通過']);
rejected('標準 6：plan-critic 結論「通過」被拒，列出可用詞', '[審查 plan-critic @v1] 結論：通過', ['可送批准', '需修改']);
rejected('標準 6：plan-critic 的 ref 不是 v<數字> 被拒', '[審查 plan-critic @HEAD] 結論：可送批准', ['@v<']);
rejected('標準 6：未知審查者 security 被拒', '[審查 security @HEAD] 結論：通過', ['plan-critic', 'verifier', 'reviewer']);
accepted('標準 6：[審查 plan-critic @v2] 結論：需修改 可以寫入（ref 不換）', '[審查 plan-critic @v2] 結論：需修改', '[審查 plan-critic @v2] 結論：需修改');
accepted('標準 6：[審查 verifier @HEAD] 結論：未通過 可以寫入', '[審查 verifier @HEAD] 結論：未通過', `[審查 verifier @${short}] 結論：未通過`);
accepted('審查意見行 [審查 reviewer] [major] … 照舊可以寫入', '[審查 reviewer] [major] 邊界沒測 → 要修', '[審查 reviewer] [major] 邊界沒測 → 要修');
runLog(['--close', '中止'], ge, 'E');

// 標準 13：不經 log.js 直接寫進任務檔的舊格式行照舊由門檻判讀
let eN = 1;
const direct = (line) => {
  runLog(['--new', `e${++eN}`, '--set', '計畫版本=1', '[證據 標準1] 測試通過'], ge, 'E');
  fs.writeFileSync(eFile(), eText().replace('## 紀錄\n', `## 紀錄\n[2026-12-01 10:00:00] ${line}\n`));
  return runLog(['--close', '完成'], ge, 'E');
};
const d1 = direct('[審查 reviewer @abc1234] 結論：可合併');
check('標準 13：直接寫進的假 SHA 可合併結論行 → --close 完成照舊通過', d1.code === 0 && fieldOf(eFile(), '狀態') === '完成', d1.err);
const d2 = direct('[審查 reviewer @abc1234] 第 2 輪結論：未通過（還有問題）');
check('標準 13：直接寫進的「第 2 輪結論：未通過（…）」而沒有 blocker／major → 照舊被門檻拒（含「未通過」）', d2.code === 1 && d2.err.includes('「未通過」'), d2.err);
runLog(['--close', '中止'], ge, 'E');
fs.rmSync(ge, { recursive: true, force: true });
}

done();
