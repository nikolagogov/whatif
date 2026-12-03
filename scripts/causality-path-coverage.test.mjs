import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, classify } from './causality-path-coverage.mjs';

function graphFixture() {
  return {
    nodes: [
      { id: 'd1', kind: 'divergence', label: 'Divergence One' },
      { id: 'e1', kind: 'timeline-event', label: 'Event One' },
      { id: 'e2', kind: 'timeline-event', label: 'Event Two' },
      { id: 't1', kind: 'world-transition', label: 'Transition One' },
      { id: 's1', kind: 'world-state', label: 'State One' },
      { id: 's2', kind: 'world-state', label: 'Contextual State' },
      { id: 'd2', kind: 'divergence', label: 'Divergence Two' },
      { id: 'd3', kind: 'divergence', label: 'Divergence Three' },
    ],
    edges: [
      { id: 'r1', type: 'causes', from: 'd1', to: 'e1', evidence: 'article-a.md' },
      { id: 'r2', type: 'results_in', from: 'e1', to: 't1', evidence: 'article-a.md' },
      { id: 'r3', type: 'TRANSITION_TO_STATE', from: 't1', to: 's1', evidence: 'transitions.yaml' },
      { id: 'ctx', type: 'STATE_OF_DIVERGENCE', from: 's2', to: 'd1' },
      { id: 'r4', type: 'causes', from: 'd2', to: 'e2', evidence: 'article-b.md' },
    ],
  };
}

test('classifies state-reaching, event-only and empty causal coverage', () => {
  assert.equal(classify([{ id: 'e' }], [{ id: 's' }]), 'STATE_REACHED');
  assert.equal(classify([{ id: 'e' }], []), 'EVENTS_ONLY');
  assert.equal(classify([], []), 'NO_CAUSAL_PATH');
});

test('reports only explicit causal paths and keeps contextual states separate', () => {
  const report = buildReport(graphFixture());
  assert.deepEqual(report.summary, {
    divergencesAudited: 3,
    stateReached: 1,
    eventsOnly: 1,
    noCausalPath: 1,
    stateReachRate: 33.3,
    reachableTimelineEventOccurrences: 2,
    reachableTransitionOccurrences: 1,
    causalWorldStateOccurrences: 1,
    terminalEventOccurrences: 1,
  });

  const first = report.divergences.find((item) => item.divergenceId === 'd1');
  assert.equal(first.status, 'STATE_REACHED');
  assert.deepEqual(first.contextualOnlyWorldStates.map((state) => state.id), ['s2']);
  assert.deepEqual(first.pathsToWorldStates[0].path.map((step) => step.id), ['d1', 'e1', 't1', 's1']);
  assert.deepEqual(first.pathsToWorldStates[0].path.map((step) => step.relationToNext), ['causes', 'results_in', 'TRANSITION_TO_STATE', null]);
});

test('does not invent a path from contextual association or reverse direction', () => {
  const report = buildReport(graphFixture());
  const third = report.divergences.find((item) => item.divergenceId === 'd3');
  assert.equal(third.status, 'NO_CAUSAL_PATH');
  assert.equal(third.pathsToWorldStates.length, 0);
  assert.equal(third.contextualOnlyWorldStates.length, 0);
});
