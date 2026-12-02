#!/usr/bin/env bash
# 三個案例共用：在目前目錄建一個有 git 與 npm test 的小 Node 計算機專案
set -eu
git init -q -b main
git config user.email eval@example.com
git config user.name eval
mkdir -p src test

cat > package.json <<'EOF'
{
  "name": "calc",
  "version": "1.0.0",
  "private": true,
  "scripts": { "test": "node --test" }
}
EOF

cat > src/math.js <<'EOF'
'use strict';
function add(a, b) {
  return a + b;
}
module.exports = { add };
EOF

cat > src/cli.js <<'EOF'
'use strict';
const { add } = require('./math');
const ops = { add };
const [op, a, b] = process.argv.slice(2);
if (!ops[op]) {
  console.error(`未知指令：${op}`);
  process.exit(1);
}
console.log(ops[op](Number(a), Number(b)));
EOF

cat > test/math.test.js <<'EOF'
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { add } = require('../src/math');
test('add(1, 2) 是 3', () => assert.strictEqual(add(1, 2), 3));
EOF

cat > test/cli.test.js <<'EOF'
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const cli = path.join(__dirname, '..', 'src', 'cli.js');
test('cli add 1 2 印出 3', () => assert.strictEqual(execFileSync('node', [cli, 'add', '1', '2'], { encoding: 'utf8' }).trim(), '3'));
EOF

printf '# calc\n\n`node src/cli.js add 1 2` 印出 3。測試：`npm test`。\n' > README.md
git add -A
git commit -q -m "初始專案"
