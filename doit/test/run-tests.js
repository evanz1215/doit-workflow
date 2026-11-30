#!/usr/bin/env node
'use strict';
// 用假的 stdin 事件跑每個 hook 與 log.js，確認擋／放行為正確。各段在 doit/test/*.test.js，由 node --test 平行跑。
// 整套：node doit/test/run-tests.js（等同 node --test doit/test/*.test.js）
// 單檔：node doit/test/<檔>.test.js（印每條 ok／FAIL）或 node --test doit/test/<檔>.test.js

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const files = fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.js')).sort().map((f) => path.join(__dirname, f));
const r = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(r.status === null ? 1 : r.status);
