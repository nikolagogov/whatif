/**
 * Read-only validation for composed causal scenarios.
 *
 * The validator checks path continuity and canonical relation provenance,
 * temporal ordering where dates are explicit, and consistency between
 * World States and explicit World Transitions. Unknown dates remain unknown;
 * contextual relationships are never promoted into causal edges.
 */

import { buildCausalityIndex } from './engine.mjs';
import { normalizeTime } from '../timeline/time.mjs';

function issue(code, message, details = {}) {
  return { code, message, ...details };
}

function asIndex(graphOrIndex) {
  return graphOrIndex?.nodes instanceof Map
    ? graphOrIndex
    : buildCausalityIndex(graphOrIndex);
}

function timeBounds(node) {
  if (!node?.time) return null;
  const normalized = normalizeTime(node.time);
  if (!normalized || typeof normalized !== 'object') return null;

  // Explicit era-bearing labels are authoritative for calendar conversion.
  // This avoids false reversals where legacy data stores 322 BC as -322
  // while the shared timeline normalizer represents it as astronomical -321.
  const label = typeof node.time.label === 'string' ? node.time.label.trim() : '';
  const labelHasExplicitEra = /^\d{1,6}\s*(BC|BCE|AD|CE)$/i.test(label);
  const labelTime = labelHasExplicitEra ? normalizeTime(label) : null;
  const labelYear = Number(labelTime?.year);
  const storedYear = Number(normalized.year);
  const hasLabelMismatch = Number.isFinite(labelYear) && Number.isFinite(storedYear) && labelYear !== storedYear;
  const start = Number(labelHasExplicitEra && Number.isFinite(labelYear) ? labelTime.startYear : normalized.startYear ?? normalized.year);
  const end = Number(labelHasExplicitEra && Number.isFinite(labelYear) ? labelTime.endYear : normalized.endYear ?? normalized.year ?? start);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return {
    start: Math.min(start, end),
    end: Math.max(start, end),
    ...(hasLabelMismatch ? { labelMismatch: { label, storedYear, labelYear } } : {}),
  };
}

