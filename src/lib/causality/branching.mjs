/**
 * Explicit causal branch model for the HAD IT GONE Content Graph.
 *
 * A branch set defines mutually exclusive alternatives from one shared split
 * node. Nested branch sets extend a selected parent alternative. Every path is
 * composed exclusively of canonical causal relation IDs; this module never
 * creates or infers causal edges.
 */

import { buildCausalityIndex } from './engine.mjs';

function issue(code, message, branchSetId = null, branchId = null) {
  return { code, message, branchSetId, branchId };
}

function normalizeRegistry(registry) {
  if (!registry || !Array.isArray(registry.branchSets)) {
    throw new TypeError('Causal branch registry must contain a branchSets array.');
  }
  return registry.branchSets;
}

function resolvePaths(index, branchSets) {
  const arcById = new Map(index.arcs.map((arc) => [arc.id, arc]));
  const paths = new Map();
  for (const set of branchSets) {
    if (!Array.isArray(set?.branches)) continue;
    for (const branch of set.branches) {
      let current = set.splitNodeId;
      const nodeIds = [current];
      let valid = true;
      for (const relationId of branch.pathRelationIds ?? []) {
        const arc = arcById.get(relationId);
        if (!arc || arc.from !== current) { valid = false; break; }
        current = arc.to;
        nodeIds.push(current);
      }
      paths.set(`${set.id}/${branch.id}`, { valid, nodeIds, terminalNodeId: current });
    }
  }
  return paths;
}

