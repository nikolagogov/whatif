import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import YAML from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMP_PREFIX = 'hig-causality-regression-';
const TEST_TRANSITION_ID = 'transition-phase2-regression-test';
const TEST_STATE_ID = 'world-state-phase2-regression-test';

function runNode(projectRoot, script, args = []) {
  const result = spawnSync(process.execPath, [path.join(projectRoot, script), ...args], {
    cwd: projectRoot,
    encoding: 'utf8',
  });

  if (result.status !== 0) {
    throw new Error(
      [
        `Command failed: node ${script} ${args.join(' ')}`,
        result.stdout,
        result.stderr,
      ].filter(Boolean).join('\n'),
    );
  }

  return `${result.stdout ?? ''}${result.stderr ?? ''}`;
}

function copyRequired(source, destination) {
  mkdirSync(path.dirname(destination), { recursive: true });
  cpSync(source, destination, { recursive: true });
}

function makeIsolatedProject(t) {
  const projectRoot = mkdtempSync(path.join(os.tmpdir(), TEMP_PREFIX));
  t.after(() => rmSync(projectRoot, { recursive: true, force: true }));

  writeFileSync(path.join(projectRoot, 'package.json'), '{"type":"module"}\n');

  for (const relativePath of [
    'src/content',
    'src/lib/timeline',
    'src/data/world-states',
    'src/data/entities.yaml',
    'src/data/relationship-types.yaml',
    'src/data/world-variable-definitions.yaml',
    'src/data/world-transitions.yaml',
    'src/data/causal-relations.yaml',
    'scripts/build-content-graph.mjs',
    'scripts/validate-causality.mjs',
    'scripts/validate-world-states.mjs',
    'scripts/validate-world-transitions.mjs',
    'scripts/apply-world-transition.mjs',
  ]) {
    copyRequired(path.join(ROOT, relativePath), path.join(projectRoot, relativePath));
  }

  const yamlPackage = path.join(ROOT, 'node_modules', 'yaml');
  if (!existsSync(yamlPackage)) {
    throw new Error('The yaml package is required to run causality regression tests.');
  }
  copyRequired(yamlPackage, path.join(projectRoot, 'node_modules', 'yaml'));

  // Remove temporary regression fixtures that may have been carried in an
  // exported project archive. These are never part of the production baseline.
  const transitionFile = path.join(projectRoot, 'src/data/world-transitions.yaml');
  const transitionRegistry = YAML.parse(readFileSync(transitionFile, 'utf8'));
  transitionRegistry.transitions = transitionRegistry.transitions.filter(
    (entry) => entry?.id !== TEST_TRANSITION_ID,
  );
  writeFileSync(transitionFile, YAML.stringify(transitionRegistry));

  const stateFile = path.join(
    projectRoot,
    'src/data/world-states',
    `${TEST_STATE_ID}.yaml`,
  );
  if (existsSync(stateFile)) rmSync(stateFile);

  const causalFile = path.join(projectRoot, 'src/data/causal-relations.yaml');
  const causalRegistry = YAML.parse(readFileSync(causalFile, 'utf8'));
  causalRegistry.relations = causalRegistry.relations.filter((relation) =>
    relation?.id !== 'phase2-regression-test:waterloo-victory-to-european-order' &&
    !String(relation?.id ?? '').includes(TEST_TRANSITION_ID) &&
    !String(relation?.id ?? '').includes(TEST_STATE_ID) &&
    relation?.evidence !== 'REGRESSION TEST ONLY',
  );
  writeFileSync(causalFile, YAML.stringify(causalRegistry));

  runNode(projectRoot, 'scripts/build-content-graph.mjs');
  return projectRoot;
}

function readRegistry(projectRoot) {
  return YAML.parse(readFileSync(
    path.join(projectRoot, 'src/data/causal-relations.yaml'),
    'utf8',
  ));
}

