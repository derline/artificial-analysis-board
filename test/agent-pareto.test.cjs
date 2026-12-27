/**
 * No-dependency regression: node test/agent-pareto.test.cjs [index.html]
 * Optional DOM/browser coverage: node test/agent-pareto.test.cjs [index.html] --browser
 * Browser mode needs playwright and Chromium (set CHROMIUM_PATH if necessary).
 * The December 26 fixture is pinned to commit 1bea4ff05d0136bc9ac879b9b95ee969da8b5d82.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const args = process.argv.slice(2);
const file = path.resolve(args.find(x => !x.startsWith('--')) || path.join(__dirname, '..', 'index.html'));
const html = fs.readFileSync(file, 'utf8');
const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const context = vm.createContext({});
vm.runInContext(script.replace(/\brenderDashboard\(latestData\);\s*$/, ''), context);
const classify = vm.runInContext('classifyAgentPareto', context);
const dominates = vm.runInContext('agentDominates', context);
const complete = vm.runInContext('hasCompleteAgentMetrics', context);
const latest = JSON.parse(vm.runInContext('JSON.stringify(latestData)', context));
const row = (score, time, cost, harness = 'A', model = 'model') =>
  ({agent_harness: harness, model, index_score: score, avg_time_min: time, cost_usd: cost});
const count = (map, status) => [...map.values()].filter(x => x === status).length;
let passed = 0;
function test(name, fn) {
  fn();
  console.log('PASS', name);
  passed++;
}
// Independent oracle: minimize [-score,time,cost]; identity is never used for equality.
function oracle(rows, scope) {
  const vector = x => [-x.index_score, x.avg_time_min, x.cost_usd];
  const valid = x => [x.index_score, x.avg_time_min, x.cost_usd].every(Number.isFinite) &&
    x.avg_time_min >= 0 && x.cost_usd >= 0;
  return rows.map(b => {
    if (!valid(b)) return 'missing';
    const v = vector(b);
    return rows.some(a => valid(a) && (scope === 'global' || a.agent_harness === b.agent_harness) &&
      vector(a).every((x,i) => x <= v[i]) && vector(a).some((x,i) => x < v[i])) ? 'dominated' : 'front';
  });
}
test('严格支配：三维均不差，任意一维严格改善', () => {
  const base = row(10, 5, 3);
  for (const better of [row(11,5,3), row(10,4,3), row(10,5,2), row(11,4,2)]) {
    assert.equal(dominates(better, base), true);
    assert.equal(dominates(base, better), false);
  }
  for (const tradeoff of [row(11,6,3),row(10,4,4),row(9,5,2)]) {
    assert.equal(dominates(tradeoff, base), false);
    assert.equal(dominates(base,tradeoff), false);
  }
});
test('完全并列保留；被第三项支配时两个并列均剔除；显示精度不改变判断', () => {
  const a = row(10,5,3), b = row(10,5,3);
  assert.equal(dominates(a,b), false);
  assert.equal(count(classify([a,b],'global'),'front'),2);
  const c = row(10.0001,5,3);
  assert.deepEqual([...classify([a,b,c],'global').values()],['dominated','dominated','front']);
});
test('缺失/错误类型/非有限值/负耗时成本不参与；0 是有效值', () => {
  const good = row(0,0,0);
  assert.equal(complete(good),true);
  const invalid = [];
  for (const key of ['index_score','avg_time_min','cost_usd']) {
    for (const value of [null,undefined,NaN,Infinity,-Infinity,'0','',false]) {
      invalid.push({...good,[key]:value});
    }
  }
  invalid.push(row(99,-1,0),row(99,0,-1));
  for (const r of invalid) {
    assert.equal(complete(r),false);
    assert.equal(dominates(r,good),false);
    assert.equal(dominates(good,r),false);
  }
  const map = classify([good,...invalid],'global');
  assert.equal(map.get(good),'front');
  assert.equal(count(map,'missing'),invalid.length);
});
test('空集、单项、跨 Harness 与组内比较', () => {
  const a = row(11,4,2,'A'), b = row(10,5,3,'B');
  assert.equal(classify([],'global').size,0);
  assert.equal(classify([b],'global').get(b),'front');
  assert.equal(classify([a,b],'global').get(b),'dominated');
  assert.equal(classify([a,b],'harness').get(b),'front');
  assert.equal(classify([b],'global').get(b),'front'); // exclusion of dominator
});

// Actual 2026-12-26 19:01:33 snapshot (only the five data fields used by this feature).
const fixture26 = [
  [60.2203282828283, 58.68480004887583, 10.9217991165689, "Perplexity CLI", "Gemini 4 Carbon (high) + Claude Opus 5.5 critic (max)"],
  [60.1443523949169, 29.788114559121667, 4.13317635473009, "GitHub Copilot", "Copilot Fusion (max)"],
  [59.7972770717932, 65.22359354431417, 10.923574164270978, "Claude Code", "Claude Opus 5.6 (Max, Default Fallback)"],
  [59.7458824807212, 24.28509697331733, 3.1102066880239922, "Claude Code", "Claude Opus 5.6 (Xhigh, Default Fallback)"],
  [58.8079094710547, 30.479308728413166, 6.864887618650215, "Antigravity", "Gemini 4 Neon (Xhigh)"],
  [58.714458564135995, 18.220779127294502, 2.0646599688936, "Claude Code", "Claude Opus 5.6 (High, Default Fallback)"],
  [58.4719045291626, 53.256890303120834, 15.469299652229711, "Claude Code", "Claude Fable 5.2 (Xhigh, Default Fallback)"],
  [58.403088954056706, 54.92985083179467, 8.75258496053315, "Devin Fusion", "Claude Opus 5.5 Max + GPT-6 Luna High"],
  [58.2357078853046, 31.315992288476163, 7.506833848955203, "Claude Code", "Claude Fable 5.2 (High, Default Fallback)"],
  [58.158632290648406, 65.32009895776767, 12.613182516098568, "Claude Code", "Claude Opus 5.5 (Max, Default Fallback)"],
  [57.6145652764201, 14.9097463506028, 1.6390013027293497, "Claude Code", "Claude Opus 5.6 (Medium, Default Fallback)"],
  [57.4741663951342, 13.381195478078267, 1.5609660142908475, "Claude Code", "Claude Opus 5.6 (Low, Default Fallback)"],
  [57.2853668404475, 42.109673800731336, 3.927239950190337, "Claude Code", "Claude Sonnet 5.6 (Max, Default Fallback)"],
  [57.1679493863365, 24.143022314995836, 1.6781186259059755, "Claude Code", "Claude Sonnet 5.6 (Xhigh, Default Fallback)"],
  [56.3314945150429, 86.78795991546284, 11.39857189877927, "Claude Code", "Claude Sonnet 5.5 (Max, Default Fallback)"],
  [55.7395478983382, 129.46003862369216, 44.22449825671103, "Claude Code", "Claude Fable 5.2 (Max, Default Fallback)"],
  [55.465927826653605, 33.5912204463995, 9.750051288560172, "Antigravity", "Gemini 4 Carbon (High)"],
  [55.2875931356577, 22.6715441742695, 6.19719049464992, "Codex Agent CLI", "GPT-6.3 Astra (Max)"],
  [55.2474562832627, 23.292004280257835, 4.096955485713061, "Antigravity", "Gemini 4 Neon (High)"],
  [54.477460356250695, 33.721078729951834, null, "Muse Code", "Muse Wonder Full (Max)"],
  [53.616106495058105, 14.369885439294384, 3.3477724256660575, "Codex Agent CLI", "GPT-6.3 Astra (Xhigh)"],
  [53.605715216683, 17.62065820842833, 0.9984793296201674, "Claude Code", "Claude Sonnet 5.6 (High, Default Fallback)"],
  [53.578635005973695, 10.516844954699316, 2.1484115453991723, "Codex Agent CLI", "GPT-6.3 Astra (High)"],
  [53.4983471814923, 37.21177786919366, 0.521124278045916, "GitHub Copilot", "MAI Code 2.1 (Max)"],
  [53.470227815792306, 25.112457027714502, 5.116919949371592, "Codex Agent CLI", "GPT-6.2 Astra (Max)"],
  [53.121247963506, 16.53917141939103, 3.1979110852488017, "Codex Agent CLI", "GPT-6.2 Astra (Xhigh)"],
  [53.0999198979038, 25.990572982513335, 7.625489243747186, "Codex Agent CLI", "GPT-6 Astra (Max)"],
  [53.04187058759639, 15.129312573313785, 2.89038509425835, "Claude Code", "Claude Fable 5.2 (Medium, Default Fallback)"],
  [52.489956554795306, 36.34521312045183, 11.704592829641319, "Claude Code", "Claude Fable 5.1 (Max, Default Fallback)"],
  [52.31665933528839, 32.029915705894, 4.417812157884281, "Antigravity", "Gemini 4 Hydrogen (Xhigh)"],
  [52.2778597806017, 15.789337298613367, 2.371803913771108, "Codex Agent CLI", "GPT-6.2 Astra (High)"],
  [52.159890300858, 21.899552028348, 1.5065869065928608, "Codex Agent CLI", "GPT-6.1 Sol (Max)"],
  [52.10861518409911, 12.02307213895225, 1.02371159179429, "Devin Fusion", "Gemini 4 Neon Medium + GPT-6.2 Sol High"],
  [51.2576110568046, 31.820175959867502, 0.4988379997734843, "Claude Code", "SubQ Savant 1.5"],
  [50.409854730096704, 18.9978055130155, 2.247800444490646, "Antigravity", "Gemini 4 Hydrogen (High)"],
  [50.226058976865495, 15.3958387662467, 0.6567977370490614, "Claude Code", "Claude Sonnet 5.6 (Medium, Default Fallback)"],
  [50.1167394373846, 15.69405165906375, 1.7177862539556878, "Antigravity", "Gemini Helium (Xhigh)"],
  [49.9572059302704, 8.061565566507367, 1.0543284135146012, "Codex Agent CLI", "GPT-6.3 Astra (Medium)"],
  [49.7854108287173, 12.597077825295967, 0.8980194131553201, "Codex Agent CLI", "GPT-6.2 Sol (Xhigh)"],
  [49.0562984685565, 11.588663725969367, 1.202238571568918, "Codex Agent CLI", "GPT-6.2 Astra (Medium)"],
  [48.9892345497991, 19.378939278990668, 0.4341931151733205, "DeepSeek Harness", "DeepSeek V4.1 Flash 1214 (Max)"],
  [48.6481600955794, 28.092153923192498, 1.5308471982459535, "Codex Agent CLI", "GPT-6.1 Terra (Max)"],
  [48.638030574562805, 41.808818499963834, 2.9446441852492624, "Kimi Code CLI", "Kimi K3.1 Pro (Max)"],
  [48.6171442923862, 17.5229413182, 1.2157296114476108, "Codex Agent CLI", "GPT-6.2 Sol (Max)"],
  [48.488712392744596, 12.91570550713225, 0.5137490205116599, "Claude Code", "Claude Sonnet 5.6 (Low, Default Fallback)"],
  [47.962684913652694, 13.353895800296867, 2.4949967536178352, "Claude Code", "Claude Fable 5.2 (Low, Default Fallback)"],
  [47.4561426088845, 24.54872122253, 0.633322160007934, "Mistral Vibe", "Mistral 5 Flash (Max)"],
  [47.455238405561, 10.589595049056884, 0.7638440246776945, "Codex Agent CLI", "GPT-6.2 Sol (High)"],
  [46.8800048875855, 13.81992139359545, 1.2708935938235189, "Antigravity", "Gemini Helium (High)"],
  [46.8391186054089, 17.362450275152998, 1.88134596456052, "Claude Code", "Claude Opus 5.5 (Medium, Default Fallback)"],
  [46.5357966764418, 16.77670239401183, 0.36208106930806583, "DeepSeek Harness", "DeepSeek V4.1 Flash 1214 (High)"],
  [45.9441226783969, 20.329540823331836, 0.07741274074281282, "Muse Code", "Muse Ember 1.1 (Max)"],
  [45.4992429673075, 37.79063472833166, 9.467052129776631, "Antigravity", "Gemini 4 Argon (High)"],
  [45.3516511893125, 8.4322842637848, 0.5717863807280066, "Codex Agent CLI", "GPT-6.2 Sol (Medium)"],
  [44.475184642120105, 27.205655934796003, 7.591950058121872, "Muse Code", "Muse Wonder (Max)"],
  [41.6536021505377, 26.525392388490665, 0.41957585276725023, "Mistral Vibe", "Mistral 5 Nano (Max)"],
  [41.6396947974367, 36.63264487391834, 15.3499017442707, "Grok Build", "Grok 4.7 (Xhigh)"],
  [40.5885380688606, 49.0395181845335, 1.34308297720647, "Mistral Vibe", "Mistral Large 4 (High)"],
  [40.117560280221596, 52.78676819811017, 5.409056202392271, "OpenCode", "GLM-5.3 (Max)"],
  [39.6886187140219, 19.85259308316133, 0.21644309772897935, "Muse Code", "Muse Ember (Max)"],
  [39.070087161942, 23.43973478195933, 2.4990118262476013, "Kimi Code CLI", "Kimi K3.1 Pro (High)"],
  [38.964939991311, 35.331282245393, 0.500877470644618, "GitHub Copilot", "MAI Code 2"],
  [37.1599956554795, 7.19545300496, 0.32526370956583217, "Codex Agent CLI", "GPT-6.2 Sol (Low)"],
  [36.8337115781471, 31.444245550034335, 0.320957200254155, "DeepSeek Harness", "DeepSeek V4.1 Flash 1017 (Max)"],
  [36.8214624742044, 45.565265300857995, 0.5474760528192402, "ZCode", "GLM-5.3-Flash (Max)"],
  [36.7706495058108, 24.443544365247497, 4.33726857901732, "Muse Code", "Muse Spark 1.3 (Max)"],
  [35.7861713913327, 59.5142494248035, 5.992552436899545, "Claude Code", "Step 5 Preview"],
  [35.7851900727707, 35.12592942100217, 2.254089901127452, "Muse Code", "Muse Glimmer 1.5 (Xhigh)"],
  [35.578306180080396, 7.8215194458021, 0.7041831624949644, "Codex Agent CLI", "GPT-6.2 Astra (Low)"],
  [34.3735934614967, 32.138872509594165, 15.4677409426659, "Claude Code", "ERNIE 5.5 Flash Preview"],
  [34.3639114260888, 6.058438773940116, 0.5203116861696314, "Codex Agent CLI", "GPT-6.3 Astra (Low)"],
  [33.7893803627675, 8.340543681438033, 0.629383737860705, "Antigravity", "Gemini Helium (Medium)"],
  [32.7277079939177, 81.4400559596865, 4.02533866949029, "Claude Code", "Qwen3.8 Max"],
  [29.6112186379928, 43.05157260463049, 1.02273104493918, "Mistral Vibe", "Mistral Large 4 (Medium)"],
  [29.5910380688606, 77.431077575486, 2.25403965932735, "Claude Code", "Claude Haiku 5.5 (Max)"],
  [29.4875293255132, 11.11612729671265, 0.6310842190464638, "Claude Code", "Claude Sonnet 5.5 (Medium, Default Fallback)"],
  [25.893788421853, 23.527090340230334, 0.19217143913196935, "Codex Agent CLI", "GPT-6 Luna (Max)"],
  [15.4770250896058, 40.450987337985495, 0.37187672512526615, "Mirror", "Beam 1.0"],
  [13.7695576735093, 3.862571766500133, 0.2235714534443355, "Antigravity", "Gemini Helium (Low)"],
].map(args => row(...args));
function checkSnapshot(rows, localTotal) {
  assert.equal(rows.length,79);
  assert.equal(rows.filter(complete).length,78);
  const global = classify(rows,'global'), local = classify(rows,'harness');
  assert.equal(count(global,'front'),24);
  assert.equal(count(global,'dominated'),54);
  assert.equal(count(global,'missing'),1);
  assert.equal(count(local,'front'),localTotal);
  const codex = rows.filter(x => x.agent_harness === 'Codex Agent CLI');
  assert.equal(count(classify(codex,'global'),'front'),11);
  const x = codex.find(r => r.model === 'GPT-6.2 Sol (Xhigh)');
  const m = codex.find(r => r.model === 'GPT-6.2 Sol (Max)');
  assert.equal(dominates(x,m),true);
  assert.equal(global.get(x),'front');
  assert.equal(global.get(m),'dominated');
  assert.equal(local.get(x),'front');
  assert.equal(local.get(m),'dominated');
  assert.equal(count(global,'missing'),1);
  assert.equal(global.get(rows.find(r => r.model === 'Muse Wonder Full (Max)')),'missing');
}
test('12-26 历史快照：24 全局前沿 / 47 组内前沿 / Codex 11', () => checkSnapshot(fixture26,47));
test('当前 HTML 数据与独立 oracle 一致；12-27 版本快照 24/48/11', () => {
  const rows = latest.coding_agent_leaderboard;
  for (const scope of ['global','harness']) {
    assert.deepEqual([...classify(rows,scope).values()],oracle(rows,scope));
    const reduced = rows.filter(r => r.agent_harness !== 'Claude Code');
    assert.deepEqual([...classify(reduced,scope).values()],oracle(reduced,scope));
    assert.deepEqual([...classify([...rows].reverse(),scope).values()],oracle([...rows].reverse(),scope));
  }
  if (latest.updated_at === '2026-12-27 10:38:39') checkSnapshot(rows,48);
});

test('页面渲染及事件联动（DOM stub，无浏览器依赖）', () => {
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, {
      value: id === 'pareto-scope' ? 'global' : id === 'pareto-filter' ? 'all' : '',
      innerHTML: '', textContent: '', style: {}, querySelectorAll: () => []
    });
    return elements.get(id);
  };
  const dom = vm.createContext({document:{getElementById:get,addEventListener(){}}});
  vm.runInContext(script,dom);
  const exec = code => vm.runInContext(code,dom);
  const rows = fixture26;
  dom.fixtureRows = rows;
  exec('latestData.coding_agent_leaderboard = fixtureRows; renderDashboard(latestData)');
  function verify(candidates, scope, mode, harness='ALL') {
    const status = oracle(candidates,scope);
    const expected = candidates.filter((r,i)=>(harness==='ALL'||r.agent_harness===harness) &&
      (mode==='all'||mode===status[i]));
    const rendered = get('agent-leaderboard-body').innerHTML;
    const visibleStatuses = [...rendered.matchAll(/<tr data-pareto="([^"]+)"/g)].map(m=>m[1]);
    assert.deepEqual(visibleStatuses,expected.map(r=>status[candidates.indexOf(r)]));
    assert.match(get('pareto-summary').textContent,new RegExp('显示 '+expected.length+'$'));
    if (!expected.length) assert.match(rendered,/暂无符合/);
    const buttons = get('harness-filter-buttons').innerHTML;
    const counts = new Map([...buttons.matchAll(/data-harness="([^"]+)"[^>]*>[\s\S]*?<span class="filter-count">(\d+)<\/span>/g)]
      .map(m=>[m[1],Number(m[2])]));
    assert.equal(counts.get('ALL'),candidates.filter((r,i)=>mode==='all'||status[i]===mode).length);
    if (harness!=='ALL') assert.equal(counts.get(harness),expected.length);
    for (const r of expected) {
      const name=r.model.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
      assert.ok(rendered.includes(name),r.model+' must render');
    }
  }
  const other = get('intel-list').innerHTML;
  verify(rows,'global','all');
  get('pareto-filter').value='front'; exec('renderAgentSection()');
  verify(rows,'global','front');
  exec("selectHarnessFilter('Codex Agent CLI')");
  verify(rows,'global','front','Codex Agent CLI');
  get('pareto-scope').value='harness'; exec('renderAgentSection()');
  verify(rows,'harness','front','Codex Agent CLI');
  get('pareto-filter').value='dominated'; exec('renderAgentSection()');
  verify(rows,'harness','dominated','Codex Agent CLI');
  get('pareto-filter').value='missing'; exec('renderAgentSection()');
  verify(rows,'harness','missing','Codex Agent CLI');
  exec("selectHarnessFilter('ALL')");
  verify(rows,'harness','missing');
  get('pareto-filter').value='front'; get('pareto-scope').value='global'; exec('renderAgentSection()');
  exec("toggleExcludeOption('agent','harness:Claude Code','Claude Code',true)");
  verify(rows.filter(r=>r.agent_harness!=='Claude Code'),'global','front');
  exec("removeExcludedItem('agent','harness:Claude Code')");
  verify(rows,'global','front');
  exec("toggleExcludeOption('agent','model:GPT-6.2 Sol (Xhigh)','GPT-6.2 Sol (Xhigh)',true)");
  verify(rows.filter(r=>r.model!=='GPT-6.2 Sol (Xhigh)'),'global','front');
  exec("removeExcludedItem('agent','model:GPT-6.2 Sol (Xhigh)')");
  exec("toggleExcludeOption('agent','family:gpt','OpenAI (GPT)',true)");
  const withoutGPT=JSON.parse(exec("JSON.stringify(latestData.coding_agent_leaderboard.filter(r=>getModelFamily(r.model)!=='gpt'))"));
  verify(withoutGPT,'global','front');
  exec("removeExcludedItem('agent','family:gpt')");
  verify(rows,'global','front');
  assert.equal(get('intel-list').innerHTML,other);
  // DOM rendering of missing and invalid score/time/cost must not throw.
  exec("rawDashboardData={coding_agent_leaderboard:[{agent_harness:'Synthetic',model:'Missing score',index_score:null,avg_time_min:0,cost_usd:0},{agent_harness:'Synthetic',model:'Bad time',index_score:12,avg_time_min:'4',cost_usd:0}]}");
  get('pareto-filter').value='missing'; exec('renderAgentSection()');
  assert.equal((get('agent-leaderboard-body').innerHTML.match(/data-pareto="missing"/g)||[]).length,2);
  assert.match(get('agent-leaderboard-body').innerHTML,/\$0\.00/);
});

async function browserTest() {
  const { chromium } = require('playwright');
  const executablePath = process.env.CHROMIUM_PATH || undefined;
  const browser = await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:1000}});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://**/*',route=>route.abort());
    await page.goto(pathToFileURL(file).href);
    const table = page.locator('#agent-leaderboard-body');
    const dataRows = table.locator('tr[data-pareto]');
    const scope = page.locator('#pareto-scope');
    const filter = page.locator('#pareto-filter');
    const exactHarness = name => page.locator('#harness-filter-buttons button[data-harness="'+name+'"]');
    const rows = fixture26;
    await page.evaluate(rows => { latestData.coding_agent_leaderboard = rows; renderDashboard(latestData); }, rows);
    const expected = (candidates, scopeName, mode, harnessName='ALL') => {
      const status = oracle(candidates,scopeName);
      return candidates.filter((r,i)=>(harnessName==='ALL'||r.agent_harness===harnessName) &&
        (mode==='all'||mode===status[i]));
    };
    const check = async (candidates, scopeName, mode, harnessName='ALL') => {
      const wanted=expected(candidates,scopeName,mode,harnessName);
      assert.equal(await dataRows.count(),wanted.length);
      const actual = await dataRows.evaluateAll(rs=>rs.map(r=>[
        r.cells[1].textContent.trim(),r.cells[2].childNodes[0].textContent.trim(),r.dataset.pareto]));
      const statuses=oracle(candidates,scopeName);
      assert.deepEqual(actual,wanted.map(r=>[r.agent_harness,r.model,statuses[candidates.indexOf(r)]]));
      assert.equal(await exactHarness('ALL').locator('.filter-count').innerText(),String(expected(candidates,scopeName,mode).length));
      if (harnessName!=='ALL') {
        assert.equal(await exactHarness(harnessName).locator('.filter-count').innerText(),String(wanted.length));
        assert.equal(await exactHarness(harnessName).evaluate(el=>el.classList.contains('active')),true);
      }
      assert.match(await page.locator('#pareto-summary').innerText(),new RegExp('显示 '+wanted.length+'$'));
      if (!wanted.length) assert.match(await table.innerText(),/暂无符合/);
    };
    const metricsBefore = await page.locator('#intel-list').innerHTML();
    await check(rows,'global','all');
    await filter.selectOption('front');
    await check(rows,'global','front');
    await exactHarness('Codex Agent CLI').click();
    await check(rows,'global','front','Codex Agent CLI');
    await scope.selectOption('harness');
    await check(rows,'harness','front','Codex Agent CLI');
    await filter.selectOption('dominated');
    await check(rows,'harness','dominated','Codex Agent CLI');
    await filter.selectOption('missing');
    await check(rows,'harness','missing','Codex Agent CLI');
    await exactHarness('ALL').click();
    await check(rows,'harness','missing');
    await filter.selectOption('front');
    await scope.selectOption('global');
    // Use existing UI exclusions and removal, not an alternative filter implementation.
    await page.locator('#agent-exclude-btn').click();
    await page.locator('#agent-exclude-menu input[data-key="harness:Claude Code"]').check();
    const reduced = rows.filter(r=>r.agent_harness!=='Claude Code');
    await check(reduced,'global','front');
    await page.locator('#agent-excluded-tags [data-key="harness:Claude Code"]').click();
    await check(rows,'global','front');
    // Existing model/family exclusion handlers and restoration.
    const name='GPT-6.2 Sol (Xhigh)';
    await page.evaluate(name=>toggleExcludeOption('agent','model:'+name,name,true),name);
    await check(rows.filter(r=>r.model!==name),'global','front');
    await page.evaluate(name=>removeExcludedItem('agent','model:'+name),name);
    await page.evaluate(()=>toggleExcludeOption('agent','family:gpt','OpenAI (GPT)',true));
    const withoutGPT=await page.evaluate(()=>latestData.coding_agent_leaderboard.filter(r=>getModelFamily(r.model)!=='gpt'));
    // Cross-realm objects have different identity; check() uses identities from its own input.
    await check(withoutGPT,'global','front');
    await page.evaluate(()=>removeExcludedItem('agent','family:gpt'));
    await check(rows,'global','front');
    assert.equal(await page.locator('#intel-list').innerHTML(),metricsBefore);
    assert.deepEqual(errors,[]);
    console.log('PASS actual Chromium: status/scope, harness counts, empty state, exclusions, other rankings unaffected');
    if (process.env.PARETO_SCREENSHOT) {
      await page.screenshot({path:process.env.PARETO_SCREENSHOT});
    }
    // Small viewport: filter bar wraps without its own horizontal overflow.
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.locator('.pareto-bar').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    await filter.selectOption('missing');
    await check(rows,'global','missing');
    assert.deepEqual(errors,[]);
    console.log('PASS mobile filter bar and interaction');
  } finally { await browser.close(); }
}
(async()=>{
  if(args.includes('--browser')) await browserTest();
  console.log(`Passed ${passed} core regression groups${args.includes('--browser')?' + Chromium integration':''}.`);
})().catch(e=>{console.error(e);process.exitCode=1;});
