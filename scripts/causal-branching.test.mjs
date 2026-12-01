import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveBranchSet,
  validateBranchRegistry,
  resolveBranchScenario,
} from '../src/lib/causality/branching.mjs';

const graph = {
  nodes: [
    { id: 'divergence-test', kind: 'divergence', label: 'Test divergence' },
    { id: 'event-a', kind: 'timeline-event', label: 'Outcome A' },
    { id: 'event-b', kind: 'timeline-event', label: 'Outcome B' },
    { id: 'state-a', kind: 'world-state', label: 'World A' },
    { id: 'state-b', kind: 'world-state', label: 'World B' },
  ],
  edges: [
    { id: 'cause-a', type: 'causes', from: 'divergence-test', to: 'event-a' },
    { id: 'cause-b', type: 'causes', from: 'divergence-test', to: 'event-b' },
    { id: 'state-a-cause', type: 'STATE_CAUSED_BY', from: 'state-a', to: 'event-a' },
    { id: 'state-b-cause', type: 'STATE_CAUSED_BY', from: 'state-b', to: 'event-b' },
  ],
};

const validRegistry = {
  schemaVersion: 1,
  branchSets: [{
    id: 'test-alternatives',
    label: 'Two possible outcomes',
    splitNodeId: 'divergence-test',
    branches: [
      {
        id: 'branch-a',
        label: 'Outcome A',
        assumption: 'The first outcome occurs.',
        pathRelationIds: ['cause-a', 'state-a-cause'],
        terminalNodeId: 'state-a',
      },
      {
        id: 'branch-b',
        label: 'Outcome B',
        assumption: 'The second outcome occurs.',
        pathRelationIds: ['cause-b', 'state-b-cause'],
        terminalNodeId: 'state-b',
      },
    ],
  }],
};

test('accepts two explicit alternatives that share a split node', () => {
  const result = validateBranchRegistry(graph, validRegistry);
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.summary, {
    branchSetCount: 1,
    rootBranchSetCount: 1,
    nestedBranchSetCount: 0,
    branchCount: 2,
    pathRelationCount: 4,
  });
});

test('resolves each branch using only its listed canonical relations', () => {
  const resolved = resolveBranchSet(graph, validRegistry, 'test-alternatives');
  assert.equal(resolved.branches.length, 2);
  assert.deepEqual(
    resolved.branches.map((branch) => branch.nodes.map((node) => node.id)),
    [
      ['divergence-test', 'event-a', 'state-a'],
      ['divergence-test', 'event-b', 'state-b'],
    ],
  );
  assert.deepEqual(
    resolved.branches.map((branch) => branch.edges.map((edge) => edge.id)),
    [['cause-a', 'state-a-cause'], ['cause-b', 'state-b-cause']],
  );
});

test('rejects a branch path that is disconnected or uses a missing relation', () => {
  const registry = structuredClone(validRegistry);
  registry.branchSets[0].branches[0].pathRelationIds = ['cause-a', 'cause-b'];
  const result = validateBranchRegistry(graph, registry);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((error) => error.code === 'DISCONNECTED_BRANCH_PATH'));
});

test('rejects alternatives that reuse the same first causal relation', () => {
  const registry = structuredClone(validRegistry);
  registry.branchSets[0].branches[1].pathRelationIds = ['cause-a', 'state-b-cause'];
  const result = validateBranchRegistry(graph, registry);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((error) => error.code === 'SAME_FIRST_RELATION'));
});

test('does not infer branch sets when the registry is empty', () => {
  const result = validateBranchRegistry(graph, { schemaVersion: 1, branchSets: [] });
  assert.equal(result.valid, true);
  assert.equal(result.summary.branchSetCount, 0);
  assert.ok(result.warnings.some((warning) => warning.code === 'NO_BRANCH_SETS_DEFINED'));
});


