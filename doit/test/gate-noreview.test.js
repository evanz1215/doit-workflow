#!/usr/bin/env node
'use strict';
// 完成門檻（[22g]）：不重審行的實際比對與空白寫法。

const fs = require('fs');
const path = require('path');
const { check, done, git, GATE, mkVerify } = require('./helpers');

const { gv, L, vFile, vText, W, clean, start, must, dispatch, rejected, passed } = mkVerify('doit-gaten-');
const { EV, RV, NF, MJ, NRR } = GATE;
const CLOSE = ['--close', '完成'];
const OLD_TEST = 'test(1);\ntest(2);\n';
W('test/old.test.js', OLD_TEST);
git(['add', '-A'], gv);
git(['commit', '-q', '-m', 'base'], gv);

console.log('\n[22g] 不重審行：log.js 實際比對派工當下與目前的內容');
start();
dispatch();
must(RV);
W('README.md', '# 改了\n');
rejected('派工後改 README.md → 拒絕記不重審、任務檔不變、指向重新派工', [NRR, EV], ['README.md', '--prompt reviewer']);
must('--snapshot', 'r1');
W('test/new.test.js', 'test(9);\n');
rejected('改動在快照之前、快照後只新增測試檔 → 仍拒絕，只列 README.md', [NRR], ['README.md'], ['new.test.js']);
rejected('--close 完成 同一次帶不重審行也拒絕', [...CLOSE, NRR, EV], ['README.md']);

start();
dispatch();
must(NF, MJ('缺測試'));
W('test/new.test.js', 'test(9);\n');
W('test/old.test.js', `${OLD_TEST}test(3);\n`);
must('[紀錄] 已修正 reviewer major：缺測試 → 補測試', NRR, EV);
passed('新測試檔加上只附加在既有測試檔檔尾 → 可記不重審並完成');

// 被拒時任務檔不變，所以共用一個任務；每個案例還原工作目錄後各自重新派工
start([], RV);
const denyCase = (name, act, has) => { clean(); dispatch(); act(); rejected(name, [NRR], [has]); };
denyCase('改既有測試的內容 → 拒絕', () => W('test/old.test.js', 'test(1);\ntest(99);\n'), 'test/old.test.js');
denyCase('刪測試檔 → 拒絕', () => fs.rmSync(path.join(gv, 'test/old.test.js')), 'test/old.test.js');
denyCase('改名測試檔 → 拒絕並列出舊檔', () => fs.renameSync(path.join(gv, 'test/old.test.js'), path.join(gv, 'test/moved.test.js')), 'test/old.test.js');
denyCase('既有測試檔改成 binary → 拒絕', () => W('test/old.test.js', `${OLD_TEST}\0\0`), 'test/old.test.js');
denyCase('派工當下的 tree 已不存在 → 拒絕', () => fs.writeFileSync(vFile(), vText().replace(/(派工 reviewer @樹:)[0-9a-f]{12}/g, '$1aaaaaaaaaaaa')), '--prompt reviewer');

start([], RV);
W('README.md', '# 舊任務\n');
must(NRR, EV);
passed('沒有派工行的舊任務照舊可記不重審');

console.log('\n[22g] 不重審行：空白寫法不同，寫入檢查與判讀一致');
for (const line of ['[紀錄]不重審：只新增測試', '[紀錄]  不重審： 只新增測試']) {
  start();
  must(NF, MJ('a'), '[紀錄] 已修正 reviewer major：a → 補測試', line, EV);
  const r = L('--resume-check');
  check(`「${line}」：附指紋、--resume-check 認得`, new RegExp(`只新增測試 @樹:[0-9a-f]{12}\n`).test(vText()) && r.out.includes('已記 [紀錄] 不重審'), r.out);
  rejected(`「${line}」：自己寫 @樹: 被拒`, [`${line} @樹:0123456789ab`], ['不能自己寫']);
  passed(`「${line}」：完成門檻認得`);
}

fs.rmSync(gv, { recursive: true, force: true });

done();
