/**
 * Compose explicit causal branch selections into one coherent causal path.
 *
 * Composition is read-only. It uses only branch paths validated against the
 * canonical causal graph. A selected nested branch replaces the continuation
 * of its parent path from the nested split node onward; no relations are inferred.
 */

import { buildCausalityIndex } from './engine.mjs';
import { resolveBranchScenario } from './branching.mjs';

function asIndex(graphOrIndex) {
  return graphOrIndex?.nodes instanceof Map
    ? graphOrIndex
    : buildCausalityIndex(graphOrIndex);
}

/**
 * Compose a scenario from explicit branch selections.
 *
 * `selections` maps branch-set IDs to branch IDs. A single selected root branch
 * set establishes the scenario; selected nested sets then splice alternatives
 * into that path at their declared split nodes.
 */
export function composeCausalScenario(graphOrIndex, registry, selections) {
  const index = asIndex(graphOrIndex);
  const resolved = resolveBranchScenario(index, registry, selections);
  const branchSets = registry.branchSets;
  const setById = new Map(branchSets.map((set) => [set.id, set]));
  const selectedEntries = Object.entries(resolved.selections).map(([setId, branchId]) => ({
    set: setById.get(setId),
    branchId,
    branch: resolved.branches.find((entry) => entry.branchSetId === setId),
  }));

  if (selectedEntries.length === 0) {
    throw new Error('A causal scenario requires at least one explicit branch selection.');
  }

  const roots = selectedEntries.filter(({ set }) => !set.parent);
  if (roots.length !== 1) {
    throw new Error(`A coherent causal scenario requires exactly one selected root branch set; received ${roots.length}.`);
  }

  const root = roots[0];
  let nodes = [...root.branch.nodes];
  let edges = [...root.branch.edges];
  const appliedSetIds = new Set([root.set.id]);
  const pending = selectedEntries.filter((entry) => entry.set.id !== root.set.id);
  const decisions = [{
    branchSetId: root.set.id,
    branchId: root.branchId,
    splitNodeId: root.set.splitNodeId,
    replacedRelationIds: [],
  }];

  while (pending.length > 0) {
    const eligible = pending
      .filter(({ set }) => !set.parent || appliedSetIds.has(set.parent.branchSetId))
      .map((entry) => ({ ...entry, splitIndex: nodes.findIndex((node) => node.id === entry.set.splitNodeId) }))
      .filter((entry) => entry.splitIndex >= 0)
      .sort((a, b) => a.splitIndex - b.splitIndex || a.set.id.localeCompare(b.set.id));

    if (eligible.length === 0) {
      const blocked = pending.map(({ set }) => `${set.id} (split: ${set.splitNodeId})`).join(', ');
      throw new Error(`Selected branch sets cannot be connected to the composed path: ${blocked}.`);
    }

    const next = eligible[0];
    const sameSplit = eligible.filter((entry) => entry.splitIndex === next.splitIndex);
    if (sameSplit.length > 1) {
      throw new Error(`Ambiguous composition: multiple selected branch sets split at ${next.set.splitNodeId}: ${sameSplit.map((entry) => entry.set.id).join(', ')}.`);
    }

    // A selected alternative replaces the old continuation after its split.
    const replacedRelationIds = edges.slice(next.splitIndex).map((edge) => edge.id);
    const prefixNodes = nodes.slice(0, next.splitIndex + 1);
    const prefixEdges = edges.slice(0, next.splitIndex);
    const branchNodes = next.branch.nodes;
    const branchEdges = next.branch.edges;

    if (branchNodes[0]?.id !== prefixNodes[prefixNodes.length - 1]?.id) {
      throw new Error(`Disconnected composition at branch set ${next.set.id}.`);
    }

    nodes = [...prefixNodes, ...branchNodes.slice(1)];
    edges = [...prefixEdges, ...branchEdges];
    appliedSetIds.add(next.set.id);
    decisions.push({
      branchSetId: next.set.id,
      branchId: next.branchId,
      splitNodeId: next.set.splitNodeId,
      replacedRelationIds,
    });
    pending.splice(pending.findIndex((entry) => entry.set.id === next.set.id), 1);
  }

  // Final defensive continuity check; all edges must connect adjacent nodes.
  for (let i = 0; i < edges.length; i += 1) {
    if (edges[i].from !== nodes[i]?.id || edges[i].to !== nodes[i + 1]?.id) {
      throw new Error(`Composed scenario is discontinuous at relation ${edges[i].id}.`);
    }
  }

  return {
    selections: resolved.selections,
    decisions,
    startNodeId: nodes[0]?.id ?? null,
    terminalNodeId: nodes[nodes.length - 1]?.id ?? null,
    nodes,
    edges,
    nodeIds: nodes.map((node) => node.id),
    relationIds: edges.map((edge) => edge.id),
    summary: {
      decisionCount: decisions.length,
      nodeCount: nodes.length,
      relationCount: edges.length,
      replacedRelationCount: decisions.reduce((count, decision) => count + decision.replacedRelationIds.length, 0),
    },
  };
}
