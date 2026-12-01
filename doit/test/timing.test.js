#!/usr/bin/env node
'use strict';
// log.js --timing（[13]）。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { STATE, check, done, runLog } = require('./helpers');

console.log('\n[13] log.js --timing：從時間戳算耗時');
const tt = fs.mkdtempSync(path.join(os.tmpdir(), 'doit-timing-'));
fs.mkdirSync(path.join(tt, STATE, 'tasks'), { recursive: true });
fs.mkdirSync(path.join(tt, STATE, 'archive', 'old'), { recursive: true });
// 舊格式（只到分鐘）與新格式（到秒）混用
const timingTask = [
  '# 任務', '- 狀態：完成', '', '## 紀錄',
  '[2026-11-25 10:00] [紀錄] 任務建立',
  '[2026-11-25 10:05:30] [審查 plan-critic @v1] 結論：可送批准',
  '[2026-11-25 10:06:00] [紀錄] 狀態 → 待批准',
  '[2026-11-25 10:09:00] [紀錄] 狀態 → 實作中',
  '[2026-11-25 10:11:15] [完成] 步驟 1：a',
  '[2026-11-25 10:14:00] [完成] 步驟 2：b',
  '[2026-11-25 10:14:00] [紀錄] 狀態 → 待審查',
  '[2026-11-25 10:20:00] [審查 reviewer @abc1234] 結論：通過',
  '[2026-11-25 10:20:00] [紀錄] 狀態 → 完成',
  '',
].join('\n');
fs.writeFileSync(path.join(tt, STATE, 'tasks', 't1.md'), timingTask);
fs.writeFileSync(path.join(tt, STATE, 'archive', 'old', 't0.md'), timingTask);
fs.writeFileSync(path.join(tt, STATE, 'archive', 'old', 'notes.md'), '# 不是任務檔\n');
fs.mkdirSync(path.join(tt, STATE, 'sessions'), { recursive: true });
fs.writeFileSync(path.join(tt, STATE, 'sessions', 'nosession'), 't1.md\n');
const tm = runLog(['--timing'], tt);
check('--timing 算出總時間與 agent／等使用者', tm.code === 0 && /總 20m00s（agent 17m00s、等使用者 3m00s）/.test(tm.out), tm.out + tm.err);
check('--timing 各階段（秒數正確、等使用者加 *、不列完成）', /探索中 6m00s \| 待批准 3m00s\* \| 實作中 5m00s \| 待審查 6m00s（/.test(tm.out) && !/完成 /.test(tm.out), tm.out);
check('--timing 每步耗時與審查輪數', /步驟：1 2m15s \| 2 2m45s/.test(tm.out) && /審查輪數：plan-critic 1 \| reviewer 1/.test(tm.out), tm.out);
const ta = runLog(['--timing', '--all'], tt);
check('--timing --all 含 archive、略過非任務檔、彙整排序', ta.code === 0 && /合計 2 個任務：總 40m00s/.test(ta.out) && /各階段由多到少：探索中 12m00s（35%）/.test(ta.out) && !/notes\.md/.test(ta.out), ta.out + ta.err);
check('--timing --all 各階段只列 agent 階段，等使用者另列一行', /\n {2}等使用者：待批准 6m00s\n/.test(ta.out) && !/各階段由多到少：[^\n]*待批准/.test(ta.out), ta.out);
// 等使用者很久與只有等待的任務：百分比不被等待稀釋、分母為 0 時不印 NaN
const tw = fs.mkdtempSync(path.join(os.tmpdir(), 'doit-timing-wait-'));
fs.mkdirSync(path.join(tw, STATE, 'tasks'), { recursive: true });
fs.mkdirSync(path.join(tw, STATE, 'sessions'), { recursive: true }); // 讓 log.js 認得專案根目錄
fs.writeFileSync(path.join(tw, STATE, 'tasks', 'long-wait.md'), [
  '# 任務', '- 狀態：完成', '', '## 紀錄',
  '[2026-11-25 10:00:00] [紀錄] 任務建立',
  '[2026-11-25 10:07:00] [紀錄] 狀態 → 待使用者',
  '[2026-11-25 20:07:00] [紀錄] 狀態 → 實作中',
  '[2026-11-25 20:18:00] [紀錄] 狀態 → 待審查',
  '[2026-11-25 20:31:00] [紀錄] 狀態 → 完成',
  '',
].join('\n'));
const twa = runLog(['--timing', '--all'], tw);
const twLine = twa.out.split(/\r?\n/).find((l) => l.includes('各階段由多到少：')) || '';
const twPct = [...twLine.matchAll(/（(\d+)%）/g)].reduce((s, m) => s + Number(m[1]), 0);
check('--timing --all 待使用者 10 小時時 agent 各階段百分比加總 99–101', twa.code === 0 && twPct >= 99 && twPct <= 101 && /\n {2}等使用者：待使用者 10h0m\n/.test(twa.out), `${twPct}\n${twa.out}${twa.err}`);
fs.rmSync(path.join(tw, STATE, 'tasks', 'long-wait.md'));
fs.writeFileSync(path.join(tw, STATE, 'tasks', 'only-wait.md'), [
  '# 任務', '- 狀態：完成', '', '## 紀錄',
  '[2026-11-25 10:00:00] [紀錄] 任務建立',
  '[2026-11-25 10:00:00] [紀錄] 狀態 → 待使用者',
  '[2026-11-25 20:00:00] [紀錄] 狀態 → 完成',
  '',
].join('\n'));
const two = runLog(['--timing', '--all'], tw);
check('--timing --all 沒有 agent 時間時印（無 agent 時間）且沒有 NaN', two.code === 0 && /各階段由多到少：（無 agent 時間）\n/.test(two.out) && !/NaN/.test(two.out), two.out + two.err);
fs.rmSync(tw, { recursive: true, force: true });
// 只刪指標、留 sessions 目錄當根目錄標記：下面的「沒有任務時失敗」才是因為沒有任務
fs.rmSync(path.join(tt, STATE, 'sessions', 'nosession'));
const help = runLog(['--help'], tt);
const timingHelpLine = help.out.split(/\r?\n/).find((l) => l.includes('--timing [--all]')) || '';
check('--help 的 --timing [--all] 行寫明 archive 是使用者手動搬入、不會自動寫入', /手動搬入/.test(timingHelpLine) && /不會自動寫入/.test(timingHelpLine), timingHelpLine);
check('--timing 沒有任務時失敗並提示 --all', runLog(['--timing'], tt).code !== 0);
fs.rmSync(tt, { recursive: true, force: true });

done();
