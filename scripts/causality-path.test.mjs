import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'scripts/causality-path.mjs');
const START = 'divergence-alexander-survives';
const END = 'world-state-alexander-west-after-arabian-campaign';

function run(...args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
}

test('causal path command explains a known divergence-to-state path with evidence', () => {
  const result = run(START, END);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /HAD IT GONE — Causal Path/);
  assert.match(result.stdout, /Alexander survives his illness in Babylon/);
  assert.match(result.stdout, /Alexander Advances into Arabia/);
  assert.match(result.stdout, /causes/);
  assert.match(result.stdout, /STATE_CAUSED_BY/);
  assert.match(result.stdout, /Evidence: src\/content\/history\/alexander-west\.md/);
});

test('causal path command refuses to invent a reverse path', () => {
  const result = run(END, START);
  assert.equal(result.status, 2);
  assert.match(result.stdout, /No directed causal path found/);
});

test('causal path command validates its arguments', () => {
  const result = run(START);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Usage:/);
});
