const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const { parseModelsPage, parseAgentsPage, main } = require('../update_data');

const models = (rows, version = '5.1') => JSON.stringify({
  generalEvaluations: [{ name: 'Artificial Analysis Intelligence Index v' + version }],
  initialModels: rows
});
const agent = (fields = {}) => ({
  id: 'fusion', display: { agent: 'GitHub Copilot', model: 'Fusion (Max)' },
  indexScore: 0.6014, indexComponentCount: 3,
  evals: [
    { datasetIndexName: 'frontiercode-v2.0', refDatasetName: 'frontiercode-v2.0', weight: 1 / 3 },
    { datasetIndexName: 'swe-atlas-qna', refDatasetName: 'datasets/swe-atlas-qna', weight: 1 / 3 },
    { datasetIndexName: 'terminal-bench-v4', refDatasetName: 'terminal-bench/terminal-bench@sha256:39d9f44b40420cde8fdcc087579c0d72a7e14fa3656d603c3f0d22fb35e27732', weight: 1 / 3 }
  ],
  mean: { costUsd: 4.13, agentWallTimeSec: 1788 },
  ...fields
});
const agents = (rows, version = '2.1') =>
  'Artificial Analysis Coding Agent Index v' + version + ' · Higher is better ' + JSON.stringify({ rows });

test('only ranks Terminal-Bench 4.1; preserves a measured zero and independent metric coverage', () => {
  const { codList, intelList, costList, speedList } = parseModelsPage(models([
    { name: 'Legacy', scores: { 'terminalbench-hard': .99, 'terminalbench-4-0': .98 }, medianOutputTokensPerSecond: 300 },
    { name: 'Current', intelligenceIndex: 60, intelligenceIndexCostPerTask: 2, outputSpeed: 50, scores: { 'terminalbench-4-0': .97, 'terminalbench-4-1': .44 } },
    { name: 'Measured zero', scores: { 'terminalbench-4-1': 0 }, intelligenceIndexCostPerTask: 1 }
  ]));
  assert.deepEqual(codList, [{ model: 'Current', coding_score: 44 }, { model: 'Measured zero', coding_score: 0 }]);
  assert.deepEqual(intelList, [{ model: 'Current', score: 60 }]);
  assert.deepEqual(costList, [{ model: 'Current', cost_usd: 2 }]);
  assert.deepEqual(speedList, [{ model: 'Current', speed_tps: 50 }]);
  assert.throws(() => parseModelsPage(models([], '5.2')), /评测版本未核实/);
});

test('Agent score is a composite, keeps Copilot distinct, and does not turn missing into zero', () => {
  const result = parseAgentsPage(agents([
    agent(), agent({ id: 'missing', indexScore: null }),
    agent({ id: 'zero', display: { agent: 'Devin Fusion CLI', model: 'Example' }, indexScore: 0, mean: {} })
  ]));
  assert.deepEqual(result.map(r => [r.agent_harness, r.index_score, r.cost_usd]),
    [['GitHub Copilot', .6014 * 100, 4.13], ['Devin Fusion', 0, null]]);
  assert.throws(() => parseAgentsPage(agents([agent()], '2.2')), /评测版本未核实/);
  const mixed = agent();
  mixed.evals[2].refDatasetName = 'legacy-terminal-bench';
  assert.throws(() => parseAgentsPage(agents([mixed])), /不同评测集或权重/);
});

test('upstream failure or an empty ranking leaves the last publication byte-for-byte unchanged', async () => {
  const paths = ['index.html', 'latest_data.json'].map(name => new URL('../' + name, 'file://' + __filename));
  const before = paths.map(path => fs.readFileSync(path));
  await assert.rejects(main({ fetchPage: async () => { throw new Error('offline'); } }), /offline/);
  await assert.rejects(main({ fetchPage: async url => url.endsWith('/models') ? models([]) : agents([agent()]) }), /保留上次快照/);
  assert.deepEqual(paths.map(path => fs.readFileSync(path)), before);
});

test('shows missing Sol 6.1 variants from the official detail source on comparable metrics only', () => {
  const sol = (effort, fields) => ({
    slug: 'gpt-6-1-sol' + (effort === 'max' ? '' : '-' + effort), effort: { slug: effort },
    creator: { slug: 'openai' }, deprecated: true, ...fields
  });
  const detail = JSON.stringify({ initialModels: [
    sol('max', { terminalBench41: .56, terminalBench40: .9, intelligenceIndex: 57,
      intelligenceIndexCostPerTask: .5, headline: { outputSpeed: 43 },
      performanceDataSource: { type: 'firstParty', providerName: 'OpenAI' } }),
    sol('high', { terminalBench41: .51, headline: { outputSpeed: 99 },
      performanceDataSource: { type: 'thirdParty', providerName: 'Other' } }),
    sol('low', { terminalBench40: .3, terminalbenchHard: .8 })
  ] });
  const data = parseModelsPage(models([
    { name: 'GPT-6.1 Sol (High)', intelligenceIndex: 50, outputSpeed: 45 },
    { name: 'GPT-6.2 Sol (max)', intelligenceIndex: 54, outputSpeed: 63,
      intelligenceIndexCostPerTask: 1, scores: { 'terminalbench-4-1': .60 } }
  ]), detail);
  assert.equal(data.codList.find(r => r.model === 'GPT-6.1 Sol (max)').coding_score, .56 * 100);
  assert.equal(data.speedList.find(r => r.model === 'GPT-6.1 Sol (max)').speed_tps, 43);
  assert.equal(data.speedList.find(r => r.model === 'GPT-6.1 Sol (High)').speed_tps, 45);
  assert.equal(data.modelMeta['GPT-6.1 Sol (max)'].deprecated, true);
  assert.equal(data.modelMeta['GPT-6.1 Sol (low)'], undefined);
  assert.equal(data.intelList.some(r => r.model === 'GPT-6.1 Sol (max)'), false);
  assert.equal(data.costList.some(r => r.model === 'GPT-6.1 Sol (max)'), false);
});
