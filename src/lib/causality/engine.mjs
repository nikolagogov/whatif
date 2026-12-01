/**
 * Read-only causal path resolution for the HAD IT GONE Content Graph.
 *
 * The engine normalizes existing graph relationships into semantic flow
 * without mutating the graph or treating structural/contextual links as causes.
 */

const FLOW_TYPES = new Set([
  'causes',
  'results_in',
  'STATE_CAUSED_BY',
  'TRANSITION_FROM_STATE',
  'TRANSITION_TO_STATE',
  'TRANSITION_TRIGGERED_BY',
]);

function normalizeEdge(edge) {
  const base = {
    id: edge.id ?? `${edge.type}:${edge.from}:${edge.to}`,
    type: edge.type,
    sourceFrom: edge.from,
    sourceTo: edge.to,
    evidence: edge.evidence ?? null,
    article: edge.article ?? null,
    label: edge.label ?? null,
  };

  switch (edge.type) {
    case 'causes':
    case 'results_in':
    case 'TRANSITION_TO_STATE':
      return { ...base, from: edge.from, to: edge.to };
    case 'STATE_CAUSED_BY':
    case 'TRANSITION_FROM_STATE':
    case 'TRANSITION_TRIGGERED_BY':
      return { ...base, from: edge.to, to: edge.from };
    default:
      return null;
  }
}

function nodeLabel(node) {
  return node?.label ?? node?.title ?? node?.id ?? null;
}

export function buildCausalityIndex(graph) {
  if (!Array.isArray(graph?.nodes) || !Array.isArray(graph?.edges)) {
    throw new TypeError('Content Graph must contain nodes and edges arrays.');
  }

  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const arcs = graph.edges
    .filter((edge) => FLOW_TYPES.has(edge.type))
    .map(normalizeEdge)
    .filter(Boolean)
    .filter((arc) => nodes.has(arc.from) && nodes.has(arc.to));

  const outgoing = new Map();
  for (const arc of arcs) {
    if (!outgoing.has(arc.from)) outgoing.set(arc.from, []);
    outgoing.get(arc.from).push(arc);
  }
  for (const list of outgoing.values()) {
    list.sort((a, b) => a.to.localeCompare(b.to) || a.type.localeCompare(b.type));
  }

  const statesByDivergence = new Map();
  for (const edge of graph.edges) {
    if (edge.type !== 'STATE_OF_DIVERGENCE') continue;
    const state = nodes.get(edge.from);
    const divergence = nodes.get(edge.to);
    if (!state || !divergence) continue;
    if (!statesByDivergence.has(divergence.id)) statesByDivergence.set(divergence.id, []);
    statesByDivergence.get(divergence.id).push(state.id);
  }

  return { nodes, arcs, outgoing, statesByDivergence };
}

/** Returns one deterministic shortest semantic path, or null if none exists. */
export function resolveCausalPath(graphOrIndex, startId, endId) {
  const index = graphOrIndex?.nodes instanceof Map
    ? graphOrIndex
    : buildCausalityIndex(graphOrIndex);

  if (!index.nodes.has(startId)) throw new Error(`Unknown start node: ${startId}`);
  if (!index.nodes.has(endId)) throw new Error(`Unknown end node: ${endId}`);
  if (startId === endId) return { nodes: [index.nodes.get(startId)], edges: [] };

  const queue = [startId];
  const visited = new Set([startId]);
  const previous = new Map();

  while (queue.length) {
    const current = queue.shift();
    for (const arc of index.outgoing.get(current) ?? []) {
      if (visited.has(arc.to)) continue;
      visited.add(arc.to);
      previous.set(arc.to, { nodeId: current, arc });
      if (arc.to === endId) {
        const pathNodes = [endId];
        const pathEdges = [];
        let cursor = endId;
        while (cursor !== startId) {
          const step = previous.get(cursor);
          pathEdges.push(step.arc);
          cursor = step.nodeId;
          pathNodes.push(cursor);
        }
        pathNodes.reverse();
        pathEdges.reverse();
        return {
          nodes: pathNodes.map((id) => index.nodes.get(id)),
          edges: pathEdges,
        };
      }
      queue.push(arc.to);
    }
  }

  return null;
}

/**
 * Returns all nodes reachable from a starting node using explicit semantic
 * flow edges. World States linked through STATE_OF_DIVERGENCE are reported
 * separately as contextual states, not falsely inserted into causal paths.
 */
export function traceCausality(graphOrIndex, startId) {
  const index = graphOrIndex?.nodes instanceof Map
    ? graphOrIndex
    : buildCausalityIndex(graphOrIndex);

  const start = index.nodes.get(startId);
  if (!start) throw new Error(`Unknown start node: ${startId}`);

  const queue = [startId];
  const visited = new Set([startId]);
  const reachedEdges = [];

  while (queue.length) {
    const current = queue.shift();
    for (const arc of index.outgoing.get(current) ?? []) {
      reachedEdges.push(arc);
      if (visited.has(arc.to)) continue;
      visited.add(arc.to);
      queue.push(arc.to);
    }
  }

  const contextualStateIds = start.kind === 'divergence'
    ? (index.statesByDivergence.get(startId) ?? [])
    : [];

  return {
    start,
    nodes: [...visited].map((id) => index.nodes.get(id)),
    edges: reachedEdges,
    contextualStates: contextualStateIds.map((id) => index.nodes.get(id)),
    counts: {
      reachableNodes: visited.size - 1,
      traversedEdges: reachedEdges.length,
      contextualStates: contextualStateIds.length,
    },
  };
}

export function formatCausalPath(path) {
  if (!path) return 'No directed causal path found.';
  return path.nodes.map((node, index) => {
    const label = nodeLabel(node);
    if (index === 0) return label;
    const edge = path.edges[index - 1];
    return `—[${edge.type}${edge.label ? `: ${edge.label}` : ''}]→ ${label}`;
  }).join(' ');
}
