import assert from 'node:assert/strict';
import test from 'node:test';
import { composeCausalScenario } from '../src/lib/causality/composition.mjs';

function makeFixture() {
  const graph = {
    nodes: [
      { id: 'divergence', kind: 'divergence', label: 'Divergence' },
      { id: 'event-a', kind: 'timeline-event', label: 'Event A' },
      { id: 'event-b', kind: 'timeline-event', label: 'Event B' },
      { id: 'event-a1', kind: 'timeline-event', label: 'Event A1' },
      { id: 'event-a2', kind: 'timeline-event', label: 'Event A2' },
      { id: 'event-b1', kind: 'timeline-event', label: 'Event B1' },
      { id: 'event-b2', kind: 'timeline-event', label: 'Event B2' },
      { id: 'event-a2x', kind: 'timeline-event', label: 'Event A2X' },
      { id: 'event-a2y', kind: 'timeline-event', label: 'Event A2Y' },
      { id: 'state-a', kind: 'world-state', label: 'State A' },
      { id: 'state-b', kind: 'world-state', label: 'State B' },
    ],
    edges: [
      { id: 'root-a', type: 'causes', from: 'divergence', to: 'event-a' },
      { id: 'root-b', type: 'causes', from: 'divergence', to: 'event-b' },
      { id: 'a-state', type: 'results_in', from: 'event-a', to: 'state-a' },
      { id: 'b-state', type: 'results_in', from: 'event-b', to: 'state-b' },
      { id: 'a1', type: 'results_in', from: 'event-a', to: 'event-a1' },
      { id: 'a2', type: 'results_in', from: 'event-a', to: 'event-a2' },
      { id: 'b1', type: 'results_in', from: 'event-b', to: 'event-b1' },
      { id: 'b2', type: 'results_in', from: 'event-b', to: 'event-b2' },
      { id: 'a2x', type: 'results_in', from: 'event-a2', to: 'event-a2x' },
      { id: 'a2y', type: 'results_in', from: 'event-a2', to: 'event-a2y' },
    ],
  };
  const registry = {
    schemaVersion: 1,
    branchSets: [
      {
        id: 'root-choice', label: 'Initial outcomes', splitNodeId: 'divergence',
        branches: [
          { id: 'choose-a', label: 'A', assumption: 'A occurs.', pathRelationIds: ['root-a', 'a-state'] },
          { id: 'choose-b', label: 'B', assumption: 'B occurs.', pathRelationIds: ['root-b', 'b-state'] },
        ],
      },
      {
        id: 'a-followup', label: 'Later A outcomes', splitNodeId: 'event-a',
        parent: { branchSetId: 'root-choice', branchId: 'choose-a' },
        branches: [
          { id: 'a-one', label: 'A1', assumption: 'A1 follows.', pathRelationIds: ['a1'] },
          { id: 'a-two', label: 'A2', assumption: 'A2 follows.', pathRelationIds: ['a2'] },
        ],
      },
    ],
  };
  return { graph, registry };
}

test('composes a root branch into one continuous causal path', () => {
  const { graph, registry } = makeFixture();
  const result = composeCausalScenario(graph, registry, { 'root-choice': 'choose-b' });
  assert.deepEqual(result.nodeIds, ['divergence', 'event-b', 'state-b']);
  assert.deepEqual(result.relationIds, ['root-b', 'b-state']);
  assert.equal(result.summary.relationCount, 2);
});

test('splices a nested alternative and replaces the parent continuation', () => {
  const { graph, registry } = makeFixture();
  const result = composeCausalScenario(graph, registry, {
    'root-choice': 'choose-a',
    'a-followup': 'a-two',
  });
  assert.deepEqual(result.nodeIds, ['divergence', 'event-a', 'event-a2']);
  assert.deepEqual(result.relationIds, ['root-a', 'a2']);
  assert.deepEqual(result.decisions[1].replacedRelationIds, ['a-state']);
  assert.equal(result.summary.replacedRelationCount, 1);
});

test('composes multiple nested decisions in parent-to-child order', () => {
  const { graph, registry } = makeFixture();
  registry.branchSets.push({
    id: 'a-two-followup', label: 'Consequences of A2', splitNodeId: 'event-a2',
    parent: { branchSetId: 'a-followup', branchId: 'a-two' },
    branches: [
      { id: 'x', label: 'A2X', assumption: 'A2X follows.', pathRelationIds: ['a2x'] },
      { id: 'y', label: 'A2Y', assumption: 'A2Y follows.', pathRelationIds: ['a2y'] },
    ],
  });
  const result = composeCausalScenario(graph, registry, {
    'root-choice': 'choose-a',
    'a-followup': 'a-two',
    'a-two-followup': 'x',
  });
  assert.deepEqual(result.nodeIds, ['divergence', 'event-a', 'event-a2', 'event-a2x']);
  assert.deepEqual(result.relationIds, ['root-a', 'a2', 'a2x']);
  assert.equal(result.summary.decisionCount, 3);
});

test('rejects more than one selected root branch set', () => {
  const { graph, registry } = makeFixture();
  registry.branchSets.push({
    id: 'second-root', label: 'Second root', splitNodeId: 'divergence',
    branches: [
      { id: 'x', label: 'X', assumption: 'X.', pathRelationIds: ['root-a'] },
      { id: 'y', label: 'Y', assumption: 'Y.', pathRelationIds: ['root-b'] },
    ],
  });
  assert.throws(() => composeCausalScenario(graph, registry, {
    'root-choice': 'choose-a', 'second-root': 'x',
  }), /exactly one selected root branch set/);
});

test('rejects an empty selection rather than inferring a scenario', () => {
  const { graph, registry } = makeFixture();
  assert.throws(() => composeCausalScenario(graph, registry, {}), /requires at least one explicit branch selection/);
});