test('supports a nested split on a selected parent alternative', () => {
  const nestedGraph = structuredClone(graph);
  nestedGraph.nodes.push({ id: 'event-a1', kind: 'timeline-event', label: 'A1' }, { id: 'event-a2', kind: 'timeline-event', label: 'A2' });
  nestedGraph.edges.push(
    { id: 'cause-a1', type: 'results_in', from: 'event-a', to: 'event-a1' },
    { id: 'cause-a2', type: 'results_in', from: 'event-a', to: 'event-a2' },
  );
  const registry = structuredClone(validRegistry);
  registry.branchSets.push({
    id: 'nested-a-outcomes', label: 'Later outcomes of A', splitNodeId: 'event-a',
    parent: { branchSetId: 'test-alternatives', branchId: 'branch-a' },
    branches: [
      { id: 'a1', label: 'A1', assumption: 'A1 follows.', pathRelationIds: ['cause-a1'] },
      { id: 'a2', label: 'A2', assumption: 'A2 follows.', pathRelationIds: ['cause-a2'] },
    ],
  });
  const result = validateBranchRegistry(nestedGraph, registry);
  assert.equal(result.valid, true);
  assert.equal(result.summary.rootBranchSetCount, 1);
  assert.equal(result.summary.nestedBranchSetCount, 1);
  const scenario = resolveBranchScenario(nestedGraph, registry, { 'test-alternatives': 'branch-a', 'nested-a-outcomes': 'a2' });
  assert.deepEqual(scenario.branches.map((branch) => branch.terminalNodeId), ['state-a', 'event-a2']);
});

test('rejects a nested split outside its declared parent alternative', () => {
  const registry = structuredClone(validRegistry);
  registry.branchSets.push({
    id: 'invalid-nested', label: 'Invalid nested set', splitNodeId: 'event-b',
    parent: { branchSetId: 'test-alternatives', branchId: 'branch-a' },
    branches: [
      { id: 'x', label: 'X', assumption: 'X.', pathRelationIds: ['state-a-cause'] },
      { id: 'y', label: 'Y', assumption: 'Y.', pathRelationIds: ['state-a-cause'] },
    ],
  });
  const result = validateBranchRegistry(graph, registry);
  assert.ok(result.errors.some((error) => error.code === 'SPLIT_OUTSIDE_PARENT_PATH'));
});

test('requires a selected parent alternative before resolving a nested choice', () => {
  const nestedGraph = structuredClone(graph);
  nestedGraph.nodes.push({ id: 'event-a1', kind: 'timeline-event', label: 'A1' }, { id: 'event-a2', kind: 'timeline-event', label: 'A2' });
  nestedGraph.edges.push(
    { id: 'cause-a1', type: 'results_in', from: 'event-a', to: 'event-a1' },
    { id: 'cause-a2', type: 'results_in', from: 'event-a', to: 'event-a2' },
  );
  const registry = structuredClone(validRegistry);
  registry.branchSets.push({
    id: 'nested-a-outcomes', label: 'Later outcomes of A', splitNodeId: 'event-a',
    parent: { branchSetId: 'test-alternatives', branchId: 'branch-a' },
    branches: [
      { id: 'a1', label: 'A1', assumption: 'A1 follows.', pathRelationIds: ['cause-a1'] },
      { id: 'a2', label: 'A2', assumption: 'A2 follows.', pathRelationIds: ['cause-a2'] },
    ],
  });
  assert.throws(() => resolveBranchScenario(nestedGraph, registry, { 'nested-a-outcomes': 'a1' }), /requires test-alternatives\/branch-a/);
});

test('rejects explicitly incompatible selections', () => {
  const registry = structuredClone(validRegistry);
  registry.branchSets[0].branches[0].excludes = [{ branchSetId: 'independent-choice', branchId: 'x' }];
  registry.branchSets.push({
    id: 'independent-choice', label: 'Independent choice', splitNodeId: 'divergence-test',
    branches: [
      { id: 'x', label: 'X', assumption: 'X occurs.', pathRelationIds: ['cause-b'] },
      { id: 'y', label: 'Y', assumption: 'Y occurs.', pathRelationIds: ['cause-a'] },
    ],
  });
  assert.throws(() => resolveBranchScenario(graph, registry, {
    'test-alternatives': 'branch-a', 'independent-choice': 'x',
  }), /excludes test-alternatives\/branch-a|excludes independent-choice\/x/);
});

test('rejects cyclic parent lineage between branch sets', () => {
  const registry = structuredClone(validRegistry);
  registry.branchSets[0].parent = { branchSetId: 'second-set', branchId: 'second-a' };
  registry.branchSets.push({
    id: 'second-set', label: 'Second set', splitNodeId: 'divergence-test',
    parent: { branchSetId: 'test-alternatives', branchId: 'branch-a' },
    branches: [
      { id: 'second-a', label: 'Second A', assumption: 'A.', pathRelationIds: ['cause-a'] },
      { id: 'second-b', label: 'Second B', assumption: 'B.', pathRelationIds: ['cause-b'] },
    ],
  });
  const result = validateBranchRegistry(graph, registry);
  assert.ok(result.errors.some((error) => error.code === 'CYCLIC_BRANCH_LINEAGE'));
});
