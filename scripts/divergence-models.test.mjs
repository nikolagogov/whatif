import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { assessModelCoverage, validateDivergenceModels } from '../src/lib/causality/divergence-models.mjs';
import { buildReport } from './causality-path-coverage.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const graph = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/content-graph.json'), 'utf8'));
const registry = YAML.parse(fs.readFileSync(path.join(ROOT, 'src/data/divergence-models.yaml'), 'utf8'));

test('every graph Divergence has exactly one sourced scenario-model classification', () => {
  const result = validateDivergenceModels(registry, graph);
  assert.deepEqual(result.errors, []);
  assert.equal(result.divergenceCount, 13);
  assert.equal(result.classificationCount, 13);
  assert.deepEqual(result.modelCounts, {
    EVENT_DRIVEN: 0,
    STATE_DRIVEN: 4,
    HYBRID: 9,
  });
  for (const entry of registry.classifications) {
    assert.ok(fs.existsSync(path.join(ROOT, entry.source)), `Missing source: ${entry.source}`);
  }
});

test('model coverage distinguishes event, state and hybrid expectations', () => {
  assert.equal(assessModelCoverage('EVENT_DRIVEN', { events: 1, states: 0 }), 'MATCH');
  assert.equal(assessModelCoverage('EVENT_DRIVEN', { events: 0, states: 1 }), 'MISSING_EVENT_PATH');
  assert.equal(assessModelCoverage('STATE_DRIVEN', { events: 1, states: 1 }), 'MATCH');
  assert.equal(assessModelCoverage('STATE_DRIVEN', { events: 1, states: 0 }), 'MISSING_STATE_PATH');
  assert.equal(assessModelCoverage('HYBRID', { events: 1, states: 1 }), 'MATCH');
  assert.equal(assessModelCoverage('HYBRID', { events: 1, states: 0 }), 'STATE_PATH_MISSING');
  assert.equal(assessModelCoverage('HYBRID', { events: 0, states: 1 }), 'EVENT_PATH_MISSING');
});

test('coverage report assesses explicit causal paths against intended scenario models', () => {
  const report = buildReport(graph, registry);
  assert.equal(report.divergences.length, 13);
  assert.deepEqual(report.summary.modelCoverageCounts, {
    MATCH: 4,
    MISSING_STATE_PATH: 3,
    STATE_PATH_MISSING: 6,
  });
  assert.equal(report.divergences.find((item) => item.divergenceId === 'divergence-mars-keeps-oceans').modelCoverage, 'MATCH');
  assert.equal(report.divergences.find((item) => item.divergenceId === 'divergence-alexandria-library-survives').modelCoverage, 'MISSING_STATE_PATH');
});