/** Validate branch alternatives, nested lineage, and explicit incompatibilities. */
export function validateBranchRegistry(graph, registry) {
  const errors = [];
  const warnings = [];
  let branchCount = 0;
  let pathRelationCount = 0;

  if (!Array.isArray(graph?.nodes) || !Array.isArray(graph?.edges)) {
    throw new TypeError('Content Graph must contain nodes and edges arrays.');
  }

  let branchSets;
  try {
    branchSets = normalizeRegistry(registry);
  } catch (error) {
    return {
      valid: false,
      errors: [issue('INVALID_REGISTRY', error.message)],
      warnings,
      summary: { branchSetCount: 0, rootBranchSetCount: 0, nestedBranchSetCount: 0, branchCount: 0, pathRelationCount: 0 },
    };
  }

  const index = buildCausalityIndex(graph);
  const arcById = new Map(index.arcs.map((arc) => [arc.id, arc]));
  const setById = new Map();
  const branchByRef = new Map();
  const splitPaths = new Map();
  let rootBranchSetCount = 0;
  let nestedBranchSetCount = 0;

  for (const set of branchSets) {
    if (!set || typeof set !== 'object') {
      errors.push(issue('INVALID_BRANCH_SET', 'Branch set must be an object.'));
      continue;
    }
    const setId = String(set.id ?? '');
    if (!setId) {
      errors.push(issue('MISSING_BRANCH_SET_ID', 'Branch set is missing an id.'));
      continue;
    }
    if (setById.has(setId)) errors.push(issue('DUPLICATE_BRANCH_SET_ID', `Duplicate branch set id: ${setId}`, setId));
    else setById.set(setId, set);

    if (!index.nodes.has(set.splitNodeId)) {
      errors.push(issue('UNKNOWN_SPLIT_NODE', `Unknown split node: ${set.splitNodeId}`, setId));
    }
    if (set.parent) nestedBranchSetCount += 1;
    else rootBranchSetCount += 1;

    if (!Array.isArray(set.branches) || set.branches.length < 2) {
      errors.push(issue('INSUFFICIENT_ALTERNATIVES', 'A branch set must contain at least two alternatives.', setId));
      continue;
    }

    const branchIds = new Set();
    const firstRelationIds = new Set();
    for (const branch of set.branches) {
      branchCount += 1;
      const branchId = String(branch?.id ?? '');
      if (!branchId) errors.push(issue('MISSING_BRANCH_ID', 'Branch is missing an id.', setId));
      else if (branchIds.has(branchId)) errors.push(issue('DUPLICATE_BRANCH_ID', `Duplicate branch id: ${branchId}`, setId, branchId));
      branchIds.add(branchId);
      if (branchId) branchByRef.set(`${setId}/${branchId}`, { set, branch });

      if (!Array.isArray(branch?.pathRelationIds) || branch.pathRelationIds.length === 0) {
        errors.push(issue('EMPTY_BRANCH_PATH', 'Branch must list at least one canonical relation id.', setId, branchId || null));
        continue;
      }

      pathRelationCount += branch.pathRelationIds.length;
      const firstId = branch.pathRelationIds[0];
      if (firstRelationIds.has(firstId)) {
        errors.push(issue('SAME_FIRST_RELATION', `Alternatives must leave the split node through distinct relations: ${firstId}`, setId, branchId || null));
      }
      firstRelationIds.add(firstId);

      let expectedFrom = set.splitNodeId;
      const seenRelations = new Set();
      const seenNodes = new Set([expectedFrom]);
      for (const relationId of branch.pathRelationIds) {
        if (seenRelations.has(relationId)) {
          errors.push(issue('REPEATED_RELATION', `Relation repeated in branch path: ${relationId}`, setId, branchId || null));
          break;
        }
        seenRelations.add(relationId);
        const arc = arcById.get(relationId);
        if (!arc) {
          errors.push(issue('UNKNOWN_CAUSAL_RELATION', `Relation is not a normalized causal relation: ${relationId}`, setId, branchId || null));
          break;
        }
        if (arc.from !== expectedFrom) {
          errors.push(issue('DISCONNECTED_BRANCH_PATH', `Expected relation from ${expectedFrom}, but ${relationId} starts at ${arc.from}.`, setId, branchId || null));
          break;
        }
        expectedFrom = arc.to;
        if (seenNodes.has(expectedFrom)) {
          errors.push(issue('CYCLIC_BRANCH_PATH', `Branch path revisits node ${expectedFrom}.`, setId, branchId || null));
          break;
        }
        seenNodes.add(expectedFrom);
      }
      if (branch.terminalNodeId && branch.terminalNodeId !== expectedFrom) {
        errors.push(issue('TERMINAL_NODE_MISMATCH', `Declared terminal ${branch.terminalNodeId} does not match path endpoint ${expectedFrom}.`, setId, branchId || null));
      }
      if (!branch.label || !String(branch.label).trim()) errors.push(issue('MISSING_BRANCH_LABEL', 'Branch requires an editorial label.', setId, branchId || null));
      if (!branch.assumption || !String(branch.assumption).trim()) errors.push(issue('MISSING_BRANCH_ASSUMPTION', 'Branch requires an explicit scenario assumption.', setId, branchId || null));
      splitPaths.set(`${setId}/${branchId}`, { nodeIds: [...seenNodes], terminalNodeId: expectedFrom });
    }
  }

  // Parent links must form a forest; cyclic lineage would make scenario
  // selection impossible to resolve deterministically.
  for (const set of branchSets) {
    if (!set?.id || !set.parent) continue;
    const visitedParents = new Set([set.id]);
    let cursor = set;
    while (cursor?.parent) {
      const parentId = cursor.parent.branchSetId;
      if (visitedParents.has(parentId)) {
        errors.push(issue('CYCLIC_BRANCH_LINEAGE', `Cyclic branch-set lineage detected at ${parentId}.`, set.id));
        break;
      }
      visitedParents.add(parentId);
      cursor = setById.get(parentId);
    }
  }

  // A nested split must lie on the exact parent alternative it extends.
  for (const set of branchSets) {
    if (!set?.parent) continue;
    const setId = String(set.id ?? '');
    const parentSetId = set.parent.branchSetId;
    const parentBranchId = set.parent.branchId;
    const parentRef = `${parentSetId}/${parentBranchId}`;
    const parent = branchByRef.get(parentRef);
    if (!parent) {
      errors.push(issue('UNKNOWN_PARENT_BRANCH', `Parent branch not found: ${parentRef}`, setId));
      continue;
    }
    const parentPath = splitPaths.get(parentRef);
    if (parentPath && !parentPath.nodeIds.includes(set.splitNodeId)) {
      errors.push(issue('SPLIT_OUTSIDE_PARENT_PATH', `Split node ${set.splitNodeId} is not on parent branch ${parentRef}.`, setId));
    }
    if (parentSetId === setId) errors.push(issue('SELF_PARENT_BRANCH_SET', 'A branch set cannot be its own parent.', setId));
  }

  // Explicit exclusions are symmetric in meaning; one declaration is enough.
  for (const [ref, entry] of branchByRef) {
    for (const excluded of entry.branch.excludes ?? []) {
      const targetRef = `${excluded.branchSetId}/${excluded.branchId}`;
      if (!branchByRef.has(targetRef)) {
        errors.push(issue('UNKNOWN_EXCLUSION_TARGET', `Excluded alternative not found: ${targetRef}`, entry.set.id, entry.branch.id));
      } else if (targetRef === ref) {
        errors.push(issue('SELF_EXCLUSION', 'An alternative cannot exclude itself.', entry.set.id, entry.branch.id));
      }
    }
  }

  if (branchSets.length === 0) {
    warnings.push(issue('NO_BRANCH_SETS_DEFINED', 'No alternative causal branch sets are defined yet; no branches were inferred from the graph.'));
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    summary: { branchSetCount: branchSets.length, rootBranchSetCount, nestedBranchSetCount, branchCount, pathRelationCount },
  };
}

