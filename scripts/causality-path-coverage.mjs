import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { assessModelCoverage, validateDivergenceModels } from '../src/lib/causality/divergence-models.mjs';
import { diagnoseCausalModel } from '../src/lib/causality/model-diagnostics.mjs';
import {
  buildCausalityIndex,
  resolveCausalPath,
  traceCausality,
} from '../src/lib/causality/engine.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GRAPH_PATH = path.join(ROOT, 'src/data/content-graph.json');
const MODELS_PATH = path.join(ROOT, 'src/data/divergence-models.yaml');

function label(node) {
  return node?.label ?? node?.title ?? node?.id ?? '(unnamed)';
}

function classify(events, states) {
  if (states.length) return 'STATE_REACHED';
  if (events.length) return 'EVENTS_ONLY';
  return 'NO_CAUSAL_PATH';
}

function buildReport(graph, registry = YAML.parse(fs.readFileSync(MODELS_PATH, 'utf8'))) {
  const registryValidation = validateDivergenceModels(registry, graph);
  if (registryValidation.errors.length) {
    throw new Error(`Divergence model registry invalid:\n- ${registryValidation.errors.join('\n- ')}`);
  }
  const modelById = new Map(registry.classifications.map((entry) => [entry.divergenceId, entry]));
  const index = buildCausalityIndex(graph);
  const divergences = graph.nodes
    .filter((node) => node.kind === 'divergence')
    .sort((a, b) => label(a).localeCompare(label(b)) || a.id.localeCompare(b.id));

  const items = divergences.map((divergence) => {
    const trace = traceCausality(index, divergence.id);
    const events = trace.nodes
      .filter((node) => node.kind === 'timeline-event')
      .sort((a, b) => label(a).localeCompare(label(b)) || a.id.localeCompare(b.id));
    const transitions = trace.nodes
      .filter((node) => node.kind === 'world-transition')
      .sort((a, b) => label(a).localeCompare(label(b)) || a.id.localeCompare(b.id));
    const states = trace.nodes
      .filter((node) => node.kind === 'world-state')
      .sort((a, b) => label(a).localeCompare(label(b)) || a.id.localeCompare(b.id));
    const contextualOnly = trace.contextualStates.filter((state) => !states.some((causal) => causal.id === state.id));
    const terminalEvents = events.filter((event) => !(index.outgoing.get(event.id) ?? []).length);
    const statePaths = states.map((state) => {
      const resolved = resolveCausalPath(index, divergence.id, state.id);
      return {
        stateId: state.id,
        stateLabel: label(state),
        path: resolved ? resolved.nodes.map((node, i) => ({
          id: node.id,
          kind: node.kind,
          label: label(node),
          relationToNext: resolved.edges[i]?.type ?? null,
          relationIdToNext: resolved.edges[i]?.id ?? null,
          evidenceToNext: resolved.edges[i]?.evidence ?? null,
        })) : [],
      };
    });

    const model = modelById.get(divergence.id);
    return {
      divergenceId: divergence.id,
      divergenceLabel: label(divergence),
      scenarioModel: model.model,
      modelRationale: model.rationale,
      modelCoverage: assessModelCoverage(model.model, { events: events.length, states: states.length }),
      diagnosis: diagnoseCausalModel({
        model: model.model,
        events: events.map((node) => ({ id: node.id, label: label(node) })),
        states: states.map((node) => ({ id: node.id, label: label(node) })),
        contextualStates: contextualOnly.map((node) => ({ id: node.id, label: label(node) })),
        terminalEvents: terminalEvents.map((node) => ({ id: node.id, label: label(node) })),
      }),
      status: classify(events, states),
      reachableTimelineEvents: events.map((node) => ({ id: node.id, label: label(node) })),
      reachableWorldTransitions: transitions.map((node) => ({ id: node.id, label: label(node) })),
      causallyReachedWorldStates: states.map((node) => ({ id: node.id, label: label(node) })),
      contextualOnlyWorldStates: contextualOnly.map((node) => ({ id: node.id, label: label(node) })),
      contextualCausalOverlap: trace.contextualStates
        .filter((state) => states.some((causal) => causal.id === state.id))
        .map((node) => ({ id: node.id, label: label(node) })),
      terminalEvents: terminalEvents.map((node) => ({ id: node.id, label: label(node) })),
      pathsToWorldStates: statePaths,
    };
  });

  const count = (status) => items.filter((item) => item.status === status).length;
  const modelCoverageCounts = Object.fromEntries([...new Set(items.map((item) => item.modelCoverage))].sort().map((status) => [status, items.filter((item) => item.modelCoverage === status).length]));
  const summary = {
    divergencesAudited: items.length,
    scenarioModelCounts: registryValidation.modelCounts,
    modelCoverageCounts,
    stateReached: count('STATE_REACHED'),
    eventsOnly: count('EVENTS_ONLY'),
    noCausalPath: count('NO_CAUSAL_PATH'),
    stateReachRate: items.length ? Number((count('STATE_REACHED') / items.length * 100).toFixed(1)) : 0,
    reachableTimelineEventOccurrences: items.reduce((n, item) => n + item.reachableTimelineEvents.length, 0),
    reachableTransitionOccurrences: items.reduce((n, item) => n + item.reachableWorldTransitions.length, 0),
    causalWorldStateOccurrences: items.reduce((n, item) => n + item.causallyReachedWorldStates.length, 0),
    terminalEventOccurrences: items.reduce((n, item) => n + item.terminalEvents.length, 0),
  };

  return {
    generatedFrom: 'src/data/content-graph.json',
    graphNodeCount: graph.nodes.length,
    graphRelationshipCount: graph.edges.length,
    normalizedCausalArcCount: index.arcs.length,
    summary,
    divergences: items,
  };
}