function readGraph(projectRoot) {
  return JSON.parse(readFileSync(
    path.join(projectRoot, 'src/data/content-graph.json'),
    'utf8',
  ));
}

test('a causal relation added only to the canonical registry is built exactly once', (t) => {
  const projectRoot = makeIsolatedProject(t);
  const registryPath = path.join(projectRoot, 'src/data/causal-relations.yaml');
  const registry = readRegistry(projectRoot);
  const relation = {
    id: 'automated-regression-test:alexander-divergence-to-arabian-campaign',
    type: 'causes',
    from: 'divergence-alexander-survives',
    to: 'arabian-campaign-322-bc',
    evidence: 'AUTOMATED REGRESSION TEST ONLY',
  };

  assert.equal(
    registry.relations.some((item) => item.id === relation.id),
    false,
    'the test relation must not exist in the baseline registry',
  );
  registry.relations.push(relation);
  writeFileSync(registryPath, YAML.stringify(registry));

  runNode(projectRoot, 'scripts/build-content-graph.mjs');

  const graph = readGraph(projectRoot);
  const matches = graph.edges.filter((edge) => edge.id === relation.id);
  assert.equal(matches.length, 1, 'the registry relation must appear exactly once in the graph');
  assert.equal(matches[0].type, relation.type);
  assert.equal(matches[0].from, relation.from);
  assert.equal(matches[0].to, relation.to);

  const validation = runNode(projectRoot, 'scripts/validate-causality.mjs');
  assert.match(validation, /Causality validation passed/);
});

test('applying a World Transition writes its four relations to the canonical registry', (t) => {
  const projectRoot = makeIsolatedProject(t);
  const transitionFile = path.join(projectRoot, 'src/data/world-transitions.yaml');
  const transitionRegistry = YAML.parse(readFileSync(transitionFile, 'utf8'));
  const transition = {
    id: TEST_TRANSITION_ID,
    label: 'Automated regression test transition',
    worldId: 'world-alexander-west',
    fromStateId: 'world-state-alexander-west-after-arabian-campaign',
    toStateId: TEST_STATE_ID,
    eventId: 'arabian-campaign-322-bc',
    changes: [],
    time: { label: '321 BC', year: -321, precision: 'year' },
    status: 'SIMULATED',
    description: 'Temporary state created only by the automated regression test.',
  };

  transitionRegistry.transitions.push(transition);
  writeFileSync(transitionFile, YAML.stringify(transitionRegistry));

  runNode(projectRoot, 'scripts/apply-world-transition.mjs', [TEST_TRANSITION_ID]);

  const registry = readRegistry(projectRoot);
  const expectedRelations = [
    `transition-from-state:${TEST_TRANSITION_ID}:${transition.fromStateId}`,
    `transition-to-state:${TEST_TRANSITION_ID}:${transition.toStateId}`,
    `transition-triggered-by:${TEST_TRANSITION_ID}:${transition.eventId}`,
    `world-state-caused-by:${transition.toStateId}:${transition.eventId}`,
  ];

  for (const relationId of expectedRelations) {
    assert.equal(
      registry.relations.filter((relation) => relation.id === relationId).length,
      1,
      `${relationId} must be present exactly once in the canonical registry`,
    );
  }

  assert.equal(
    existsSync(path.join(projectRoot, 'src/data/world-states', `${TEST_STATE_ID}.yaml`)),
    true,
    'the simulated target World State must be created',
  );

  runNode(projectRoot, 'scripts/build-content-graph.mjs');
  runNode(projectRoot, 'scripts/validate-causality.mjs');
  runNode(projectRoot, 'scripts/validate-world-states.mjs');
  runNode(projectRoot, 'scripts/validate-world-transitions.mjs');

  const graph = readGraph(projectRoot);
  for (const relationId of expectedRelations) {
    assert.equal(
      graph.edges.filter((edge) => edge.id === relationId).length,
      1,
      `${relationId} must be built into the graph exactly once`,
    );
  }
});
