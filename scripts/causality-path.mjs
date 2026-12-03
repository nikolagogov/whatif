import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCausalityIndex, resolveCausalPath } from '../src/lib/causality/engine.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GRAPH_PATH = path.join(ROOT, 'src/data/content-graph.json');

function usage() {
  console.error('Usage: node scripts/causality-path.mjs <start-node-id> <end-node-id>');
  console.error('Example: node scripts/causality-path.mjs divergence-alexander-survives world-state-alexander-west-after-arabian-campaign');
}

function nodeLabel(node) {
  return node?.label ?? node?.title ?? node?.id ?? '(unnamed)';
}

function main() {
  const [, , startId, endId] = process.argv;
  if (!startId || !endId || process.argv.length !== 4) {
    usage();
    process.exitCode = 1;
    return;
  }

  const graph = JSON.parse(fs.readFileSync(GRAPH_PATH, 'utf8'));
  const index = buildCausalityIndex(graph);

  let pathResult;
  try {
    pathResult = resolveCausalPath(index, startId, endId);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  if (!pathResult) {
    console.log(`No directed causal path found from ${startId} to ${endId}.`);
    process.exitCode = 2;
    return;
  }

  console.log('HAD IT GONE — Causal Path');
  console.log('=========================');
  console.log(`Start: ${startId}`);
  console.log(`End:   ${endId}`);
  console.log(`Steps: ${pathResult.edges.length}`);
  console.log('');

  pathResult.nodes.forEach((node, indexInPath) => {
    console.log(`${indexInPath + 1}. [${node.kind}] ${nodeLabel(node)}`);
    console.log(`   ID: ${node.id}`);

    if (indexInPath === pathResult.nodes.length - 1) return;

    const edge = pathResult.edges[indexInPath];
    console.log(`   ↓ ${edge.type}${edge.label ? ` — ${edge.label}` : ''}`);
    console.log(`     Registry/graph relation: ${edge.id}`);
    if (edge.evidence) console.log(`     Evidence: ${edge.evidence}`);
    if (edge.article) console.log(`     Article: ${edge.article}`);
    if (edge.sourceFrom !== edge.from || edge.sourceTo !== edge.to) {
      console.log(`     Stored direction normalized: ${edge.sourceFrom} → ${edge.sourceTo}`);
    }
  });
}

main();