function printReport(report) {
  console.log('HAD IT GONE — Causal Path Coverage');
  console.log('==================================');
  console.log(`Graph nodes: ${report.graphNodeCount}`);
  console.log(`Graph relationships: ${report.graphRelationshipCount}`);
  console.log(`Normalized causal arcs: ${report.normalizedCausalArcCount}`);
  console.log('');

  for (const item of report.divergences) {
    console.log(`${item.divergenceLabel} [${item.divergenceId}]`);
    console.log(`  Scenario model: ${item.scenarioModel}`);
    console.log(`  Model coverage: ${item.modelCoverage}`);
    console.log(`  Diagnosis: ${item.diagnosis.status}`);
    console.log(`    ${item.diagnosis.explanation}`);
    console.log(`  Coverage: ${item.status}`);
    console.log(`  Timeline Events: ${item.reachableTimelineEvents.length}`);
    console.log(`  World Transitions: ${item.reachableWorldTransitions.length}`);
    console.log(`  Causally reached World States: ${item.causallyReachedWorldStates.length}`);
    console.log(`  Contextual-only World States: ${item.contextualOnlyWorldStates.length}`);
    console.log(`  Terminal events: ${item.terminalEvents.length}`);

    for (const target of item.pathsToWorldStates) {
      console.log(`  Path to ${target.stateLabel} [${target.stateId}]:`);
      console.log(`    ${target.path.map((step, i) => {
        if (i === target.path.length - 1) return `${step.label} [${step.kind}]`;
        return `${step.label} —[${step.relationToNext}]→`;
      }).join(' ')}`);
    }

    if (item.diagnosis.contextualWorldStateCandidates.length) {
      console.log('  Contextual World State candidates (not causal endpoints):');
      for (const state of item.diagnosis.contextualWorldStateCandidates) console.log(`    - ${state.label} [${state.id}]`);
    }

    if (item.diagnosis.breakpoints.length) {
      console.log('  Causal breakpoints (terminal events):');
      for (const event of item.diagnosis.breakpoints) console.log(`    - ${event.label} [${event.id}] — ${event.note}`);
    }
    console.log('');
  }

  const s = report.summary;
  console.log('SUMMARY');
  console.log('-------');
  console.log(`Divergences audited: ${s.divergencesAudited}`);
  console.log(`Scenario models: ${Object.entries(s.scenarioModelCounts).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  console.log(`Model coverage: ${Object.entries(s.modelCoverageCounts).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  console.log(`Reaching at least one World State: ${s.stateReached}`);
  console.log(`Event-only paths: ${s.eventsOnly}`);
  console.log(`No causal path: ${s.noCausalPath}`);
  console.log(`World State reach rate: ${s.stateReachRate}%`);
  console.log(`Reachable Timeline Event occurrences: ${s.reachableTimelineEventOccurrences}`);
  console.log(`Reachable World Transition occurrences: ${s.reachableTransitionOccurrences}`);
  console.log(`Causal World State occurrences: ${s.causalWorldStateOccurrences}`);
  console.log(`Terminal event occurrences: ${s.terminalEventOccurrences}`);
  console.log('');
  console.log('This report follows explicit causal relations only.');
  console.log('Contextual STATE_OF_DIVERGENCE links are not treated as causal paths.');
  console.log('No relation is inferred or added by this audit.');
  console.log('Scenario model classifications are editorial metadata, separate from causal graph relations.');
  console.log('Diagnostics identify review points only; they do not infer missing relations or target states.');
}

function main() {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const graphPathArg = args.find((arg) => arg.startsWith('--graph='));
  const graphPath = graphPathArg ? path.resolve(ROOT, graphPathArg.slice('--graph='.length)) : GRAPH_PATH;
  const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
  const registry = YAML.parse(fs.readFileSync(MODELS_PATH, 'utf8'));
  const report = buildReport(graph, registry);

  if (json) console.log(JSON.stringify(report, null, 2));
  else printReport(report);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

export { buildReport, classify };
