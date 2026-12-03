import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { validateBranchRegistry } from '../src/lib/causality/branching.mjs';
import { composeCausalScenario } from '../src/lib/causality/composition.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const canonicalRegistry = parseYaml(readFileSync(resolve(ROOT, 'src/data/causal-relations.yaml'), 'utf8'));
const contentGraph = JSON.parse(readFileSync(resolve(ROOT, 'src/data/content-graph.json'), 'utf8'));

function projectRelation(relation) {
  return {
    id: relation.id,
    type: relation.type,
    from: relation.from,
    to: relation.to,
    ...(relation.article ? { article: relation.article } : {}),
    ...(relation.evidence ? { evidence: relation.evidence } : {}),
    ...(relation.label ? { label: relation.label } : {}),
  };
}

function buildIntegrationFixture() {
  const relations = [
    { id: 'integration:root:north', type: 'causes', from: 'integration-divergence', to: 'integration-event-north', evidence: 'integration-fixture', article: 'integration-article' },
    { id: 'integration:root:south', type: 'causes', from: 'integration-divergence', to: 'integration-event-south', evidence: 'integration-fixture', article: 'integration-article' },
    { id: 'integration:north:old-continuation', type: 'results_in', from: 'integration-event-north', to: 'integration-event-old', evidence: 'integration-fixture', article: 'integration-article' },
    { id: 'integration:north:future-a', type: 'results_in', from: 'integration-event-north', to: 'integration-event-future-a', evidence: 'integration-fixture', article: 'integration-article' },
    { id: 'integration:future-a:state', type: 'results_in', from: 'integration-event-future-a', to: 'integration-state-a', evidence: 'integration-fixture', article: 'integration-article' },
    { id: 'integration:north:future-b', type: 'results_in', from: 'integration-event-north', to: 'integration-event-future-b', evidence: 'integration-fixture', article: 'integration-article' },
    { id: 'integration:future-b:state', type: 'results_in', from: 'integration-event-future-b', to: 'integration-state-b', evidence: 'integration-fixture', article: 'integration-article' },
  ];
  const nodes = [
    ['integration-divergence', 'Divergence'],
    ['integration-event-north', 'North path'],
    ['integration-event-south', 'South path'],
    ['integration-event-old', 'Original continuation'],
    ['integration-event-future-a', 'Future A'],
    ['integration-state-a', 'State A'],
    ['integration-event-future-b', 'Future B'],
    ['integration-state-b', 'State B'],
  ].map(([id, kind]) => ({ id, kind, label: id }));
  return {
    relations,
    graph: {
      nodes: [...contentGraph.nodes, ...nodes],
      edges: [...contentGraph.edges, ...relations.map(projectRelation)],
    },
    branchRegistry: {
      schemaVersion: 1,
      branchSets: [
        {
          id: 'integration-root',
          label: 'Initial divergence',
          splitNodeId: 'integration-divergence',
          branches: [
            { id: 'north', label: 'Northern development', assumption: 'The northern development occurs.', pathRelationIds: ['integration:root:north', 'integration:north:old-continuation'] },
            { id: 'south', label: 'Southern development', assumption: 'The southern development occurs.', pathRelationIds: ['integration:root:south'] },
          ],
        },
        {
          id: 'integration-nested',
          label: 'Northern aftermath',
          splitNodeId: 'integration-event-north',
          parent: { branchSetId: 'integration-root', branchId: 'north' },
          branches: [
            { id: 'future-a', label: 'Future A', assumption: 'Future A follows.', pathRelationIds: ['integration:north:future-a', 'integration:future-a:state'] },
            { id: 'future-b', label: 'Future B', assumption: 'Future B follows.', pathRelationIds: ['integration:north:future-b', 'integration:future-b:state'] },
          ],
        },
      ],
    },
  };
}

test('the current Content Graph contains every canonical causal relation without endpoint or type drift', () => {
  assert.ok(Array.isArray(canonicalRegistry?.relations), 'causal-relations.yaml must contain a relations array');
  const graphById = new Map(contentGraph.edges.map((edge) => [edge.id, edge]));
  const registryIds = new Set();
  for (const relation of canonicalRegistry.relations) {
    assert.ok(!registryIds.has(relation.id), `duplicate canonical relation ID: ${relation.id}`);
    registryIds.add(relation.id);
    const edge = graphById.get(relation.id);
    assert.ok(edge, `canonical relation missing from Content Graph: ${relation.id}`);
    assert.equal(edge.type, relation.type, `type drift for ${relation.id}`);
    assert.equal(edge.from, relation.from, `source drift for ${relation.id}`);
    assert.equal(edge.to, relation.to, `target drift for ${relation.id}`);
  }
});

test('canonical registry relations flow through graph projection, Branching validation, and scenario composition', () => {
  const fixture = buildIntegrationFixture();
  const inMemoryCanonicalRegistry = {
    ...canonicalRegistry,
    relations: [...canonicalRegistry.relations, ...fixture.relations],
  };
  const registryIds = new Set();

  // Test-only canonical relations are appended to an in-memory copy of the
  // real registry and projected to graph edges exactly as the graph builder does.
  for (const relation of inMemoryCanonicalRegistry.relations) {
    assert.ok(!registryIds.has(relation.id), `duplicate canonical relation ID: ${relation.id}`);
    registryIds.add(relation.id);
    const edge = fixture.graph.edges.find((candidate) => candidate.id === relation.id);
    assert.ok(edge, `canonical relation missing from projected graph: ${relation.id}`);
    assert.deepEqual(edge, projectRelation(relation));
  }

  const validation = validateBranchRegistry(fixture.graph, fixture.branchRegistry);
  assert.equal(validation.valid, true, validation.errors.map((error) => error.message).join('\n'));
  assert.deepEqual(validation.summary, {
    branchSetCount: 2,
    rootBranchSetCount: 1,
    nestedBranchSetCount: 1,
    branchCount: 4,
    pathRelationCount: 7,
  });

  const scenario = composeCausalScenario(fixture.graph, fixture.branchRegistry, {
    'integration-root': 'north',
    'integration-nested': 'future-b',
  });

  assert.deepEqual(scenario.nodeIds, [
    'integration-divergence',
    'integration-event-north',
    'integration-event-future-b',
    'integration-state-b',
  ]);
  assert.deepEqual(scenario.relationIds, [
    'integration:root:north',
    'integration:north:future-b',
    'integration:future-b:state',
  ]);
  assert.ok(scenario.relationIds.every((id) => registryIds.has(id)), 'composition introduced a relation absent from the canonical registry');
  assert.deepEqual(scenario.decisions[1].replacedRelationIds, ['integration:north:old-continuation']);
  assert.equal(scenario.summary.decisionCount, 2);
  assert.equal(scenario.summary.replacedRelationCount, 1);
  for (const edge of scenario.edges) {
    assert.equal(edge.evidence, 'integration-fixture');
    assert.equal(edge.article, 'integration-article');
  }
});

test('Branching rejects a path that references a relation absent from the canonical registry projection', () => {
  const fixture = buildIntegrationFixture();
  const invalidRegistry = structuredClone(fixture.branchRegistry);
  invalidRegistry.branchSets[0].branches[0].pathRelationIds[0] = 'not-in-canonical-registry';
  const validation = validateBranchRegistry(fixture.graph, invalidRegistry);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((error) => error.code === 'UNKNOWN_CAUSAL_RELATION'));
});
