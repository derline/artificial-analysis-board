const fs = require('fs');
const path = require('path');

const MODELS_URL = 'https://artificialanalysis.ai/leaderboards/models';
const AGENTS_URL = 'https://artificialanalysis.ai/agents/coding-agents';
const INDEX_HTML_PATH = path.join(__dirname, 'index.html');
const DATA_JSON_PATH = path.join(__dirname, 'latest_data.json');
// Match the published benchmark, not a similar legacy field.
const INTELLIGENCE_VERSION = '5.1.1';
const MODEL_CODING_RUNNER = { name: 'mini-swe-agent', version: '3.1.0', context_compaction: true };
const INTELLIGENCE_METHODOLOGY_URL = 'https://artificialanalysis.ai/methodology/intelligence-benchmarking#version-history';
const TERMINAL_BENCH_VERSION = '4.1';
const AGENT_INDEX_VERSION = '2.1';
const AGENT_DATASETS = [
  ['frontiercode-v2.0', 'frontiercode-v2.0'],
  ['swe-atlas-qna', 'datasets/swe-atlas-qna'],
  ['terminal-bench-v4', 'terminal-bench/terminal-bench@sha256:39d9f44b40420cde8fdcc087579c0d72a7e14fa3656d603c3f0d22fb35e27732']
];
const METHOD = {
  intelligence_index: { version: INTELLIGENCE_VERSION, label: `Intelligence Index v${INTELLIGENCE_VERSION} · 综合分 · 越高越好`, source: MODELS_URL },
  coding_index: { version: TERMINAL_BENCH_VERSION, label: `Terminal-Bench ${TERMINAL_BENCH_VERSION} · ${MODEL_CODING_RUNNER.name} ${MODEL_CODING_RUNNER.version}（上下文压缩）· 百分制`, source: MODELS_URL, runner: MODEL_CODING_RUNNER, methodology_source: INTELLIGENCE_METHODOLOGY_URL },
  speed_tokens_per_sec: { label: '模型输出吞吐（tokens/s，非任务耗时）· 越高越快', source: MODELS_URL },
  cost_per_task_usd: { version: INTELLIGENCE_VERSION, label: `Intelligence Index v${INTELLIGENCE_VERSION} · 预估 API 成本（USD/任务）· 越低越省`, source: MODELS_URL },
  coding_agent_leaderboard: { version: AGENT_INDEX_VERSION, label: `Coding Agent Index v${AGENT_INDEX_VERSION}`, source: AGENTS_URL,
    components: ['FrontierCode-AA 2.0', 'Terminal-Bench 4.1', 'SWE-Atlas-QnA-AA'] }
};

const isNonnegative = value => Number.isFinite(value) && value >= 0;
const isFraction = value => isNonnegative(value) && value <= 1;

const FETCH_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
};

