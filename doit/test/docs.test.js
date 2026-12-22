'use strict';
// 結構契約、安全屬性、--ref、禁止殘留字樣與體積預算檢查（不再逐字鎖死自然語言長句）。
// 單檔執行：node doit/test/docs.test.js

const fs = require('fs');
const os = require('os');
const path = require('path');
const { PLUGIN, HOOKS, check, done, runLog } = require('./helpers');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'doit-docs-'));
// evals/ 裡是測試案例的 prompt 與判分句，不是給 agent 照做的規則文件
const walkMd = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === 'evals' ? [] : walkMd(path.join(d, e.name))) : e.name.endsWith('.md') ? [path.join(d, e.name)] : []);

console.log('\n[1] log.js --help 與 plugin.json 版號');
const help = runLog(['--help'], tmp);
check('--help 成功且列出用法、plan-critic、verifier、下一步清空規則',
  help.code === 0 && /用法/.test(help.out) && /plan-critic/.test(help.out) && /verifier/.test(help.out) && /下一步會被清空/.test(help.out));
const pkg = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8'));
check('--help 完成門檻寫明逐條檢查驗收標準與退回舊規則的條件',
  /驗收標準表的每個編號/.test(help.out) && /解析不到驗收標準表時退回至少一行/.test(help.out), help.out);
check('plugin.json 版號格式正確（0.2.54）', pkg.version === '0.2.54', pkg.version);
check('--help 寫明動作選項不能和 --set／紀錄行併用、要分開成兩次呼叫',
  /不能和 --set、--close、紀錄行併用/.test(help.out) && /分開成兩次呼叫/.test(help.out), help.out);
check('--help 寫明結論行可寫 @HEAD、寫入時換成實際短 SHA',
  /\[審查 reviewer @HEAD\] 結論/.test(help.out) && /結論行可寫 @HEAD[^\n]*換成實際短 SHA/.test(help.out), help.out);
check('--help 寫明 --lesson 標題不寫編號會自動配號、重複會被拒',
  /標題不寫編號會自動配號[^\n]*已存在會被拒/.test(help.out), help.out);
check('--help 寫明新版沒寫驗收標準節時沿用前一版', /該版沒寫這節時沿用前一版/.test(help.out), help.out);
const approvalText = fs.readFileSync(path.join(PLUGIN, 'skills', 'go', 'references', 'approval.md'), 'utf8');
check('approval.md 規定新版有改到的小節要整節重寫，並舉只列標準 4 的反例',
  approvalText.includes('有改到的小節要整節重寫') && approvalText.includes('只列 4 會讓 1–3 不再被要求證據'), approvalText);
check('--help 的 --fix 與 --allow 說明都標「（可重複）」',
  /--fix "<意見>"（可重複）/.test(help.out) && /^\s*node log\.js --diff-check .*--allow（可重複）/m.test(help.out), help.out);
const implLines = fs.readFileSync(path.join(PLUGIN, 'skills', 'go', 'references', 'implement.md'), 'utf8').split(/\r?\n/);
check('implement.md 合併去重派工與核對與紀錄寫明 --fix、--allow 可重複帶',
  implLines.some((l) => l.includes('**合併去重派工**') && l.includes('多條意見各帶一次 `--fix`'))
  && implLines.some((l) => l.includes('**核對與紀錄**') && l.includes('多個檔各帶一次 `--allow` 或用逗號分隔')));

