export const DIVERGENCE_MODEL_TYPES = Object.freeze([
  'EVENT_DRIVEN',
  'STATE_DRIVEN',
  'HYBRID',
]);

export function validateDivergenceModels(registry, graph) {
  const errors = [];
  const entries = Array.isArray(registry?.classifications) ? registry.classifications : [];
  const divergences = (graph?.nodes ?? []).filter((node) => node.kind === 'divergence');
  const knownIds = new Set(divergences.map((node) => node.id));
  const seen = new Set();

  if (registry?.schemaVersion !== 1) errors.push('Unsupported or missing divergence model schemaVersion (expected 1).');
  if (!Array.isArray(registry?.classifications)) errors.push('Registry must contain a classifications array.');

  for (const entry of entries) {
    if (!entry || typeof entry.divergenceId !== 'string' || !entry.divergenceId.trim()) {
      errors.push('Every classification must have a non-empty divergenceId.');
      continue;
    }
    if (seen.has(entry.divergenceId)) errors.push(`Duplicate classification: ${entry.divergenceId}`);
    seen.add(entry.divergenceId);
    if (!knownIds.has(entry.divergenceId)) errors.push(`Unknown Divergence: ${entry.divergenceId}`);
    if (!DIVERGENCE_MODEL_TYPES.includes(entry.model)) errors.push(`Invalid model for ${entry.divergenceId}: ${entry.model}`);
    if (typeof entry.rationale !== 'string' || !entry.rationale.trim()) errors.push(`Missing rationale: ${entry.divergenceId}`);
    if (typeof entry.source !== 'string' || !entry.source.trim()) errors.push(`Missing source: ${entry.divergenceId}`);
  }

  for (const divergence of divergences) {
    if (!seen.has(divergence.id)) errors.push(`Missing classification: ${divergence.id}`);
  }

  return {
    errors,
    divergenceCount: divergences.length,
    classificationCount: entries.length,
    modelCounts: Object.fromEntries(DIVERGENCE_MODEL_TYPES.map((type) => [
      type,
      entries.filter((entry) => entry.model === type).length,
    ])),
  };
}

export function assessModelCoverage(model, { events = 0, states = 0 } = {}) {
  if (model === 'EVENT_DRIVEN') {
    return events > 0 ? 'MATCH' : 'MISSING_EVENT_PATH';
  }
  if (model === 'STATE_DRIVEN') {
    return states > 0 ? 'MATCH' : 'MISSING_STATE_PATH';
  }
  if (model === 'HYBRID') {
    if (events > 0 && states > 0) return 'MATCH';
    if (events > 0) return 'STATE_PATH_MISSING';
    if (states > 0) return 'EVENT_PATH_MISSING';
    return 'EVENT_AND_STATE_PATH_MISSING';
  }
  return 'UNCLASSIFIED';
}
