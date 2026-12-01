import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { validateBranchRegistry } from '../src/lib/causality/branching.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GRAPH_PATH = path.join(ROOT, 'src/data/content-graph.json');
const BRANCHES_PATH = path.join(ROOT, 'src/data/causal-branches.yaml');

export function runBranchValidation(
  graph = JSON.parse(fs.readFileSync(GRAPH_PATH, 'utf8')),
  registry = YAML.parse(fs.readFileSync(BRANCHES_PATH, 'utf8')),
) {
  return validateBranchRegistry(graph, registry);
}

function main() {
  const result = runBranchValidation();
  console.log('HAD IT GONE — Causal Branch Validation');
  console.log('======================================');
  console.log(`Branch sets: ${result.summary.branchSetCount}`);
  console.log(`Root branch sets: ${result.summary.rootBranchSetCount}`);
  console.log(`Nested branch sets: ${result.summary.nestedBranchSetCount}`);
  console.log(`Alternatives: ${result.summary.branchCount}`);
  console.log(`Referenced causal relations: ${result.summary.pathRelationCount}`);
  for (const warning of result.warnings) console.log(`WARNING [${warning.code}] ${warning.message}`);
  for (const error of result.errors) console.error(`ERROR [${error.code}] ${error.message}`);
  console.log(`Errors: ${result.errors.length}`);
  console.log(`Warnings: ${result.warnings.length}`);
  if (!result.valid) process.exitCode = 1;
  else console.log('✓ Causal branch validation passed.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