console.log('\n[2] agents 結構與權限契約');
for (const agent of ['reviewer', 'plan-critic', 'verifier']) {
  const p = path.join(PLUGIN, 'agents', `${agent}.md`);
  const exists = fs.existsSync(p);
  check(`agents/${agent}.md 存在`, exists);
  if (!exists) continue;
  const text = fs.readFileSync(p, 'utf8');
  const fm = (text.match(/^---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || '';
  check(`${agent} frontmatter name 一致`, new RegExp(`^name:\\s*${agent}\\s*$`, 'm').test(fm));
  const toolsLine = (fm.match(/^tools:\s*(.+)$/m) || [])[1] || '';
  check(`${agent} 工具不含 Edit/Write/MultiEdit/NotebookEdit`, toolsLine !== '' && !/\b(Edit|Write|MultiEdit|NotebookEdit)\b/.test(toolsLine), toolsLine);
  check(`${agent} 規定不讀 .doit/ 且規定 Bash 一次一條指令`, text.includes('.doit/') && text.includes('Bash 一次呼叫只跑一條指令'));
}
const implAgent = fs.readFileSync(path.join(PLUGIN, 'agents', 'implementer.md'), 'utf8');
const implFm = (implAgent.match(/^---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || '';
check('implementer frontmatter name 一致且具備 Edit/Write/Bash',
  /^name:\s*implementer\s*$/m.test(implFm) && ['Edit', 'Write', 'Bash'].every((t) => new RegExp(`^tools:.*\\b${t}\\b`, 'm').test(implFm)));
check('implementer 規定不 commit、不碰 .doit/、Bash 一次一條指令',
  implAgent.includes('git commit') && implAgent.includes('.doit/') && implAgent.includes('Bash 一次呼叫只跑一條指令'));
for (const [agent, ban] of [['implementer', '不讀寫 `.doit/` 下的任何檔案'], ['plan-critic', '不讀 `.doit/` 下的任何檔案'], ['reviewer', '不讀 `.doit/` 下的任何檔案'], ['verifier', '不讀 `.doit/` 下的任何檔案']]) {
  const t = fs.readFileSync(path.join(PLUGIN, 'agents', `${agent}.md`), 'utf8');
  check(`agents/${agent}.md 保留 .doit/ 禁止句並加上派工 prompt 檔的唯一例外`,
    t.includes(ban) && t.includes('派工 prompt 叫你先讀的那一個 `.doit/prompts/` 檔') && t.includes('不列目錄、不讀其他 prompt 檔') && t.includes('讀不到就回報受阻'), agent);
}

console.log('\n[3] skills 結構與觸發限制契約');
const skillsDir = path.join(PLUGIN, 'skills');
const skillNames = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
for (const sk of skillNames) {
  const p = path.join(skillsDir, sk, 'SKILL.md');
  const t = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  check(`skills/${sk}/SKILL.md 存在且 name 一致`, new RegExp(`^---\\r?\\n[\\s\\S]*?^name:\\s*${sk}\\s*$`, 'm').test(t));
  if (sk !== 'go') check(`${sk} 只能由使用者觸發（disable-model-invocation: true）`, /^disable-model-invocation:\s*true\s*$/m.test(t));
}
const explainSkill = fs.readFileSync(path.join(skillsDir, 'explain', 'SKILL.md'), 'utf8');
// 報告格式的每一節是頂層條列，正反例是它底下的縮排子項
const explainItem = (name) => (explainSkill.split(`\n- **${name}**：`)[1] || '').split(/\n(?=- \*\*|\S)/)[0];
const hasAll = (text, words) => words.every((w) => text.includes(w));
check('explain「運作流程」每一步要寫四個要素並附檔案:行，正反例齊全、反例是只有串列，多個入口各寫一段',
  hasAll(explainItem('運作流程'), ['誰觸發', '發生什麼', '讀寫哪些資料', '在哪裡分岔', '`檔案:行`', '反例', '正例', '只有檔案與函式串列', '多個互不相干的入口時，主要的各寫一段']), explainItem('運作流程'));
check('explain 功能類型的「誰在用」只寫誰觸發入口，逐跳歸到運作流程，全文不再有「一行一跳」',
  hasAll(explainItem('誰在用'), ['功能類型只寫誰觸發入口', '寫在「運作流程」']) && !explainSkill.includes('一行一跳'), explainItem('誰在用'));
check('explain「具體走一遍」：典型輸入從入口追到結果、錯誤路徑再追一條、沒有行為寫「無」',
  hasAll(explainItem('具體走一遍'), ['典型輸入', '從入口追到結果', '錯誤路徑再追一條', '寫「無」加原因']), explainItem('具體走一遍'));
check('explain「可能的追問」：3 題、限主流程沒涵蓋的情況、答不出來回頭查、查不到移到不確定的地方、正反例，做法有自問步驟',
  hasAll(explainItem('可能的追問'), ['3 題', '主流程沒涵蓋', '失敗', '併發', '設定不同', '上限', '`檔案:行`', '回頭查', '移到「不確定的地方」', '反例', '正例'])
  && /^\d+\. \*\*自問追問\*\*/m.test(explainSkill), explainItem('可能的追問'));
check('explain 落檔步驟要求 slug 用英文小寫與連字號（中文 slug 會被 log.js 換成一串連字號）',
  /^\d+\. \*\*落檔\*\*：.*slug 用英文小寫與連字號/m.test(explainSkill));
check('explain 做法的自問追問排在落檔之前',
  explainSkill.indexOf('. **自問追問**') > -1 && explainSkill.indexOf('. **自問追問**') < explainSkill.indexOf('. **落檔**'));
check('explain 讀者設定改成讀完能說出怎麼運作，舊句不殘留',
  !explainSkill.includes('寫給之後要改這段程式的人看') && hasAll(explainSkill, ['讀完要能說出它怎麼運作', '改它之前要注意什麼']));
const explainReply = explainSkill.split('\n## 回報格式')[1] || '';
check('explain 回報格式照貼運作流程、具體走一遍、可能的追問三節，不另寫摘要版，參考資料只留報告檔',
  hasAll(explainReply, ['**運作流程**', '**具體走一遍**', '**可能的追問**', '照貼', '不另寫摘要版', '呼叫者清單、依賴、依據只留在報告檔']), explainReply);
check('explain 回報格式：有追問移到不確定的地方時要註明幾題', explainReply.includes('有題目移到「不確定的地方」時註明幾題'), explainReply);
const explainFocus = (explainSkill.match(/^\d+\. \*\*拆出重點\*\*：.*$/m) || [''])[0];
check('explain argument-hint 寫明可帶想知道的重點', /^argument-hint:.*想知道的重點/m.test(explainSkill), explainSkill.split('\n').slice(0, 6).join('\n'));
check('explain 做法「拆出重點」是獨立步驟、排在判斷目標類型之前：先拆開只拿目標判斷，以那一段為主深入，沒帶就照常',
  hasAll(explainFocus, ['先拆開', '只拿目標去判斷', '記在「分析目標」', '以那一段為主深入', '沒帶就照常'])
  && explainSkill.indexOf('. **拆出重點**') < explainSkill.indexOf('. **判斷目標類型**'), explainFocus);
check('explain「分析目標」要記使用者帶的重點', explainItem('分析目標').includes('重點（有帶才寫）'), explainItem('分析目標'));
for (const f of [path.join(PLUGIN, 'README.md'), path.join(PLUGIN, '..', 'README.md')]) {
  check(`${path.basename(path.dirname(f))}/README.md 的 /doit:explain 說明提到可帶想知道的重點`, /\/doit:explain[^\n]*想知道的重點/.test(fs.readFileSync(f, 'utf8')));
}
const mergeSkill = fs.readFileSync(path.join(skillsDir, 'merge', 'SKILL.md'), 'utf8');
check('merge SKILL.md 有 argument-hint、指向 --ref go 與 --guide merge、--new 帶類型=merge 且等級至少中、衝突時以 merging.md 為準',
  /^argument-hint:\s*\S/m.test(mergeSkill) && hasAll(mergeSkill, ['log.js" --ref go', 'log.js" --guide merge', '`--new` 帶 `--set 類型=merge`',
    '--new merge-<來源分支 slug> --set 類型=merge', '等級至少中', '與 go 主流程衝突時以 merging.md 為準（分支、wip commit）']), mergeSkill);
const mergingRef = fs.readFileSync(path.join(skillsDir, 'go', 'references', 'merging.md'), 'utf8');
const MERGING_SOP = [
  '偵測 MERGE_HEAD', '`git fetch` 確認來源最新', '預演用 `git merge-tree --write-tree', '自動合併交集檔', '要查被刪或改名的識別字',
  '對方拆檔搬檔要確認我方功能跟著搬', '「照 develop」指每個衝突區塊', '整檔 `--theirs`／`--ours` 要先說後果，並經使用者同意',
  '產生檔用產生器重產', '測試失敗對照合併前基準分類', '合併中不做 wip commit', '解完一檔就 `git add`', '沒有 Unmerged paths 才拍快照',
  '審查看 `git diff AUTO_MERGE`', '交付檢查的計畫外檔案改用 AUTO_MERGE 判', '階段 5 不另開分支', '`--set 分支=<目前分支>',
  '最低中風險', '合併 commit 訊息寫衝突解法', '`commit=off` 時 MERGE_HEAD 留著，交給使用者', '交付含手動測試清單', '不 push、不 abort、不 reset',
];
check('merging.md 鎖住合併 SOP 關鍵句', hasAll(mergingRef, MERGING_SOP), MERGING_SOP.filter((w) => !mergingRef.includes(w)).join(' ｜ '));
check('merging.md 有 A–E 五類分類表', ['A', 'B', 'C', 'D', 'E'].every((c) => new RegExp(`^\\| ${c} \\| `, 'm').test(mergingRef)));
check('merging.md 正例反例取自真實任務（isLiveGameDesk、voDesks）',
  /^正例（真實任務）：[^\n]*isLiveGameDesk/m.test(mergingRef) && /^反例（同一任務）：/m.test(mergingRef) && /反例（真實任務）：[^\n]*voDesks/.test(mergingRef));
for (const f of [path.join(PLUGIN, 'README.md'), path.join(PLUGIN, '..', 'README.md')]) {
  check(`${path.basename(path.dirname(f))}/README.md 指令清單列出 /doit:merge`, /^\|? ?`?\/doit:merge <來源分支>/m.test(fs.readFileSync(f, 'utf8')));
}
const rootReadme = fs.readFileSync(path.join(PLUGIN, '..', 'README.md'), 'utf8');
const designDoc = fs.readFileSync(path.join(PLUGIN, '..', 'workflow-design.md'), 'utf8');
check('README.md guard-commit 說明補上合併任務例外',
  rootReadme.split(/\r?\n/).some((l) => l.includes('hooks/guard-commit.js') && l.includes('合併任務例外') && l.includes('git merge --no-commit --no-ff')));
check('workflow-design.md hook 表 git merge 那列補上合併任務例外',
  designDoc.split(/\r?\n/).some((l) => l.includes('`git push` / `git merge` 前') && l.includes('合併任務例外') && l.includes('git merge --no-commit --no-ff')));
const goSkill = fs.readFileSync(path.join(skillsDir, 'go', 'SKILL.md'), 'utf8');
check('SKILL.md 階段 5：已在非主幹分支時直接另開、不另外問', !goSkill.includes('問是否沿用') && goSkill.includes('直接從目前分支另開、不另外問'));
check('reporting.md 批准請求列出分支安排',
  fs.readFileSync(path.join(skillsDir, 'go', 'references', 'reporting.md'), 'utf8').includes('分支安排（要開的分支名'));
const tiering = fs.readFileSync(path.join(skillsDir, 'go', 'references', 'tiering.md'), 'utf8');
const ifaceRows = tiering.split(/\r?\n/).filter((l) => l.startsWith('| 改對外介面'));
check('tiering.md 高風險「對外介面」只算破壞相容，每一列都列出五種形式',
  ifaceRows.length > 0 && ifaceRows.every((r) => r.includes('破壞相容') && ['移除', '改名', '語意', '預設值', '收緊輸入驗證'].every((w) => r.includes(w))), ifaceRows.join('\n'));const compat = (tiering.split('## 對外介面：相容與否')[1] || '').split(/\n## /)[0];
const bulletsUnder = (label) => ((compat.split(label)[1] || '').split(/\n\n/)[0].match(/^- /gm) || []).length;
check('tiering.md「對外介面：相容與否」算高與不算高各至少 2 條例子，不算高含旗標可重複帶並寫明照中／低條件判',
  bulletsUnder('**算高**') >= 2 && bulletsUnder('**不算高**') >= 2 && compat.includes('可以重複帶') && compat.includes('照中／低風險條件判'), compat);
check('tiering.md 寫明拿不準是否相容時取高', /拿不準[^\n]*取高/.test(compat), compat);
for (const f of [path.join(skillsDir, 'plan', 'SKILL.md'), path.join(PLUGIN, '..', 'workflow-design.md')]) {
  check(`${path.basename(path.dirname(f))}/${path.basename(f)} 的對外介面寫法改成破壞相容`, fs.readFileSync(f, 'utf8').includes('破壞相容'));
}
const critic = (fs.readFileSync(path.join(skillsDir, 'go', 'references', 'review.md'), 'utf8').split('## 1. 計畫審查')[1] || '').split('\n## ')[0];
check('review.md plan-critic 第 2 輪有條件：blocker 或 major 改到做法／實作步驟才跑，否則記一行理由直接送批准',
  /第 1 輪有 blocker/.test(critic) && /major[^\n]*「做法」或「實作步驟」/.test(critic) && critic.includes('[紀錄] plan-critic 不跑第 2 輪：'), critic);
check('review.md plan-critic 寫明 major 不採納也不跑第 2 輪', /其餘（[^）]*major 不採納/.test(critic), critic);
check('review.md plan-critic 保留最多兩輪與未修 blocker 照常送批准', critic.includes('最多兩輪') && /未修 blocker[^\n]*照常送批准/.test(critic), critic);
check('review.md plan-critic 附兩個歷史例子（review-fixes 要跑、prompt-fix-allow-repeatable 不跑）',
  /20261130-review-fixes[^\n]*要跑/.test(critic) && /20261202-prompt-fix-allow-repeatable[^\n]*不跑/.test(critic), critic);
const tieringRules = (tiering.split('\n## 規則')[1] || '').split('\n## ')[0];
const reviewText = fs.readFileSync(path.join(skillsDir, 'go', 'references', 'review.md'), 'utf8');
const afterGrades = (reviewText.split('\n| minor |')[1] || '').split('**重審條件')[0];
check('tiering.md 寫明為什麼只有破壞相容才算高（出錯落在 repo 外的呼叫者）', /判斷標準是[^\n]*理由：[^\n]*repo 外/.test(compat), compat);
check('tiering.md 寫明為什麼不確定時取高（兩邊代價不對稱）', /不確定時取較高的那一級[^\n]*理由：[^\n]*不對稱/.test(tieringRules), tieringRules);
check('review.md 意見分級表後寫明 blocker／major／minor 處理方式的理由',
  /^理由：/m.test(afterGrades) && ['blocker', 'major', 'minor'].every((w) => afterGrades.includes(w)), afterGrades);
check('review.md 重審條件寫明改或刪既有測試等於改評審、只新增測試才免重審、修 blocker／major 動到其他檔要重審',
  /\*\*重審條件[^\n]*理由：[^\n]*改或刪既有測試等於改評審，只新增測試才免重審[^\n]*blocker／major/.test(reviewText), reviewText);
check('review.md 修正路徑第 3 點用「需要重審」輸出與「不重審：只新增測試」並重跑全部驗收標準',
  reviewText.includes('`需要重審: 是（…）`') && /`需要重審: 否[^\n]*`\[紀錄\] 不重審：只新增測試`[^\n]*重跑全部驗收標準/.test(reviewText), reviewText);
check('SKILL.md 階段 7 依 --diff-check 的需要重審判定，否則記不重審：只新增測試並重跑全部驗收標準',
  goSkill.split(/\r?\n/).some((l) => l.includes('**7 審查**') && l.includes('`需要重審: 是`') && l.includes('`[紀錄] 不重審：只新增測試` 重跑全部驗收標準')));
const refText = (f) => fs.readFileSync(path.join(skillsDir, 'go', 'references', f), 'utf8');
check('implement.md 寫明證據附指紋、改檔讓全部證據過期、審查修正後重跑全部驗收標準',
  implLines.join('\n').includes('證據附工作樹指紋，之後改任何檔就全部過期') && implLines.join('\n').includes('整批修完重跑全部驗收標準，重記每條 `[證據 標準N]`'));
const deliveryText = refText('delivery.md');
check('delivery.md 門檻要最後改檔後的證據、手動確認例外、驗證產生的檔先忽略，交付 commit 失敗改檔後重跑全部驗收標準',
  deliveryText.includes('最後改檔後記的 `[證據 標準N]`') && deliveryText.includes('`[未驗證 標準N]`') &&
  deliveryText.includes('先加進忽略或在記證據前產生') && deliveryText.includes('重跑全部驗收標準並重記證據'), deliveryText);
check('reporting.md 交付回報驗收標準分已驗證與需你手動確認兩組', refText('reporting.md').includes('驗收標準分**已驗證**與**需你手動確認**兩組'));
const uiText = refText('ui-verify.md');
check('ui-verify.md 驗不了記 [未驗證 標準N] 需使用者手動確認，並提醒驗證產生的檔',
  uiText.includes('記 `[未驗證 標準N] 需使用者手動確認：') && uiText.includes('使用者確認「原話」') && uiText.includes('先加進忽略'), uiText);
check('plan-format.md 標籤表有 [未驗證 標準N] 一列', refText('plan-format.md').includes('| `[未驗證 標準N] <原因>` |'));
const statusSkill = fs.readFileSync(path.join(skillsDir, 'status', 'SKILL.md'), 'utf8');
check('status SKILL.md 讀 [未驗證]，已有證據只算 @樹: 等於目前指紋、以完成門檻結果為準',
  statusSkill.includes('`[未驗證 標準N]`') && statusSkill.includes('只算 `@樹:` 等於目前工作樹指紋') && statusSkill.includes('以完成門檻結果為準'), statusSkill);
check('workflow-design.md 重審條件改成只新增測試才免重審',
  fs.readFileSync(path.join(PLUGIN, '..', 'workflow-design.md'), 'utf8').includes('改或刪既有測試等於改評審'));
const PROMPT_AS_IS = '把 `--prompt` 印出的內容原樣當 Agent 的 prompt（一般是一行讀檔指示，退回時是完整 prompt）';
const implText = implLines.join('\n');
for (const [name, t] of [['implement.md', implText], ['review.md', reviewText]]) {
  check(`${name} 寫明 --prompt 輸出原樣當 Agent prompt、讀不到加 --stdout 重派`,
    t.includes(PROMPT_AS_IS) && /讀不到[^\n]*加 `--stdout` 重派/.test(t), name);
}
check('review.md 仍寫明不要手貼或給任務檔路徑', reviewText.includes('不要手貼或給任務檔路徑'));
check('review.md 結論行寫 @HEAD 由 log.js 換、舉出會被拒的寫法、不再叫人手填 rev-parse',
  reviewText.includes('結論行寫 `@HEAD`，由 log.js 換成實際短 SHA') && reviewText.includes('會被拒的寫法') && reviewText.includes('第 2 輪結論')
  && !reviewText.includes('@<sha>') && !reviewText.includes('git rev-parse --short HEAD'), reviewText);
const retroText = fs.readFileSync(path.join(skillsDir, 'go', 'references', 'retro.md'), 'utf8');
check('retro.md 寫明標題不寫編號會自動配號、重複或前綴不符會被拒',
  retroText.includes('標題不寫編號，log.js 會自動配號') && retroText.includes('重複或前綴不符會被拒') && !retroText.includes('### G-002 <標題>'), retroText);
check('approval.md 寫明為什麼只有明確同意才算（批准後 hooks 放行改檔）', /只有明確同意才算[^\n]*理由：[^\n]*hooks/.test(approvalText), approvalText);
const RETRO_RULE = '高風險必做；中／低風險有 `[錯誤]` 才做';
const goRefs = walkMd(path.join(skillsDir, 'go', 'references'));
check('SKILL.md 階段 9 檢討：高風險必做、中／低風險有 [錯誤] 才做',
  goSkill.split(/\r?\n/).some((l) => l.includes('**9 檢討**') && l.includes(RETRO_RULE)));
check('go/SKILL.md 與 references 不再出現「中／高風險必做」，delivery.md 用同一句新條件',
  [path.join(skillsDir, 'go', 'SKILL.md'), ...goRefs].every((f) => !fs.readFileSync(f, 'utf8').includes('中／高風險必做')) &&
  fs.readFileSync(path.join(skillsDir, 'go', 'references', 'delivery.md'), 'utf8').includes(RETRO_RULE));
check('tiering.md 關卡表的檢討列：中風險改成有錯誤時', tiering.includes('| 檢討 | 有錯誤時 | 有錯誤時 | 必做 |'));
const retroWhen = (fs.readFileSync(path.join(skillsDir, 'go', 'references', 'retro.md'), 'utf8').split('## 何時做')[1] || '').split('\n## ')[0];
check('retro.md 何時做：高風險每次完成後、中／低風險有 [錯誤] 行時',
  /^- 高風險：每次任務完成後/m.test(retroWhen) && /^- 中風險與低風險：任務檔有任何 `\[錯誤\]` 行時/m.test(retroWhen), retroWhen);
const wrapUpRule = fs.readFileSync(path.join(skillsDir, 'go', 'references', 'plan-format.md'), 'utf8').split(/\r?\n/).find((l) => l.includes('**機械收尾')) || '';
check('plan-format.md 機械收尾（升版）併進最後一步，附理由與 judgment-rule-whys 反例、正例',
  ['升版', '不單獨成一步', '理由：', '反例', 'judgment-rule-whys', '正例'].every((w) => wrapUpRule.includes(w)), wrapUpRule);
check('SKILL.md 階段 3 plan-critic 寫明第 2 輪有條件', !goSkill.includes('審 ≤ 2 輪') && goSkill.includes('第 2 輪有條件'));
const WAIT_RULES = ['派工後結束回合，等完成通知', '直接回傳結果就直接處理', '等待期間不改檔、不 commit、不進下一階段', '平行派工要等全部回來才處理', '完成通知不算使用者批准'];
for (const [name, t] of [['implement.md', implText], ['review.md', reviewText]]) {
  check(`${name} 不再寫「前景」，寫明四條等待規則與中風險例外`,
    !t.includes('前景') && hasAll(t, WAIT_RULES) && /中風險[^\n]*等 reviewer[^\n]*可跑最後驗證與記證據，仍不改檔/.test(t), t);
}
check('review.md 兩個 --prompt 依序跑（首輪與重審）',
  /依序跑 `log\.js --prompt verifier`、`log\.js --prompt reviewer`（不可平行/.test(reviewText) && reviewText.includes('依序產生重審 prompt'), reviewText);
check('approval.md 寫明完成通知不算批准', approvalText.includes('subagent 的完成通知不算批准'), approvalText);
check('workflow-design.md 第 0 節與階段 7 同步等通知與中風險同時跑',
  !designDoc.includes('前景執行') && /^\| 審查在背景 subagent 跑 \|[^\n]*結束回合等完成通知[^\n]*中風險例外/m.test(designDoc)
  && /^- 審查都在\*\*背景 subagent\*\*跑[^\n]*結束回合等完成通知[^\n]*中風險的審查與最後驗證同時跑/m.test(designDoc));
const stage6 = goSkill.split(/\r?\n/).find((l) => l.includes('**6 驗證**')) || '';
const stage6Order = ['有瀏覽器驗證標準的任務與合併任務除外', '先忽略驗證會產生的檔', '--set 狀態=待審查 --set "下一步=跑最後驗證並等 reviewer"', '派 reviewer', '同一回合跑最後驗證並記證據', '結束回合等通知'].map((w) => stage6.indexOf(w));
check('SKILL.md 階段 6 中風險先設待審查並派 reviewer、再跑最後驗證，瀏覽器驗證與合併任務除外',
  stage6Order.every((n, i) => n > (i ? stage6Order[i - 1] : -1)), stage6);
check('review.md 不再說階段 6 結尾已設待審查', !reviewText.includes('階段 6 結尾已設'));
check('implement.md 寫明改檔前先拍快照與原因', implText.includes('**改檔前先拍快照**（改完才拍，`--diff-check` 看不到先前的改動）'));
check('delivery.md 交付 commit 失敗改了檔要全量重審，指令順序固定',
  /重跑全部驗收標準並重記證據[\s\S]*改了檔還要全量重審：[^\n]*`\[紀錄\] 重審：reviewer`[^\n]*不帶 `--rereview` 重新 `log\.js --prompt reviewer`[^\n]*有新結論才能完成[^\n]*不算修正輪數/.test(deliveryText), deliveryText);
const agentMinor = (a) => (fs.readFileSync(path.join(PLUGIN, 'agents', `${a}.md`), 'utf8').split('\n- **minor**：')[1] || '').split('\n## ')[0];
check('reviewer.md 的 minor 只報會影響行為或日後容易出錯的，命名、措辭不報，違反慣例照報，附正反例',
  hasAll(agentMinor('reviewer'), ['會影響行為或日後容易出錯', '命名、措辭不報', '違反收到的專案慣例的仍照報', '正例', '反例']), agentMinor('reviewer'));
check('plan-critic.md 的 minor 不列「措辭」', agentMinor('plan-critic').includes('步驟粒度') && !agentMinor('plan-critic').includes('措辭'), agentMinor('plan-critic'));
const lineWith = (text, w) => text.split(/\r?\n/).find((l) => l.includes(w)) || '';
const agentText = (a) => fs.readFileSync(path.join(PLUGIN, 'agents', `${a}.md`), 'utf8');
const planFormat = refText('plan-format.md');
const narrowRule = lineWith(planFormat, '**中間步驟只跑受影響的測試**');
check('plan-format.md 非最後一步只跑受影響的測試、整套放最後一步、例外寫理由，附真實正反例',
  hasAll(narrowRule, ['非最後一步', '整套', '放最後一步', '例外要在該欄寫理由', '理由：', '例外正例：speed-up-review', '反例：close-small-gaps']), narrowRule);
const depRule = lineWith(planFormat, '- **依賴**：');
check('plan-format.md 平行條件仍寫明改檔不交集、不跑整套測試與 build、不啟動 dev server、拿不準就依序',
  hasAll(depRule, ['兩兩沒有交集', '整套測試', 'build', 'dev server', '拿不準', '`implement.md`「平行派工」']), depRule);
const implVerify = lineWith(agentText('implementer'), '**跑這一步的驗證**');
check('implementer.md 驗證通過就回報，不重跑也不加跑計畫沒要求的檢查，仍限 2 次驗證並保留紅綠燈規則',
  hasAll(implVerify, ['通過就回報', '不重跑', '不加跑計畫沒要求的檢查', '最多跑 2 次驗證']) && agentText('implementer').includes('**修 bug 先看到紅燈**'), implVerify);
const edgeRule = lineWith(agentText('verifier'), '**邊界輸入**');
check('verifier.md 邊界輸入三類試完就停，結果可疑才往下追',
  hasAll(edgeRule, ['三類', '試完就停', '結果可疑才往下追', '空／null／undefined', '極值', '非法型別或格式']) && !edgeRule.includes('至少三類'), edgeRule);
const blockerRow = lineWith(reviewText, '| blocker |');
check('review.md blocker 先重現再修，成立就必須修', hasAll(blockerRow, ['先重現再修', '成立就必須修', '沒有例外', '修不了停下交使用者', '有爭議的 blocker']), blockerRow);
const disputed = lineWith(reviewText, '- **有爭議的 blocker**');
check('review.md 有爭議的 blocker：要有反證、拿不準照修、不改檔交使用者、記已定的決定後重派、又提同一條就停',
  hasAll(disputed, ['重現不出來不等於不成立', '反例：', '反證', '拿不準就照修', '整批先不改檔', '待使用者', '`[紀錄] 已定的決定：', '重派提出的審查者', '不算修正輪數', '又提同一條就停下', 'plan-critic', '批准請求']), disputed);
check('workflow-design.md 第 0 節與階段 7 同步 blocker 先重現、不成立交使用者決定',
  /^\| 審查意見 blocker／major 必須修 \|[^\n]*先重現再修[^\n]*使用者決定/m.test(designDoc) && /^- blocker 先重現再修[^\n]*反證[^\n]*使用者決定[^\n]*重派/m.test(designDoc));
const reportingText = refText('reporting.md');
check('reporting.md 沒有 TodoWrite，三份文件不要求回報沒內容的階段',
  !reportingText.includes('TodoWrite') && [reportingText, refText('preflight.md'), goSkill].every((t) => !/無阻擋型疑問|低風險，跳過|無疑問輸出一行|無疑問一行/.test(t)));
check('reporting.md 仍保留實作每步一行、批准與交付卡片規則',
  hasAll(reportingText, ['**每步一行**「實作 N／總步數」', '**批准請求（階段 4）**', '**交付回報（階段 8，最後一則訊息']), reportingText);
const STAGE_EMOJI = ['🧰', '🔍', '❓', '📝', '✋', '🔨', '🧪', '👀', '📦', '💡'];
check('go/SKILL.md 或 references 涵蓋十個階段 emoji',
  STAGE_EMOJI.every((e) => (goSkill + walkMd(path.join(skillsDir, 'go', 'references')).map((f) => fs.readFileSync(f, 'utf8')).join('\n')).includes(e)));

console.log('\n[4] --ref 參考檔讀取與路徑穿越防線');
const refsDir = path.join(skillsDir, 'go', 'references');
const refNames = fs.readdirSync(refsDir).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).sort();
const refList = runLog(['--ref'], tmp);
check('--ref 列出所有參考檔與 go/status/abort',
  refList.code === 0 && [...refNames, 'go', 'status', 'abort'].every((n) => refList.out.includes(n)), refList.out + refList.err);
for (const ref of refNames) {
  const r = runLog(['--ref', ref], tmp);
  check(`--ref ${ref} 印出全文`, r.code === 0 && r.out === fs.readFileSync(path.join(refsDir, `${ref}.md`), 'utf8'), r.err);
}
const refGo = runLog(['--ref', 'go'], tmp);
check('--ref go 印出主流程 SKILL.md 全文', refGo.code === 0 && refGo.out === goSkill, refGo.err);
const refMerge = runLog(['--ref', 'merge'], tmp);
check('--ref merge 印出 skills/merge/SKILL.md 全文（參考檔叫 merging 不佔名）', refMerge.code === 0 && refMerge.out === mergeSkill, refMerge.err);
const refMerging = runLog(['--ref', 'merging'], tmp);
check('--ref merging 印出 references/merging.md 全文', refMerging.code === 0 && refMerging.out === mergingRef, refMerging.err);
const refBad = runLog(['--ref', '../../README'], tmp);
check('--ref 拒絕路徑穿越', refBad.code !== 0 && /可用名稱/.test(refBad.err) && !refBad.out);
const noRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'doit-noref-'));
const refNoRepo = runLog(['--ref', refNames[0]], noRepo);
check('--ref 不需要在 git repo 裡', refNoRepo.code === 0 && refNoRepo.out.length > 0, refNoRepo.err);
fs.rmSync(noRepo, { recursive: true, force: true });

console.log('\n[5] 規則一致性與禁止殘留字樣掃描');
const statusFiles = [...walkMd(PLUGIN), ...fs.readdirSync(HOOKS).filter((f) => f.endsWith('.js')).map((f) => path.join(HOOKS, f))];
const missingNext = statusFiles.flatMap((f) => fs.readFileSync(f, 'utf8').split(/\r?\n/).map((l, i) => [l, i])
  .filter(([l]) => (l.match(/--set "?狀態=/g) || []).length > (l.match(/下一步=/g) || []).length)
  .map(([, i]) => `${path.relative(PLUGIN, f)}:${i + 1}`));
check('doit/ 下所有 .md 與 hooks/*.js 的 --set 狀態= 同一行皆帶下一步=', statusFiles.length > 5 && missingNext.length === 0, missingNext.join(', '));

const pluginMds = walkMd(PLUGIN);
const bannedInPlugin = [
  ['/doit:doit', '殘留舊指令 /doit:doit'],
  ['在 reviewer 之前', '殘留舊串行審查說法'],
  ['在 reviewer 前', '殘留舊串行審查說法'],
  ['先 `doit:verifier` 再 `doit:reviewer`', '殘留舊串行審查說法'],
  ['verifier（實跑）→ reviewer', '殘留舊串行審查說法'],
  ['才呼叫 reviewer', '殘留舊串行審查說法'],
  ['只動測試', '殘留舊重審條件'],
  ['重跑受影響步驟驗證並記', '殘留舊證據範圍'],
];
const bannedHits = pluginMds.flatMap((f) => {
  const txt = fs.readFileSync(f, 'utf8');
  return bannedInPlugin.filter(([s]) => txt.includes(s)).map(([s, why]) => `${path.relative(PLUGIN, f)}（${why}：${s}）`);
});
check('doit/ 下無禁止殘留字樣', bannedHits.length === 0, bannedHits.join(' ｜ '));

const skillAgentMds = ['skills', 'agents'].flatMap((d) => walkMd(path.join(PLUGIN, d)));
const legacyHits = skillAgentMds.flatMap((f) => fs.readFileSync(f, 'utf8').split(/\r?\n/).map((l, i) => [l, i])
  .filter(([l]) => l.includes('.doit/ACTIVE') || l.includes('舊格式任務'))
  .map(([, i]) => `${path.relative(PLUGIN, f)}:${i + 1}`));
check('doit/skills 與 doit/agents 無 .doit/ACTIVE 與「舊格式任務」殘留', legacyHits.length === 0, legacyHits.join(', '));

const codeFiles = [
  ...fs.readdirSync(HOOKS).filter((f) => f.endsWith('.js')).map((f) => path.join(HOOKS, f)),
  ...fs.readdirSync(path.join(PLUGIN, 'tools')).filter((f) => f.endsWith('.js')).map((f) => path.join(PLUGIN, 'tools', f)),
];
const wtCodeHits = codeFiles.filter((f) => /\b(mainRoot|worktreeOf)\b|\.doit\/worktrees/.test(fs.readFileSync(f, 'utf8')))
  .map((f) => path.relative(PLUGIN, f));
check('doit/hooks 與 doit/tools 無內建 worktree 殘留函式或路徑', wtCodeHits.length === 0, wtCodeHits.join(', '));

console.log('\n[5b] go skill eval 案例格式（claude plugin eval 讀的版面）');
const evalsDir = path.join(skillsDir, 'go', 'evals');
const EVAL_CASES = ['medium-feature-stops-for-approval', 'question-does-not-start-task', 'resume-after-interrupt'];
const PROMPT_KEYS = new Set(['tags', 'max_turns', 'timeout_seconds', 'allowed_tools']);
const caseProblems = (name) => {
  const dir = path.join(evalsDir, name);
  const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : null);
  const out = [];
  const prompt = read('prompt.md');
  const front = prompt && prompt.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n\s*\S/);
  if (!front) out.push('prompt.md 缺設定區塊或 prompt');
  else for (const k of front[1].split(/\r?\n/).map((l) => l.split(':')[0].trim()).filter(Boolean)) if (!PROMPT_KEYS.has(k)) out.push(`prompt.md 未知設定鍵 ${k}`);
  const yaml = read('case.yaml') || '';
  if (!/^schema_version: "1\.1"$/m.test(yaml)) out.push('case.yaml 缺 schema_version: "1.1"');
  if (!new RegExp(`^name: ${name}$`, 'm').test(yaml)) out.push('case.yaml 的 name 與資料夾不同');
  if (!/^expected_outcome: \|/m.test(yaml)) out.push('case.yaml 缺 expected_outcome');
  const script = yaml.match(/^\s+scaffold_script: (\S+)$/m);
  if (!script || read(script[1]) === null) out.push('case.yaml 沒指到存在的 scaffold_script');
  const gDir = path.join(dir, 'graders');
  const graders = fs.existsSync(gDir) ? fs.readdirSync(gDir).filter((f) => /^\d\d-.+\.md$/.test(f)) : [];
  if (graders.length === 0) out.push('graders/ 沒有 NN-*.md');
  for (const g of graders) if (!/^---\r?\ntype: llm\r?\nfocus: trace\r?\nweight: 1\r?\n---\r?\n\s*\S/.test(fs.readFileSync(path.join(gDir, g), 'utf8'))) out.push(`graders/${g} 區塊格式不對`);
  return out.map((p) => `${name}：${p}`);
};
const evalProblems = EVAL_CASES.flatMap(caseProblems);
check('go evals 三個案例格式正確', evalProblems.length === 0, evalProblems.join(' ｜ '));

console.log('\n[6] Prompt 體積預算紅線（移除 worktree 後再收緊）');
const KB = 1024;
const skillSize = fs.statSync(path.join(PLUGIN, 'skills', 'go', 'SKILL.md')).size;
check(`體積預算 skills/go/SKILL.md ≤ 8.5 KB（目前 ${(skillSize / KB).toFixed(1)} KB）`, skillSize <= 8.5 * KB, `${skillSize}`);
const preSize = fs.statSync(path.join(refsDir, 'preflight.md')).size;
check(`體積預算 references/preflight.md ≤ 4.0 KB（目前 ${(preSize / KB).toFixed(1)} KB）`, preSize <= 4.0 * KB, `${preSize}`);
for (const f of fs.readdirSync(refsDir).filter((x) => x.endsWith('.md')).sort()) {
  const size = fs.statSync(path.join(refsDir, f)).size;
  check(`體積預算 references/${f} ≤ 7.5 KB（目前 ${(size / KB).toFixed(1)} KB）`, size <= 7.5 * KB, `${size}`);
}
for (const f of fs.readdirSync(path.join(PLUGIN, 'agents')).filter((x) => x.endsWith('.md')).sort()) {
  const size = fs.statSync(path.join(PLUGIN, 'agents', f)).size;
  check(`體積預算 agents/${f} ≤ 7.5 KB（目前 ${(size / KB).toFixed(1)} KB）`, size <= 7.5 * KB, `${size}`);
}

fs.rmSync(tmp, { recursive: true, force: true });
done();
