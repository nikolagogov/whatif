import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { buildCausalityIndex, resolveCausalPath } from '../src/lib/causality/engine.mjs';
import { validateCausalScenario } from '../src/lib/causality/scenario-validation.mjs';
import { composeCausalScenario } from '../src/lib/causality/composition.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const currentGraph = JSON.parse(readFileSync(resolve(ROOT, 'src/data/content-graph.json'), 'utf8'));

function makeGraph(overrides = {}) {
  const nodes = [
    { id: 'divergence-a', kind: 'divergence', label: 'Divergence A' },
    { id: 'event-a', kind: 'timeline-event', label: 'Event A', time: { label: '2000', year: 2000 } },
    { id: 'state-a', kind: 'world-state', label: 'State A', world: 'world-a', divergence: 'divergence-a', time: { label: '2001', year: 2001 }, variables: [{ key: 'power', value: 1, status: 'SIMULATED' }] },
    { id: 'transition-a', kind: 'world-transition', label: 'Transition A', world: 'world-a', fromStateId: 'state-a', toStateId: 'state-b', time: { label: '2002', year: 2002 }, changes: [{ key: 'power', from: 1, to: 2, status: 'SIMULATED' }] },
    { id: 'state-b', kind: 'world-state', label: 'State B', world: 'world-a', divergence: 'divergence-a', time: { label: '2002', year: 2002 }, variables: [{ key: 'power', value: 2, status: 'SIMULATED' }] },
    { id: 'event-late', kind: 'timeline-event', label: 'Late event', time: { label: '2010', year: 2010 } },
    { id: 'event-early', kind: 'timeline-event', label: 'Early event', time: { label: '1990', year: 1990 } },
    { id: 'event-unknown', kind: 'timeline-event', label: 'Undated event', time: { label: 'An uncertain period', precision: 'unknown' } },
    { id: 'event-alt', kind: 'timeline-event', label: 'Alternative event', time: { label: '2000', year: 2000 } },
    { id: 'state-alt', kind: 'world-state', label: 'Alternative state', world: 'world-a', divergence: 'divergence-a', time: { label: '2001', year: 2001 }, variables: [{ key: 'power', value: 1, status: 'SIMULATED' }] },
  ];
  const edges = [
    { id: 'r-divergence-event', type: 'causes', from: 'divergence-a', to: 'event-a' },
    { id: 'r-event-state-a', type: 'STATE_CAUSED_BY', from: 'state-a', to: 'event-a' },
    { id: 'r-state-transition', type: 'TRANSITION_FROM_STATE', from: 'transition-a', to: 'state-a' },
    { id: 'r-transition-state', type: 'TRANSITION_TO_STATE', from: 'transition-a', to: 'state-b' },
    { id: 'r-late-early', type: 'results_in', from: 'event-late', to: 'event-early' },
    { id: 'r-event-unknown', type: 'results_in', from: 'event-a', to: 'event-unknown' },
    { id: 'r-divergence-alt', type: 'causes', from: 'divergence-a', to: 'event-alt' },
    { id: 'r-alt-state', type: 'STATE_CAUSED_BY', from: 'state-alt', to: 'event-alt' },
  ];
  return {
    nodes: nodes.map((node) => ({ ...node, ...(overrides.nodes?.[node.id] ?? {}) })),
    edges: edges.map((edge) => ({ ...edge, ...(overrides.edges?.[edge.id] ?? {}) })),
  };
}

function pathFrom(graph, nodeIds, relationIds) {
  const index = buildCausalityIndex(graph);
  return {
    nodes: nodeIds.map((id) => index.nodes.get(id)),
    edges: relationIds.map((id) => index.arcs.find((arc) => arc.id === id)),
    decisions: [],
  };
}

test('accepts a chronological scenario with a consistent World Transition', () => {
  const graph = makeGraph();
  const scenario = pathFrom(graph,
    ['divergence-a', 'event-a', 'state-a', 'transition-a', 'state-b'],
    ['r-divergence-event', 'r-event-state-a', 'r-state-transition', 'r-transition-state']);
  const result = validateCausalScenario(graph, scenario);
  assert.equal(result.valid, true, result.errors.map((entry) => entry.message).join('\n'));
  assert.equal(result.summary.worldStateCount, 2);
  assert.equal(result.summary.transitionCount, 1);
  assert.equal(result.summary.chronologyChecks, 3);
});

test('rejects a causal path that moves from a later event to an earlier event', () => {
  const graph = makeGraph();
  const scenario = pathFrom(graph, ['event-late', 'event-early'], ['r-late-early']);
  const result = validateCausalScenario(graph, scenario);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((entry) => entry.code === 'CHRONOLOGY_REVERSAL'));
});

test('reports unknown dates without inventing chronology', () => {
  const graph = makeGraph();
  const scenario = pathFrom(graph, ['event-a', 'event-unknown'], ['r-event-unknown']);
  const result = validateCausalScenario(graph, scenario);
  assert.equal(result.valid, true);
  assert.ok(result.warnings.some((entry) => entry.code === 'UNKNOWN_NODE_TIME'));
});

test('rejects relation IDs or endpoints that do not match the canonical causal graph', () => {
  const graph = makeGraph();
  const scenario = pathFrom(graph, ['event-late', 'event-early'], ['r-late-early']);
  scenario.edges[0] = { ...scenario.edges[0], to: 'event-a' };
  const result = validateCausalScenario(graph, scenario);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((entry) => entry.code === 'RELATION_PROVENANCE_MISMATCH'));
  assert.ok(result.errors.some((entry) => entry.code === 'DISCONTINUOUS_SCENARIO_PATH'));
});