/** Resolve all alternatives in one branch set into explicit node/relation sequences. */
export function resolveBranchSet(graphOrIndex, registry, branchSetId) {
  const index = graphOrIndex?.nodes instanceof Map ? graphOrIndex : buildCausalityIndex(graphOrIndex);
  const branchSets = normalizeRegistry(registry);
  const set = branchSets.find((entry) => entry.id === branchSetId);
  if (!set) throw new Error(`Unknown causal branch set: ${branchSetId}`);
  const arcById = new Map(index.arcs.map((arc) => [arc.id, arc]));
  const branches = set.branches.map((branch) => {
    let current = set.splitNodeId;
    const nodes = [index.nodes.get(current)];
    const edges = [];
    for (const relationId of branch.pathRelationIds) {
      const arc = arcById.get(relationId);
      if (!arc || arc.from !== current) throw new Error(`Invalid path in branch ${branch.id} at relation ${relationId}`);
      edges.push(arc);
      current = arc.to;
      nodes.push(index.nodes.get(current));
    }
    return { id: branch.id, label: branch.label, assumption: branch.assumption ?? null, terminalNodeId: current, nodes, edges };
  });
  return { id: set.id, label: set.label, splitNodeId: set.splitNodeId, parent: set.parent ?? null, branches };
}

/**
 * Resolve a coherent scenario selection. `selections` maps branchSetId to
 * branchId. Nested choices are valid only when their parent alternative is
 * also selected. Explicit exclusions prevent incompatible combinations.
 */
export function resolveBranchScenario(graphOrIndex, registry, selections) {
  const validation = validateBranchRegistry(
    { nodes: [...(graphOrIndex?.nodes instanceof Map ? graphOrIndex.nodes.values() : graphOrIndex.nodes)],
      edges: graphOrIndex?.arcs ? graphOrIndex.arcs.map((arc) => ({ id: arc.id, type: arc.type, from: arc.sourceFrom, to: arc.sourceTo, evidence: arc.evidence, article: arc.article })) : graphOrIndex.edges },
    registry,
  );
  if (!validation.valid) throw new Error(`Invalid branch registry: ${validation.errors.map((e) => e.code).join(', ')}`);
  if (!selections || typeof selections !== 'object' || Array.isArray(selections)) throw new TypeError('Selections must map branch-set IDs to branch IDs.');
  const index = graphOrIndex?.nodes instanceof Map ? graphOrIndex : buildCausalityIndex(graphOrIndex);
  const sets = normalizeRegistry(registry);
  const setById = new Map(sets.map((set) => [set.id, set]));
  const selected = new Map(Object.entries(selections));

  for (const [setId, branchId] of selected) {
    const set = setById.get(setId);
    if (!set) throw new Error(`Unknown branch set selection: ${setId}`);
    if (!set.branches.some((branch) => branch.id === branchId)) throw new Error(`Unknown branch ${branchId} in set ${setId}`);
    if (set.parent && selected.get(set.parent.branchSetId) !== set.parent.branchId) {
      throw new Error(`Nested branch set ${setId} requires ${set.parent.branchSetId}/${set.parent.branchId}`);
    }
  }

  const selectedRefs = [...selected].map(([setId, branchId]) => ({ setId, branchId }));
  for (const current of selectedRefs) {
    const branch = setById.get(current.setId).branches.find((entry) => entry.id === current.branchId);
    for (const excluded of branch.excludes ?? []) {
      if (selected.get(excluded.branchSetId) === excluded.branchId) {
        throw new Error(`Incompatible branch selection: ${current.setId}/${current.branchId} excludes ${excluded.branchSetId}/${excluded.branchId}`);
      }
    }
    for (const other of selectedRefs) {
      if (other.setId === current.setId && other.branchId === current.branchId) continue;
      const otherBranch = setById.get(other.setId).branches.find((entry) => entry.id === other.branchId);
      if ((otherBranch.excludes ?? []).some((excluded) => excluded.branchSetId === current.setId && excluded.branchId === current.branchId)) {
        throw new Error(`Incompatible branch selection: ${other.setId}/${other.branchId} excludes ${current.setId}/${current.branchId}`);
      }
    }
  }

  const resolved = [];
  for (const [setId, branchId] of selected) {
    const set = setById.get(setId);
    const branch = resolveBranchSet(index, registry, setId).branches.find((entry) => entry.id === branchId);
    resolved.push({ branchSetId: setId, parent: set.parent ?? null, ...branch });
  }
  return { selections: Object.fromEntries(selected), branches: resolved };
}
