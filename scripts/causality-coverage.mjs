import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCausalityIndex, traceCausality } from '../src/lib/causality/engine.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GRAPH_PATH = path.join(ROOT, 'src/data/content-graph.json');

function label(node) {
  return node?.label ?? node?.title ?? node?.id ?? '(unnamed)';
}

function main() {
  const graph = JSON.parse(fs.readFileSync(GRAPH_PATH, 'utf8'));
  const index = buildCausalityIndex(graph);
  const divergences = graph.nodes
    .filter((node) => node.kind === 'divergence')
    .sort((a, b) => label(a).localeCompare(label(b)));

  const rows = [];
  let totals = {
    divergences: divergences.length,
    reachedEvents: 0,
    reachedTransitions: 0,
    reachedCausalStates: 0,
    contextualStates: 0,
    contextualLinks: 0,
    contextualCausalOverlap: 0,
    terminalEvents: 0,
    divergencesWithCausalState: 0,
  };

  console.log('HAD IT GONE — Causality Coverage Audit');
  console.log('======================================');
  console.log(`Graph nodes: ${graph.nodes.length}`);
  console.log(`Graph relationships: ${graph.edges.length}`);
  console.log(`Normalized causal arcs: ${index.arcs.length}`);
  console.log(`Divergences: ${divergences.length}`);
  console.log('');

  for (const divergence of divergences) {
    const trace = traceCausality(index, divergence.id);
    const events = trace.nodes.filter((node) => node.kind === 'timeline-event');
    const transitions = trace.nodes.filter((node) => node.kind === 'world-transition');
    const causalStates = trace.nodes.filter((node) => node.kind === 'world-state');
    const terminalEvents = events.filter((event) =>
      !(index.outgoing.get(event.id) ?? []).length
    );
    const causalStateIds = new Set(causalStates.map((state) => state.id));
    const contextualLinkStates = trace.contextualStates;
    const contextualStates = contextualLinkStates.filter((state) => !causalStateIds.has(state.id));
    const contextualCausalOverlap = contextualLinkStates.filter((state) => causalStateIds.has(state.id));

    totals.reachedEvents += events.length;
    totals.reachedTransitions += transitions.length;
    totals.reachedCausalStates += causalStates.length;
    totals.contextualStates += contextualStates.length;
    totals.contextualLinks += contextualLinkStates.length;
    totals.contextualCausalOverlap += contextualCausalOverlap.length;
    totals.terminalEvents += terminalEvents.length;
    if (causalStates.length) totals.divergencesWithCausalState += 1;

    const status = causalStates.length
      ? 'CAUSAL STATE REACHED'
      : events.length
        ? 'EVENTS ONLY'
        : 'NO CAUSAL PATH';

    rows.push({
      divergence,
      events,
      transitions,
      causalStates,
      contextualStates,
      terminalEvents,
      status,
    });

    console.log(`${label(divergence)}`);
    console.log(`  Status: ${status}`);
    console.log(`  Reachable Timeline Events: ${events.length}`);
    console.log(`  Reachable World Transitions: ${transitions.length}`);
    console.log(`  Causally reached World States: ${causalStates.length}`);
    console.log(`  Contextual-only World States: ${contextualStates.length}`);
    console.log(`  Contextual links also reached causally: ${contextualCausalOverlap.length}`);
    console.log(`  Terminal reachable events: ${terminalEvents.length}`);

    if (events.length) {
      console.log('  Events:');
      for (const event of events) console.log(`    - ${label(event)}`);
    }
    if (transitions.length) {
      console.log('  Transitions:');
      for (const transition of transitions) console.log(`    - ${label(transition)}`);
    }
    if (causalStates.length) {
      console.log('  Causal World States:');
      for (const state of causalStates) console.log(`    - ${label(state)}`);
    }
    if (contextualStates.length) {
      console.log('  Contextual-only World States (not reached causally):');
      for (const state of contextualStates) console.log(`    - ${label(state)}`);
    }
    if (contextualCausalOverlap.length) {
      console.log('  World States with both contextual and causal links:');
      for (const state of contextualCausalOverlap) console.log(`    - ${label(state)}`);
    }
    if (terminalEvents.length) {
      console.log('  Terminal events (no outgoing normalized causal arc):');
      for (const event of terminalEvents) console.log(`    - ${label(event)}`);
    }
    console.log('');
  }

  console.log('SUMMARY');
  console.log('-------');
  console.log(`Divergences audited: ${totals.divergences}`);
  console.log(`Divergences reaching at least one World State causally: ${totals.divergencesWithCausalState}`);
  console.log(`Reachable Timeline Event occurrences: ${totals.reachedEvents}`);
  console.log(`Reachable World Transition occurrences: ${totals.reachedTransitions}`);
  console.log(`Reachable causal World State occurrences: ${totals.reachedCausalStates}`);
  console.log(`Contextual-only World State occurrences: ${totals.contextualStates}`);
  console.log(`All contextual link occurrences: ${totals.contextualLinks}`);
  console.log(`Contextual/causal overlap occurrences: ${totals.contextualCausalOverlap}`);
  console.log(`Terminal event occurrences: ${totals.terminalEvents}`);
  console.log('');
  console.log('NOTE: This is a read-only coverage report. Contextual STATE_OF_DIVERGENCE');
  console.log('links are reported separately and are not treated as causal relationships.');
  console.log('Terminal events are observations for review, not automatic validation errors.');
}

main();