function stableValue(value) {
  if (Array.isArray(value)) return `[${value.map(stableValue).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableValue(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function variableMap(state) {
  return new Map((state?.variables ?? []).map((entry) => [entry.key, entry.value]));
}

function sameValue(a, b) {
  return stableValue(a) === stableValue(b);
}

/**
 * Validate a scenario returned by composeCausalScenario().
 *
 * @param {object|object} graphOrIndex Content Graph or buildCausalityIndex result.
 * @param {object} scenario Composed scenario containing nodes and normalized edges.
 * @returns {{valid:boolean, errors:Array, warnings:Array, summary:object}}
 */
export function validateCausalScenario(graphOrIndex, scenario) {
  const index = asIndex(graphOrIndex);
  const errors = [];
  const warnings = [];
  const nodes = scenario?.nodes;
  const edges = scenario?.edges;

  const error = (code, message, details) => errors.push(issue(code, message, details));
  const warn = (code, message, details) => warnings.push(issue(code, message, details));

  if (!Array.isArray(nodes) || !Array.isArray(edges)) {
    return {
      valid: false,
      errors: [issue('INVALID_SCENARIO', 'A composed scenario must contain nodes and edges arrays.')],
      warnings,
      summary: { nodeCount: 0, relationCount: 0, worldStateCount: 0, transitionCount: 0, chronologyChecks: 0 },
    };
  }

  if (nodes.length === 0) error('EMPTY_SCENARIO', 'A causal scenario must contain at least one node.');
  if (edges.length !== Math.max(0, nodes.length - 1)) {
    error('PATH_LENGTH_MISMATCH', `A linear scenario with ${nodes.length} nodes must contain ${Math.max(0, nodes.length - 1)} edges; received ${edges.length}.`);
  }

  const nodeIds = nodes.map((node) => node?.id);
  if (Array.isArray(scenario.nodeIds) && stableValue(scenario.nodeIds) !== stableValue(nodeIds)) {
    error('SCENARIO_NODE_INDEX_MISMATCH', 'Scenario nodeIds do not match the ordered nodes array.');
  }
  if (Array.isArray(scenario.relationIds) && stableValue(scenario.relationIds) !== stableValue(edges.map((edge) => edge?.id))) {
    error('SCENARIO_RELATION_INDEX_MISMATCH', 'Scenario relationIds do not match the ordered edges array.');
  }
  if (scenario.startNodeId != null && scenario.startNodeId !== nodeIds[0]) {
    error('SCENARIO_START_MISMATCH', 'Scenario startNodeId does not match its first node.');
  }
  if (scenario.terminalNodeId != null && scenario.terminalNodeId !== nodeIds.at(-1)) {
    error('SCENARIO_TERMINAL_MISMATCH', 'Scenario terminalNodeId does not match its final node.');
  }
  const seenNodes = new Set();
  for (const [position, node] of nodes.entries()) {
    if (!node?.id || !index.nodes.has(node.id)) {
      error('UNKNOWN_SCENARIO_NODE', `Scenario node at position ${position} is not present in the Content Graph.`, { position, nodeId: node?.id ?? null });
      continue;
    }
    if (seenNodes.has(node.id)) {
      error('REPEATED_SCENARIO_NODE', `Scenario revisits node ${node.id}; a composed causal path must be acyclic.`, { nodeId: node.id, position });
    }
    seenNodes.add(node.id);
  }

  const seenRelations = new Set();
  const arcById = new Map(index.arcs.map((arc) => [arc.id, arc]));
  for (const [position, edge] of edges.entries()) {
    if (!edge?.id) {
      error('MISSING_RELATION_ID', `Scenario edge at position ${position} has no relation ID.`, { position });
      continue;
    }
    if (seenRelations.has(edge.id)) {
      error('REPEATED_RELATION', `Scenario repeats relation ${edge.id}.`, { relationId: edge.id, position });
    }
    seenRelations.add(edge.id);

    const canonical = arcById.get(edge.id);
    if (!canonical) {
      error('NON_CANONICAL_RELATION', `Relation ${edge.id} is not present in the normalized causal graph.`, { relationId: edge.id, position });
      continue;
    }
    for (const field of ['type', 'from', 'to', 'sourceFrom', 'sourceTo']) {
      if (edge[field] !== canonical[field]) {
        error('RELATION_PROVENANCE_MISMATCH', `Relation ${edge.id} has a ${field} value that differs from the canonical graph.`, {
          relationId: edge.id,
          field,
          expected: canonical[field] ?? null,
          actual: edge[field] ?? null,
        });
      }
    }

    if (edge.from !== nodeIds[position] || edge.to !== nodeIds[position + 1]) {
      error('DISCONTINUOUS_SCENARIO_PATH', `Relation ${edge.id} does not connect scenario nodes ${nodeIds[position] ?? '(missing)'} → ${nodeIds[position + 1] ?? '(missing)'}.`, {
        relationId: edge.id,
        position,
      });
    }
  }

  // Chronology is checked only where both adjacent nodes have explicit,
  // machine-readable dates. Unknown and broad labels are reported, not guessed.
  let chronologyChecks = 0;
  for (let position = 0; position < Math.min(nodes.length - 1, edges.length); position += 1) {
    const source = index.nodes.get(nodes[position]?.id);
    const target = index.nodes.get(nodes[position + 1]?.id);
    if (!source || !target) continue;
    const sourceTime = timeBounds(source);
    const targetTime = timeBounds(target);

    for (const [node, bounds] of [[source, sourceTime], [target, targetTime]]) {
      if (bounds?.labelMismatch) {
        warn('TIME_LABEL_VALUE_MISMATCH', `The explicit date label for ${node.id} conflicts with its stored numeric year; chronology uses the explicit label.`, {
          nodeId: node.id,
          ...bounds.labelMismatch,
        });
      }
    }

    if (!sourceTime || !targetTime) {
      const undated = [source, target].filter((node) =>
        node.kind !== 'divergence' && !timeBounds(node)
      );
      for (const node of undated) {
        warn('UNKNOWN_NODE_TIME', `Chronology cannot be checked for ${node.id}; its time has no explicit numeric bounds.`, { nodeId: node.id });
      }
      continue;
    }

    chronologyChecks += 1;
    if (sourceTime.start > targetTime.end) {
      error('CHRONOLOGY_REVERSAL', `Causal relation ${edges[position]?.id ?? position} points from later node ${source.id} to earlier node ${target.id}.`, {
        fromNodeId: source.id,
        toNodeId: target.id,
        fromTime: source.time,
        toTime: target.time,
      });
    } else if (
      sourceTime.start !== sourceTime.end ||
      targetTime.start !== targetTime.end
    ) {
      if (sourceTime.end > targetTime.start && sourceTime.start <= targetTime.end) {
        warn('OVERLAPPING_TIME_INTERVALS', `The time intervals for ${source.id} and ${target.id} overlap; chronology is not precise enough to establish their order.`, {
          fromNodeId: source.id,
          toNodeId: target.id,
        });
      }
    }
  }

  const worldStates = nodes
    .map((node, position) => ({ node: index.nodes.get(node?.id), position }))
    .filter(({ node }) => node?.kind === 'world-state');
  const transitions = nodes
    .map((node, position) => ({ node: index.nodes.get(node?.id), position }))
    .filter(({ node }) => node?.kind === 'world-transition');

  const scenarioDivergenceId = nodes[0]?.kind === 'divergence' ? nodes[0].id : null;
  const worlds = new Set(worldStates.map(({ node }) => node.world).filter(Boolean));
  const divergences = new Set(worldStates.map(({ node }) => node.divergence).filter(Boolean));

  if (worlds.size > 1) {
    error('CROSS_WORLD_STATE_PATH', `Scenario contains World States from different worlds: ${[...worlds].join(', ')}.`);
  }
  if (divergences.size > 1) {
    error('CROSS_DIVERGENCE_STATE_PATH', `Scenario contains World States belonging to different divergences: ${[...divergences].join(', ')}.`);
  }
  if (scenarioDivergenceId && [...divergences].some((id) => id !== scenarioDivergenceId)) {
    error('DIVERGENCE_STATE_MISMATCH', `A World State in the scenario does not belong to its starting Divergence ${scenarioDivergenceId}.`);
  }

  // A transition in the path must refer to existing states in the same world.
  for (const { node: transition, position } of transitions) {
    const fromState = index.nodes.get(transition.fromStateId);
    const toState = index.nodes.get(transition.toStateId);
    if (!fromState || fromState.kind !== 'world-state') {
      error('TRANSITION_SOURCE_STATE_MISSING', `World Transition ${transition.id} references an unknown source World State ${transition.fromStateId}.`, { transitionId: transition.id });
    }
    if (!toState || toState.kind !== 'world-state') {
      error('TRANSITION_TARGET_STATE_MISSING', `World Transition ${transition.id} references an unknown target World State ${transition.toStateId}.`, { transitionId: transition.id });
    }
    if (fromState && toState && fromState.world !== toState.world) {
      error('TRANSITION_CROSSES_WORLDS', `World Transition ${transition.id} connects states from different worlds.`, { transitionId: transition.id });
    }
    if (transition.world && fromState && transition.world !== fromState.world) {
      error('TRANSITION_WORLD_MISMATCH', `World Transition ${transition.id} does not belong to its source state's world.`, { transitionId: transition.id });
    }

    const sourcePosition = nodeIds.indexOf(transition.fromStateId);
    const targetPosition = nodeIds.indexOf(transition.toStateId);
    if (sourcePosition >= 0 && !(sourcePosition < position)) {
      error('TRANSITION_SOURCE_ORDER', `Source state ${transition.fromStateId} must occur before transition ${transition.id}.`, { transitionId: transition.id });
    }
    if (targetPosition >= 0 && !(position < targetPosition)) {
      error('TRANSITION_TARGET_ORDER', `Target state ${transition.toStateId} must occur after transition ${transition.id}.`, { transitionId: transition.id });
    }
  }

  // Compare each pair of World States on the composed path. A declared
  // transition must account for every changed variable and match both values.
  for (let i = 0; i < worldStates.length - 1; i += 1) {
    const sourceEntry = worldStates[i];
    const targetEntry = worldStates[i + 1];
    const source = sourceEntry.node;
    const target = targetEntry.node;
    if (source.world !== target.world || source.divergence !== target.divergence) continue;

    const transitionEntry = transitions.find(({ node, position }) =>
      position > sourceEntry.position &&
      position < targetEntry.position &&
      node.fromStateId === source.id &&
      node.toStateId === target.id
    );
    const sourceVars = variableMap(source);
    const targetVars = variableMap(target);
    const keys = new Set([...sourceVars.keys(), ...targetVars.keys()]);
    const changedKeys = [...keys].filter((key) =>
      !sameValue(sourceVars.has(key) ? sourceVars.get(key) : null, targetVars.has(key) ? targetVars.get(key) : null)
    );

    if (changedKeys.length > 0 && !transitionEntry) {
      warn('STATE_CHANGE_WITHOUT_TRANSITION', `World States ${source.id} and ${target.id} differ in ${changedKeys.length} variable(s) without an explicit World Transition on the composed path.`, {
        fromStateId: source.id,
        toStateId: target.id,
        variableKeys: changedKeys,
      });
      continue;
    }

    if (!transitionEntry) continue;
    const transition = transitionEntry.node;
    const declaredChanges = new Map((transition.changes ?? []).map((change) => [change.key, change]));
    for (const key of changedKeys) {
      const change = declaredChanges.get(key);
      if (!change) {
        error('UNDECLARED_STATE_CHANGE', `Transition ${transition.id} does not declare the changed variable "${key}".`, {
          transitionId: transition.id,
          variableKey: key,
        });
        continue;
      }
      const expectedFrom = sourceVars.has(key) ? sourceVars.get(key) : null;
      const expectedTo = targetVars.has(key) ? targetVars.get(key) : null;
      if (!sameValue(change.from, expectedFrom) || !sameValue(change.to, expectedTo)) {
        error('STATE_TRANSITION_VALUE_MISMATCH', `Transition ${transition.id} does not match the "${key}" values in its source and target World States.`, {
          transitionId: transition.id,
          variableKey: key,
        });
      }
    }

    for (const [key, change] of declaredChanges) {
      const expectedFrom = sourceVars.has(key) ? sourceVars.get(key) : null;
      const expectedTo = targetVars.has(key) ? targetVars.get(key) : null;
      if (!sameValue(change.from, expectedFrom) || !sameValue(change.to, expectedTo)) {
        error('STATE_TRANSITION_VALUE_MISMATCH', `Transition ${transition.id} declares values for "${key}" that do not match its World States.`, {
          transitionId: transition.id,
          variableKey: key,
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    summary: {
      nodeCount: nodes.length,
      relationCount: edges.length,
      worldStateCount: worldStates.length,
      transitionCount: transitions.length,
      chronologyChecks,
      decisionCount: scenario.decisions?.length ?? 0,
    },
  };
}
