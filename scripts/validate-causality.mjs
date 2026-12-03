
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import YAML from "yaml";

const ROOT = process.cwd();

const PATHS = {
  graph: path.join(ROOT, "src", "data", "content-graph.json"),
  relationships: path.join(
    ROOT,
    "src",
    "data",
    "relationship-types.yaml"
  ),
  causalRelations: path.join(ROOT, "src", "data", "causal-relations.yaml"),
};

const errors = [];
const warnings = [];

// Relationship types that participate in the unified causal sequence.
// Some are stored in the Content Graph in a structural direction; they are
// normalized below without changing the source graph.
const CAUSAL_TYPES = new Set([
  "causes",
  "results_in",
  "STATE_CAUSED_BY",
  "TRANSITION_FROM_STATE",
  "TRANSITION_TO_STATE",
  "TRANSITION_TRIGGERED_BY",
]);

function error(message) {
  errors.push(message);
}

function warn(message) {
  warnings.push(message);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Converts supported historical date strings into an interval.
 * Years use astronomical numbering internally:
 * 1 BC = year 0, 2 BC = year -1.
 *
 * Returns null when the date cannot be interpreted reliably.
 */


function parseHistoricalDate(value) {
  // Prefer the human-readable label when present. Some imported graph
  // records have a correct historical label but an inconsistent numeric
  // year field; using the label avoids false chronology contradictions.
  if (value && typeof value === "object" && !Array.isArray(value)) {
    if (typeof value.label === "string" && value.label.trim()) {
      const fromLabel = parseHistoricalDate(value.label);
      if (fromLabel) return fromLabel;
    }

    const start = value.startYear;
    const end = value.endYear ?? value.startYear;

    if (
      Number.isFinite(start) &&
      Number.isFinite(end) &&
      start <= end
    ) {
      return { start, end };
    }

    value = value.label;
  }

  if (typeof value !== "string" && typeof value !== "number") {
    return null;
  }

  const text = String(value).trim();

  if (!text) return null;

  // Exact year: 323 BC, 476 AD, 476 CE, 1200
  const exactYear = text.match(
    /^(\d{1,4})\s*(BC|BCE|AD|CE)?$/i
  );

  if (exactYear) {
    const year = Number(exactYear[1]);
    const era = (exactYear[2] ?? "CE").toUpperCase();

    if (year < 1) return null;

    const normalized =
      era === "BC" || era === "BCE" ? 1 - year : year;

    return { start: normalized, end: normalized };
  }

  // Century: 2nd century AD, 3rd century, 1st century BC
  const century = text.match(
    /^(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+century(?:\s+(BC|BCE|AD|CE))?$/i
  );

  if (century) {
    const number = Number(century[1]);
    const era = (century[2] ?? "CE").toUpperCase();

    if (number < 1) return null;

    if (era === "BC" || era === "BCE") {
      return {
        start: 1 - number * 100,
        end: 1 - (number - 1) * 100,
      };
    }

    return {
      start: (number - 1) * 100 + 1,
      end: number * 100,
    };
  }

  // Century range: 3rd–2nd centuries BC
  const centuryRange = text.match(
    /^(\d{1,2})(?:st|nd|rd|th)?\s*[-–—]\s*(\d{1,2})(?:st|nd|rd|th)?\s+centuries(?:\s+(BC|BCE|AD|CE))?$/i
  );

  if (centuryRange) {
    const first = Number(centuryRange[1]);
    const second = Number(centuryRange[2]);
    const era = (centuryRange[3] ?? "CE").toUpperCase();

    if (first < 1 || second < 1) return null;

    if (era === "BC" || era === "BCE") {
      return {
        start: 1 - Math.max(first, second) * 100,
        end: 1 - (Math.min(first, second) - 1) * 100,
      };
    }

    return {
      start: (Math.min(first, second) - 1) * 100 + 1,
      end: Math.max(first, second) * 100,
    };
  }

  // Year interval: 1150-1200 or 1150–1200
  const interval = text.match(
    /^(\d{1,4})\s*[-–—]\s*(\d{1,4})$/
  );

  if (interval) {
    const start = Number(interval[1]);
    const end = Number(interval[2]);

    if (start < 1 || end < start) return null;

    return { start, end };
  }

  // BC/BCE year interval: 321–320 BC
  const bcInterval = text.match(
    /^(\d{1,4})\s*[-–—]\s*(\d{1,4})\s*(BC|BCE)$/i
  );

  if (bcInterval) {
    const first = Number(bcInterval[1]);
    const second = Number(bcInterval[2]);

    if (first < 1 || second < 1) return null;

    return {
      start: 1 - Math.max(first, second),
      end: 1 - Math.min(first, second),
    };
  }

  // BC/BCE year interval: 321 BC – 320 BC
  const repeatedEraInterval = text.match(
    /^(\d{1,4})\s*(BC|BCE)\s*[-–—]\s*(\d{1,4})\s*(BC|BCE)$/i
  );

  if (repeatedEraInterval) {
    const first = Number(repeatedEraInterval[1]);
    const second = Number(repeatedEraInterval[3]);

    if (first < 1 || second < 1) return null;

    return {
      start: 1 - Math.max(first, second),
      end: 1 - Math.min(first, second),
    };
  }

  // Broad periods such as "Medieval period" remain unsupported.
  return null;
}

function describeNode(node) {
  return node.label ?? node.title ?? node.id;
}

function validate() {
  const graph = JSON.parse(
    fs.readFileSync(PATHS.graph, "utf8")
  );

  const registry = YAML.parse(
    fs.readFileSync(PATHS.relationships, "utf8")
  );
  const causalRegistry = YAML.parse(
    fs.readFileSync(PATHS.causalRelations, "utf8")
  );

  if (!Array.isArray(graph?.nodes)) {
    throw new Error("Content Graph must contain a nodes array.");
  }

  if (!Array.isArray(graph?.edges)) {
    throw new Error("Content Graph must contain an edges array.");
  }

  if (!Array.isArray(registry?.relationships)) {
    throw new Error(
      'relationship-types.yaml must contain a "relationships" array.'
    );
  }

  if (!Array.isArray(causalRegistry?.relations)) {
    throw new Error(
      'causal-relations.yaml must contain a "relations" array.'
    );
  }

  const nodes = new Map();

  for (const node of graph.nodes) {
    if (!isNonEmptyString(node?.id)) {
      error("Graph contains a node without a valid ID.");
      continue;
    }

    if (nodes.has(node.id)) {
      error(`Duplicate graph node ID "${node.id}".`);
      continue;
    }

    nodes.set(node.id, node);
  }

  const relationshipDefinitions = new Map();

  for (const definition of registry.relationships) {
    if (!isNonEmptyString(definition?.id)) {
      error("Relationship registry contains an invalid ID.");
      continue;
    }

    relationshipDefinitions.set(definition.id, definition);
  }

  const causalDefinitions = [...relationshipDefinitions.values()]
    .filter(
      (definition) =>
        definition.category === "causal" ||
        CAUSAL_TYPES.has(definition.id)
    );

  const expectedCategories = {
    causes: "causal",
    results_in: "causal",
    STATE_CAUSED_BY: "causal",
    TRANSITION_FROM_STATE: "structural",
    TRANSITION_TO_STATE: "structural",
    TRANSITION_TRIGGERED_BY: "structural",
  };

  for (const [type, expectedCategory] of Object.entries(expectedCategories)) {
    const definition = relationshipDefinitions.get(type);

    if (!definition) {
      error(`Causal-flow relationship type "${type}" is not registered.`);
    } else if (definition.category !== expectedCategory) {
      error(
        `Relationship "${type}" must have category "${expectedCategory}".`
      );
    }
  }

  const causalEdges = graph.edges.filter((edge) =>
    CAUSAL_TYPES.has(edge?.type)
  );

  // The canonical registry is the source of truth. The graph must contain
  // exactly the same causal relationships, without omissions or extras.
  const canonicalById = new Map();
  for (const relation of causalRegistry.relations) {
    if (
      !isNonEmptyString(relation?.id) ||
      !CAUSAL_TYPES.has(relation?.type) ||
      !isNonEmptyString(relation?.from) ||
      !isNonEmptyString(relation?.to)
    ) {
      error("Causal relation registry contains an invalid entry.");
      continue;
    }
    if (canonicalById.has(relation.id)) {
      error(`Duplicate canonical causal relation ID "${relation.id}".`);
      continue;
    }
    canonicalById.set(relation.id, relation);
  }

  const graphCausalById = new Map(causalEdges.map(edge => [edge.id, edge]));
  for (const [id, relation] of canonicalById) {
    const edge = graphCausalById.get(id);
    if (!edge) {
      error(`Canonical causal relation "${id}" is missing from the Content Graph.`);
      continue;
    }
    for (const field of ["type", "from", "to"]) {
      if (edge[field] !== relation[field]) {
        error(`Causal relation "${id}" differs between registry and Content Graph (${field}).`);
      }
    }
  }
  for (const id of graphCausalById.keys()) {
    if (!canonicalById.has(id)) {
      error(`Content Graph causal edge "${id}" is not declared in causal-relations.yaml.`);
    }
  }

  // Normalize stored relationships into causal-flow direction:
  // divergence -> event -> transition -> resulting state.
  // STATE_CAUSED_BY is stored state -> event, so reverse it here.
  // TRANSITION_FROM_STATE is stored transition -> source state, so reverse it.
  // TRANSITION_TRIGGERED_BY is stored transition -> event, so reverse it.
  const causalArcs = causalEdges.map((edge) => {
    if (edge.type === "STATE_CAUSED_BY" || edge.type === "TRANSITION_FROM_STATE" || edge.type === "TRANSITION_TRIGGERED_BY") {
      return { ...edge, from: edge.to, to: edge.from, normalized: true };
    }
    return { ...edge, normalized: false };
  });

  const edgeKeys = new Set();
  const adjacency = new Map();
  const reverseAdjacency = new Map();
  // Includes structural divergence-to-state membership links for reachability
  // only; these links do not participate in causal cycle or chronology checks.
  const reachabilityAdjacency = new Map();
  const causalNodeIds = new Set();

  function addConnection(map, from, to) {
    if (!map.has(from)) map.set(from, new Set());
    map.get(from).add(to);
  }

  // Validate causal edges and build the directed graph.
  for (const edge of causalEdges) {
    if (
      !isNonEmptyString(edge?.from) ||
      !isNonEmptyString(edge?.to)
    ) {
      error("A causal edge has an invalid source or target.");
      continue;
    }

    const source = nodes.get(edge.from);
    const target = nodes.get(edge.to);

    if (!source) {
      error(
        `Causal edge "${edge.id}" references missing source "${edge.from}".`
      );
      continue;
    }

    if (!target) {
      error(
        `Causal edge "${edge.id}" references missing target "${edge.to}".`
      );
      continue;
    }

    if (edge.from === edge.to) {
      error(`Causal self-loop detected on "${edge.from}".`);
      continue;
    }

    const definition = relationshipDefinitions.get(edge.type);

    if (!definition) {
      error(`Unknown causal relationship type "${edge.type}".`);
      continue;
    }

    if (
      !Array.isArray(definition.from) ||
      !definition.from.includes(source.kind)
    ) {
      error(
        `Invalid source kind "${source.kind}" for "${edge.type}" (${edge.from}).`
      );
    }

    if (
      !Array.isArray(definition.to) ||
      !definition.to.includes(target.kind)
    ) {
      error(
        `Invalid target kind "${target.kind}" for "${edge.type}" (${edge.to}).`
      );
    }

    const key = `${edge.type}|${edge.from}|${edge.to}`;

    if (edgeKeys.has(key)) {
      warn(
        `Duplicate causal relationship: ${edge.type} "${edge.from}" -> "${edge.to}".`
      );
    }

    edgeKeys.add(key);

    const arc = causalArcs.find((candidate) => candidate.id === edge.id) ?? edge;
    addConnection(adjacency, arc.from, arc.to);
    addConnection(reverseAdjacency, arc.to, arc.from);
    addConnection(reachabilityAdjacency, arc.from, arc.to);
    // STATE_CAUSED_BY points from a state to its cause in the source graph;
    // for scenario-membership reachability, the linked event must also be
    // discoverable from that state (without changing causal arc direction).
    if (edge.type === "STATE_CAUSED_BY") {
      addConnection(reachabilityAdjacency, arc.to, arc.from);
    }

    causalNodeIds.add(arc.from);
    causalNodeIds.add(arc.to);
  }

  // Validate endpoint kinds against the stored relationship definitions.
  // The graph's original edge direction remains authoritative here.
  for (const edge of causalEdges) {
    const source = nodes.get(edge.from);
    const target = nodes.get(edge.to);

    if (!source || !target) continue;

    const expectedKinds = {
      causes: ["divergence", "timeline-event"],
      results_in: ["timeline-event", "timeline-event"],
      STATE_CAUSED_BY: ["world-state", "timeline-event"],
      TRANSITION_FROM_STATE: ["world-transition", "world-state"],
      TRANSITION_TO_STATE: ["world-transition", "world-state"],
      TRANSITION_TRIGGERED_BY: ["world-transition", "timeline-event"],
    }[edge.type];

    if (expectedKinds &&
      (source.kind !== expectedKinds[0] || target.kind !== expectedKinds[1])) {
      error(
        `"${edge.type}" must connect ${expectedKinds[0]} -> ${expectedKinds[1]}; found "${source.kind}" -> "${target.kind}" (${edge.from} -> ${edge.to}).`
      );
    }
  }

  // Detect directed cycles using DFS.
  const visiting = new Set();
  const visited = new Set();
  const reportedCycles = new Set();

  function visit(nodeId, stack) {
    if (visiting.has(nodeId)) {
      const start = stack.indexOf(nodeId);
      const cycle = [...stack.slice(start), nodeId];
      const signature = [...new Set(cycle)].sort().join("|");

      if (!reportedCycles.has(signature)) {
        reportedCycles.add(signature);
        error(`Causal cycle detected: ${cycle.join(" -> ")}.`);
      }

      return;
    }

    if (visited.has(nodeId)) return;

    visiting.add(nodeId);
    stack.push(nodeId);

    for (const nextId of adjacency.get(nodeId) ?? []) {
      visit(nextId, stack);
    }

    stack.pop();
    visiting.delete(nodeId);
    visited.add(nodeId);
  }

  for (const nodeId of causalNodeIds) {
    visit(nodeId, []);
  }

  // Check chronology only when both dates can be interpreted.
  // Report a contradiction only when the cause is definitely later
  // than the effect, not when the intervals merely overlap.
  let chronologyChecks = 0;
  let chronologySkipped = 0;

  for (const edge of causalArcs) {
    const source = nodes.get(edge.from);
    const target = nodes.get(edge.to);

    if (!source || !target) continue;

    const sourceDate = parseHistoricalDate(source.time ?? source.date);
    const targetDate = parseHistoricalDate(target.time ?? target.date);

    if (!sourceDate || !targetDate) {
      chronologySkipped += 1;
      continue;
    }

    chronologyChecks += 1;

    if (sourceDate.start > targetDate.end) {
      error(
        `Chronology contradiction: "${describeNode(source)}" (${source.time?.label ?? source.date ?? "undated"}) precedes "${describeNode(target)}" (${target.time?.label ?? target.date ?? "undated"}) in the causal graph, but the source is later.`
      );
    }
  }

  // Check whether timeline events are associated with a divergence.
  // STATE_OF_DIVERGENCE is stored world-state -> divergence; reverse it here
  // as divergence -> world-state. STATE_CAUSED_BY is traversable in either
  // direction for this association check, while its causal direction remains
  // unchanged above. These structural/association links are excluded from
  // causal cycle and chronology checks.
  for (const edge of graph.edges.filter((item) => item?.type === "STATE_OF_DIVERGENCE")) {
    if (nodes.has(edge.from) && nodes.has(edge.to)) {
      addConnection(reachabilityAdjacency, edge.to, edge.from);
    }
  }

  const divergences = [...nodes.values()].filter(
    (node) => node.kind === "divergence"
  );

  const reachableFromDivergence = new Set();

  for (const divergence of divergences) {
    const queue = [divergence.id];
    const seen = new Set([divergence.id]);

    while (queue.length > 0) {
      const current = queue.shift();

      for (const nextId of reachabilityAdjacency.get(current) ?? []) {
        if (seen.has(nextId)) continue;

        seen.add(nextId);
        queue.push(nextId);
      }
    }

    for (const id of seen) {
      if (nodes.get(id)?.kind === "timeline-event") {
        reachableFromDivergence.add(id);
      }
    }
  }

  const causalTimelineEvents = [...causalNodeIds].filter(
    (id) => nodes.get(id)?.kind === "timeline-event"
  );

  for (const eventId of causalTimelineEvents) {
    if (!reachableFromDivergence.has(eventId)) {
      warn(
        `Timeline event "${eventId}" participates in causal relationships but is not associated with any divergence through linked world states and causal relationships.`
      );
    }
  }

  // A divergence without an outgoing "causes" edge may simply be
  // unfinished content, so report it as a warning.
  const divergencesWithCauses = new Set(
    causalEdges
      .filter((edge) => edge.type === "causes")
      .map((edge) => edge.from)
  );

  for (const divergence of divergences) {
    if (!divergencesWithCauses.has(divergence.id)) {
      warn(
        `Divergence "${divergence.id}" has no outgoing "causes" relationship.`
      );
    }
  }

  console.log("");
  console.log("HAD IT GONE — Causality Validation");
  console.log("---------------------------------");
  console.log(`Nodes:                 ${nodes.size}`);
  console.log(`Causal relationship types: ${causalDefinitions.length}`);
  console.log(`Causal relationships:   ${causalEdges.length}`);
  console.log(`Normalized causal arcs: ${causalArcs.length}`);
  console.log(`  Timeline links:       ${causalEdges.filter((edge) => edge.type === "causes" || edge.type === "results_in").length}`);
  console.log(`  State cause links:    ${causalEdges.filter((edge) => edge.type === "STATE_CAUSED_BY").length}`);
  console.log(`  Transition links:     ${causalEdges.filter((edge) => edge.type.startsWith("TRANSITION_")).length}`);
  console.log(`Chronology checks:      ${chronologyChecks}`);
  console.log(`Chronology skipped:     ${chronologySkipped}`);
  console.log(`Errors:                 ${errors.length}`);
  console.log(`Warnings:               ${warnings.length}`);

  if (warnings.length > 0) {
    console.log("\nWARNINGS");

    for (const message of warnings) {
      console.warn(`  ! ${message}`);
    }
  }

  if (errors.length > 0) {
    console.log("\nERRORS");

    for (const message of errors) {
      console.error(`  ✗ ${message}`);
    }

    console.error("\n✗ Causality validation failed.");
    process.exitCode = 1;
  } else if (warnings.length > 0) {
    console.warn("\n⚠ Causality validation passed with warnings.");
  } else {
    console.log("\n✓ Causality validation passed.");
  }
}

try {
  for (const filePath of Object.values(PATHS)) {
    if (!fs.existsSync(filePath)) {
      throw new Error(
        `Required file not found: ${path.relative(ROOT, filePath)}`
      );
    }
  }

  validate();
} catch (cause) {
  console.error(`\nFATAL: ${cause.message}`);
  process.exitCode = 1;
}