async function fetchText(url) {
  const res = await fetch(url, { headers: FETCH_HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

function normalizeHarness(agentName) {
  const raw = String(agentName || '').trim();
  if (!raw) return null;
  // Exact aliases only. In particular, GitHub Copilot Fusion is not Devin.
  const aliases = new Map([
    ['codex', 'Codex Agent CLI'],
    ['antigravity cli', 'Antigravity'],
    ['devin fusion cli', 'Devin Fusion'],
    ['dsh', 'DeepSeek Harness']
  ]);
  return aliases.get(raw.toLowerCase()) || raw;
}

function getBrand(model, creator = '') {
  const n = String(model || '').toLowerCase();
  const c = String(creator || '').toLowerCase();
  if (
    n.includes('kimi') || n.includes('glm') || n.includes('deepseek') ||
    n.includes('minimax') || n.includes('qwen') || n.includes('mimo') ||
    n.includes('step') || n.includes('ernie') || n.includes('hunyuan') ||
    n.includes('doubao') || n.includes('longcat') || n.includes('nanbeige') ||
    n.includes('ling') || n.includes('ring') || n.includes('ming') ||
    ['alibaba', 'deepseek', 'kimi', 'z ai', 'minimax', 'xiaomi', 'stepfun', 'baidu', 'tencent', 'bytedance seed', 'china mobile', 'inclusionai', 'openbmb', 'nanbeige', 'longcat', 'kwaikat'].includes(c)
  ) return 'cn';
  if (n.includes('gemini') || n.includes('gemma') || c === 'google') return 'gemini';
  if (n.includes('gpt') || /\b(sol|terra|luna|astra|o1|o3|o4)\b/.test(n) || c === 'openai') return 'gpt';
  if (n.includes('claude') || n.includes('opus') || n.includes('fable') || n.includes('sonnet') || n.includes('haiku') || c === 'anthropic') return 'claude';
  if (n.includes('muse') || n.includes('llama') || c === 'meta') return 'muse';
  if (n.includes('grok') || c === 'spacexai' || c === 'xai') return 'grok';
  return 'other';
}

function extractJsonArray(html, keyPatterns) {
  let pos = -1;
  for (const k of keyPatterns) {
    pos = html.indexOf(k);
    if (pos !== -1) break;
  }
  if (pos === -1) return null;

  const startPos = html.indexOf('[', pos);
  if (startPos === -1) return null;

  let inString = false, escapeNext = false, depth = 0, arrayEnd = -1;
  for (let i = startPos; i < html.length; i++) {
    const c = html[i];
    if (escapeNext) { escapeNext = false; continue; }
    if (c === '\\') { escapeNext = true; continue; }
    if (c === '"') { inString = !inString; continue; }
    if (!inString) {
      if (c === '[') depth++;
      else if (c === ']') {
        depth--;
        if (depth === 0) { arrayEnd = i; break; }
      }
    }
  }

  if (arrayEnd === -1) return null;
  const rawStr = html.substring(startPos, arrayEnd + 1);
  try {
    return JSON.parse(rawStr.replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
  } catch (e) {
    console.error('JSON 数组解析异常:', e.message);
    return null;
  }
}

function parseModelsPage(html) {
  const evaluations = extractJsonArray(html, ['"generalEvaluations":[', '\\"generalEvaluations\\":[']) || [];
  const indexes = evaluations.map(e => e?.name).filter(n => typeof n === 'string' && /^Artificial Analysis Intelligence Index v[\d.]+$/.test(n));
  if (indexes.length !== 1 || indexes[0] !== `Artificial Analysis Intelligence Index v${INTELLIGENCE_VERSION}`) {
    throw new Error(`模型榜评测版本未核实：${indexes.join(', ') || '未找到版本'}`);
  }
  // 支持新版 initialModels 与旧版 models 键名
  const rawModels = extractJsonArray(html, [
    '"initialModels":[',
    '\\"initialModels\\":[',
    '"models":[',
    '\\"models\\":['
  ]);

  if (!Array.isArray(rawModels)) {
    console.error('未能在 models 页面中找到模型数组数据');
    return { intelList: [], codList: [], speedList: [], costList: [], modelMeta: {} };
  }

  // 不再在模型榜展示 GPT-6.1 Sol；Agent 榜由独立数据源处理。
  const sol61Name = /^GPT-6\.1 Sol(?:\s*\([^)]*\))?$/i;
  const sol61Slug = /^gpt-6-1-sol(?:-(?:max|xhigh|high|medium|low))?$/i;
  const modelsList = rawModels.filter(m => !sol61Slug.test(String(m.slug || '').trim()) &&
    ![m.name, m.shortName].some(name => sol61Name.test(String(name || '').trim())));

  // 统计 shortName 重复次数，避免不同思考档位（如 Instruct vs Reasoning）因 shortName 相同被覆盖
  const shortNameCounts = {};
  modelsList.forEach(m => {
    const baseName = m.shortName || m.name;
    if (baseName) shortNameCounts[baseName] = (shortNameCounts[baseName] || 0) + 1;
  });

  const intelList = [];
  const codList = [];
  const speedList = [];
  const costList = [];
  const modelMeta = {};
  const seenModels = new Set();

  modelsList.forEach(m => {
    const fullName = m.name || m.shortName;
    const baseName = m.shortName || fullName;
    if (!baseName) return;

    let displayName = shortNameCounts[baseName] > 1 && fullName ? fullName : baseName;
    if (seenModels.has(displayName)) return;
    seenModels.add(displayName);

    let hasMetric = false;

    // Intelligence Index and its task cost share the verified index snapshot.
    const hasIntelligence = isNonnegative(m.intelligenceIndex);
    if (hasIntelligence) {
      intelList.push({ model: displayName, score: m.intelligenceIndex });
      hasMetric = true;
    }

    // Older scores remain upstream but must not enter this ranking.
    const terminalScore = m.scores?.['terminalbench-4-1'];
    if (isFraction(terminalScore)) {
      codList.push({ model: displayName, coding_score: terminalScore * 100 });
      hasMetric = true;
    }

    // One official model throughput field; not agent elapsed time.
    if (isNonnegative(m.outputSpeed)) {
      speedList.push({ model: displayName, speed_tps: m.outputSpeed });
      hasMetric = true;
    }

    const cost = typeof m.intelligenceIndexCostPerTask === 'number'
      ? m.intelligenceIndexCostPerTask : m.intelligenceIndexCostPerTask?.cost?.total;
    if (hasIntelligence && isNonnegative(cost)) {
      costList.push({ model: displayName, cost_usd: cost });
      hasMetric = true;
    }

    if (hasMetric) {
      modelMeta[displayName] = {
        creator: m.modelCreatorName || '',
        is_reasoning: m.isReasoning !== false,
        is_open_weights: Boolean(m.isOpenWeights),
        deprecated: Boolean(m.deprecated)
      };
    }
  });

  intelList.sort((a, b) => b.score - a.score);
  codList.sort((a, b) => b.coding_score - a.coding_score);
  speedList.sort((a, b) => b.speed_tps - a.speed_tps);
  costList.sort((a, b) => a.cost_usd - b.cost_usd);

  return { intelList, codList, speedList, costList, modelMeta };
}

function parseAgentsPage(html) {
  const version = /Artificial Analysis Coding Agent Index v([\d.]+)\s*·\s*Higher is better/.exec(html)?.[1];
  if (version !== AGENT_INDEX_VERSION) {
    throw new Error(`Agent 榜评测版本未核实：${version || '未找到版本'}`);
  }
  // 官网 RSC 将默认高亮项放在 rows（8 条），全量组合放在 benchmarkRows（含指向 rows 的 RSC 引用字符串）
  const rows = extractJsonArray(html, [
    '"rows":[',
    '\\"rows\\":['
  ]) || [];
  const benchmarkRows = extractJsonArray(html, [
    '"benchmarkRows":[',
    '\\"benchmarkRows\\":['
  ]) || [];

  const allRows = [...rows, ...benchmarkRows].filter(r => r && typeof r === 'object');

  if (allRows.length === 0) {
    console.error('未能在 coding-agents 页面中找到 rows / benchmarkRows 数组');
    return [];
  }

  const liveEntries = [];
  const seen = new Set();

  allRows.forEach(r => {
    const rawHarness = r.display?.agent || r.agentName;
    const harness = normalizeHarness(rawHarness);
    const model = r.display?.model || '';

    if (!harness || !model) return;

    if (!isFraction(r.indexScore)) return; // Missing is not a zero score.
    if (r.indexComponentCount !== AGENT_DATASETS.length || !Array.isArray(r.evals)) {
      throw new Error(`Agent 榜缺少可核实的评测组件：${harness} / ${model}`);
    }
    const components = r.evals.filter(e => isNonnegative(e?.weight) && e.weight > 0);
    if (components.length !== AGENT_DATASETS.length || !AGENT_DATASETS.every(([slug, dataset]) =>
      components.some(e => e.datasetIndexName === slug && e.refDatasetName === dataset &&
        Math.abs(e.weight - 1 / AGENT_DATASETS.length) < 1e-9))) {
      throw new Error(`Agent 榜出现不同评测集或权重：${harness} / ${model}`);
    }
    const key = r.id || `${harness}||${model}`;
    if (seen.has(key)) return;
    seen.add(key);

    const indexScore = r.indexScore * 100;
    const avgTimeMin = isNonnegative(r.mean?.agentWallTimeSec) ? r.mean.agentWallTimeSec / 60 : null;
    const costUsd = isNonnegative(r.mean?.costUsd) ? r.mean.costUsd : null;

    liveEntries.push({
      agent_harness: harness,
      model,
      index_score: indexScore,
      solve_rate: indexScore, // Legacy JSON alias only; this is not a solve rate.
      avg_time_min: avgTimeMin,
      cost_usd: costUsd,
      brand: getBrand(model)
    });
  });

  liveEntries.sort((a, b) => b.index_score - a.index_score);
  return liveEntries;
}

async function main({ fetchPage = fetchText, now = new Date() } = {}) {
  // Both inputs must be fresh. Do not stamp cached model rows as synchronized
  // beside a fresh agent snapshot if the upstream request fails.
  const [modelsHtml, agentsHtml] = await Promise.all([fetchPage(MODELS_URL), fetchPage(AGENTS_URL)]);
  const { intelList, codList, speedList, costList, modelMeta } = parseModelsPage(modelsHtml);
  const codingAgentLeaderboard = parseAgentsPage(agentsHtml);
  const counts = [intelList, codList, speedList, costList, codingAgentLeaderboard].map(list => list.length);
  if (counts.some(count => count < 5)) {
    throw new Error(`榜单数据异常（综合、编程、吞吐、成本、Agent）：${counts.join(', ')}；保留上次快照。`);
  }

  const beijingParts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(now).reduce((acc, p) => {
    acc[p.type] = p.value;
    return acc;
  }, {});
  const today = `${beijingParts.year}-${beijingParts.month}-${beijingParts.day}`;
  const updatedAt = `${today} ${beijingParts.hour}:${beijingParts.minute}:${beijingParts.second}`;
  const latestData = {
    updated_at: updatedAt,
    source: MODELS_URL,
    agents_source: AGENTS_URL,
    methodology: METHOD,
    coding_agent_leaderboard: codingAgentLeaderboard,
    intelligence_index: intelList,
    coding_index: codList,
    speed_tokens_per_sec: speedList,
    cost_per_task_usd: costList,
    model_meta: modelMeta,
    recent_updates: [
      { date: '2026-12-23', title: '模型综合与任务成本同步至 v5.1.1；模型 Terminal-Bench 4.1 更新运行器，Agent 榜仍为 v2.1。', type: 'Update' },
      { date: '2026-12-19', title: '分开标注模型榜与 Agent 榜口径；模型编程榜只使用 Terminal-Bench 4.1，不混用旧版。', type: 'Update' },
      { date: '2026-09-05', title: '同步官网模型及 Agent 评测。', type: 'Update' },
      { date: '2026-09-01', title: '新增 OpenCode Agent 框架支持。', type: 'Feature' }
    ]
  };

  console.log('读取当前的 index.html...');
  let indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const startMatch = indexHtml.indexOf('const latestData = {');
  const endMarker = 'renderDashboard(latestData);';
  const endMatch = indexHtml.indexOf(endMarker, startMatch);
  if (startMatch === -1 || endMatch === -1) {
    throw new Error('未能在 index.html 中定位 latestData，保留上次快照。');
  }

  const embedded = JSON.stringify(latestData, null, 2).replace(/</g, '\\u003c');
  const newStr = 'const latestData = ' + embedded + ';\n    ' + endMarker;
  indexHtml = indexHtml.substring(0, startMatch) + newStr + indexHtml.substring(endMatch + endMarker.length);
  indexHtml = indexHtml.replace(/<span id="update-date-text">更新(?:日期|时间)：[^<]+<\/span>/, `<span id="update-date-text">更新时间：${updatedAt}</span>`);
  fs.writeFileSync(INDEX_HTML_PATH, indexHtml, 'utf8');

  console.log('正在将最新数据写回 latest_data.json...');
  fs.writeFileSync(DATA_JSON_PATH, JSON.stringify(latestData, null, 2), 'utf8');

  console.log('更新成功！共写入:');
  console.log(`- 编码 Agent 组合: ${codingAgentLeaderboard.length} 条（官网 Coding Agent Index 当日最新基准实测数据）`);
  console.log(`- 智力综合指数: ${intelList.length} 条`);
  console.log(`- 编程能力指数 (Terminal-Bench 4.1): ${codList.length} 条`);
  console.log(`- 输出速度 (t/s): ${speedList.length} 条`);
  console.log(`- 单任务成本 ($): ${costList.length} 条（intelligenceIndexCostPerTask.total）`);
}

module.exports = { parseModelsPage, parseAgentsPage, main };

if (require.main === module) {
  main().catch(err => {
    console.error('数据同步失败:', err.message);
    process.exitCode = 1;
  });
}