test('rejects repeated nodes and disconnected paths', () => {
  const graph = makeGraph();
  const scenario = pathFrom(graph, ['event-a', 'state-a', 'event-a'], ['r-event-state-a', 'r-event-state-a']);
  const result = validateCausalScenario(graph, scenario);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((entry) => entry.code === 'REPEATED_SCENARIO_NODE'));
  assert.ok(result.errors.some((entry) => entry.code === 'REPEATED_RELATION'));
});

test('rejects World States from different worlds or divergences', () => {
  const graph = makeGraph({
    nodes: {
      'state-b': { world: 'world-b', divergence: 'divergence-b' },
    },
  });
  const scenario = pathFrom(graph, ['state-a', 'transition-a', 'state-b'], ['r-state-transition', 'r-transition-state']);
  const result = validateCausalScenario(graph, scenario);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((entry) => entry.code === 'CROSS_WORLD_STATE_PATH'));
  assert.ok(result.errors.some((entry) => entry.code === 'CROSS_DIVERGENCE_STATE_PATH'));
});

test('warns when World State variables change without an explicit transition on the path', () => {
  const graph = makeGraph();
  graph.edges.push({
    id: 'r-state-a-event-late', type: 'STATE_CAUSED_BY', from: 'state-a', to: 'event-late',
  });
  graph.edges.push({
    id: 'r-state-b-event-early', type: 'STATE_CAUSED_BY', from: 'state-b', to: 'event-early',
  });
  const scenario = pathFrom(graph,
    ['state-a', 'event-late', 'event-early', 'state-b'],
    ['r-state-a-event-late', 'r-late-early', 'r-state-b-event-early']);
  const result = validateCausalScenario(graph, scenario);
  assert.ok(result.warnings.some((entry) => entry.code === 'STATE_CHANGE_WITHOUT_TRANSITION'));
});

test('rejects a World Transition whose declared values contradict its World States', () => {
  const graph = makeGraph({
    nodes: {
      'transition-a': {
        changes: [{ key: 'power', from: 9, to: 2, status: 'SIMULATED' }],
      },
    },
  });
  const scenario = pathFrom(graph,
    ['state-a', 'transition-a', 'state-b'],
    ['r-state-transition', 'r-transition-state']);
  const result = validateCausalScenario(graph, scenario);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((entry) => entry.code === 'STATE_TRANSITION_VALUE_MISMATCH'));
});

test('rejects a declared transition that omits a changed state variable', () => {
  const graph = makeGraph({
    nodes: {
      'transition-a': { changes: [] },
    },
  });
  const scenario = pathFrom(graph,
    ['state-a', 'transition-a', 'state-b'],
    ['r-state-transition', 'r-transition-state']);
  const result = validateCausalScenario(graph, scenario);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((entry) => entry.code === 'UNDECLARED_STATE_CHANGE'));
});


test('validates an existing Alexander causal path without treating legacy BC year encoding as a reversal', () => {
  const scenario = resolveCausalPath(
    currentGraph,
    'divergence-alexander-survives',
    'world-state-alexander-west-after-arabian-campaign',
  );
  assert.ok(scenario, 'expected the existing explicit Alexander path to resolve');
  const result = validateCausalScenario(currentGraph, scenario);
  assert.equal(result.valid, true, result.errors.map((entry) => entry.message).join('\n'));
  assert.ok(result.warnings.some((entry) => entry.code === 'TIME_LABEL_VALUE_MISMATCH'));
  assert.ok(!result.errors.some((entry) => entry.code === 'CHRONOLOGY_REVERSAL'));
});


test('validates a scenario returned directly by Causal Scenario Composition', () => {
  const graph = makeGraph();
  const registry = {
    schemaVersion: 1,
    branchSets: [{
      id: 'root-choice',
      label: 'Initial divergence',
      splitNodeId: 'divergence-a',
      branches: [
        {
          id: 'state-transition',
          label: 'State transition',
          assumption: 'The explicit state transition occurs.',
          pathRelationIds: ['r-divergence-event', 'r-event-state-a', 'r-state-transition', 'r-transition-state'],
        },
        {
          id: 'alternative-state',
          label: 'Alternative state',
          assumption: 'The alternative event leads to its state.',
          pathRelationIds: ['r-divergence-alt', 'r-alt-state'],
        },
      ],
    }],
  };
  const scenario = composeCausalScenario(graph, registry, { 'root-choice': 'state-transition' });
  const result = validateCausalScenario(graph, scenario);
  assert.equal(result.valid, true, result.errors.map((entry) => entry.message).join('\n'));
  assert.deepEqual(result.summary, {
    nodeCount: 5,
    relationCount: 4,
    worldStateCount: 2,
    transitionCount: 1,
    chronologyChecks: 3,
    decisionCount: 1,
  });
});


test('validates the existing Arabian Campaign World Transition against both stored World States', () => {
  const scenario = resolveCausalPath(
    currentGraph,
    'world-state-alexander-west-initial',
    'world-state-alexander-west-after-arabian-campaign',
  );
  assert.ok(scenario, 'expected the existing World Transition path to resolve');
  const result = validateCausalScenario(currentGraph, scenario);
  assert.equal(result.valid, true, result.errors.map((entry) => entry.message).join('\n'));
  assert.equal(result.summary.transitionCount, 1);
  assert.ok(!result.errors.some((entry) => entry.code === 'STATE_TRANSITION_VALUE_MISMATCH'));
  assert.ok(!result.errors.some((entry) => entry.code === 'UNDECLARED_STATE_CHANGE'));
});
