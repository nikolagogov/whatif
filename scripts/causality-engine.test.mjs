import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildCausalityIndex,
  resolveCausalPath,
  traceCausality,
} from '../src/lib/causality/engine.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const graph = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/content-graph.json'), 'utf8'));

 test('normalizes stored state and transition relationships without mutating graph', () => {
  const original = JSON.stringify(graph);
  const index = buildCausalityIndex(graph);
  assert.equal(index.arcs.length, 39);
  assert.equal(JSON.stringify(graph), original);
  assert.ok(index.arcs.some((edge) => edge.type === 'STATE_CAUSED_BY'
    && edge.from === 'arabian-campaign-322-bc'
    && edge.to === 'world-state-alexander-west-after-arabian-campaign'));
});

test('resolves divergence-to-state causality through explicit event links', () => {
  const path = resolveCausalPath(
    graph,
    'divergence-alexander-survives',
    'world-state-alexander-west-after-arabian-campaign',
  );
  assert.ok(path);
  assert.deepEqual(path.nodes.map((node) => node.id), [
    'divergence-alexander-survives',
    'alexander-survives-323-bc',
    'arabian-campaign-322-bc',
    'world-state-alexander-west-after-arabian-campaign',
  ]);
  assert.equal(path.edges.at(-1).type, 'STATE_CAUSED_BY');
});

test('resolves state transitions as explicit intermediate steps', () => {
  const path = resolveCausalPath(
    graph,
    'world-state-alexander-west-initial',
    'world-state-alexander-west-after-arabian-campaign',
  );
  assert.deepEqual(path.nodes.map((node) => node.id), [
    'world-state-alexander-west-initial',
    'transition-arabian-campaign-322-bc',
    'world-state-alexander-west-after-arabian-campaign',
  ]);
});

test('does not treat contextual divergence-state links as causal edges', () => {
  const path = resolveCausalPath(
    graph,
    'divergence-alexander-survives',
    'world-state-alexander-west-initial',
  );
  assert.equal(path, null);
  const trace = traceCausality(graph, 'divergence-alexander-survives');
  assert.ok(trace.contextualStates.some((state) => state.id === 'world-state-alexander-west-initial'));
});

test('returns no path against semantic direction', () => {
  assert.equal(resolveCausalPath(
    graph,
    'arabian-campaign-322-bc',
    'divergence-alexander-survives',
  ), null);
});

test('trace returns reachable nodes and edges for a divergence', () => {
  const trace = traceCausality(graph, 'divergence-alexander-survives');
  assert.ok(trace.nodes.some((node) => node.id === 'transition-arabian-campaign-322-bc'));
  assert.ok(trace.nodes.some((node) => node.id === 'world-state-alexander-west-after-arabian-campaign'));
  assert.equal(trace.counts.contextualStates, 3);
});
