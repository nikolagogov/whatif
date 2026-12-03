/**
 * Diagnoses explicit causal-path coverage against an editorial scenario model.
 * This module identifies evidence and review frontiers; it never infers relations.
 */
export function diagnoseCausalModel({
  model,
  events = [],
  states = [],
  contextualStates = [],
  terminalEvents = [],
}) {
  const eventCount = events.length;
  const stateCount = states.length;
  const contextualStateCount = contextualStates.length;
  let status;
  let explanation;
  let required;

  if (model === 'EVENT_DRIVEN') {
    status = eventCount > 0 ? 'EVENT_PATH_PRESENT' : 'EVENT_PATH_MISSING';
    explanation = eventCount > 0
      ? 'An explicit causal event path exists; a World State is not required by this model.'
      : 'The model expects an event path, but no causally reachable Timeline Event is present.';
    required = ['TIMELINE_EVENT'];
  } else if (model === 'STATE_DRIVEN') {
    if (stateCount > 0) {
      status = 'MODEL_SATISFIED';
      explanation = 'At least one World State is reachable through explicit causal relations.';
    } else if (contextualStateCount > 0) {
      status = 'STATE_CAUSAL_PATH_MISSING';
      explanation = 'World States are associated contextually, but none is reached through an explicit causal path.';
    } else {
      status = 'STATE_TARGET_NOT_IDENTIFIED';
      explanation = 'No causally reachable or contextually associated World State is identified in the graph.';
    }
    required = ['WORLD_STATE'];
  } else if (model === 'HYBRID') {
    if (eventCount > 0 && stateCount > 0) {
      status = 'MODEL_SATISFIED';
      explanation = 'Both an explicit event path and an explicit path to a World State are present.';
    } else if (eventCount > 0 && contextualStateCount > 0) {
      status = 'STATE_CAUSAL_PATH_MISSING';
      explanation = 'The event path exists; associated World States are contextual only and are not causally reached.';
    } else if (eventCount > 0) {
      status = 'STATE_TARGET_NOT_IDENTIFIED';
      explanation = 'The event path exists, but no World State target is identified in the graph.';
    } else if (stateCount > 0) {
      status = 'EVENT_CAUSAL_PATH_MISSING';
      explanation = 'A World State is causally reachable, but no Timeline Event path is present.';
    } else {
      status = 'EVENT_AND_STATE_PATH_MISSING';
      explanation = 'Neither an event path nor a causal path to a World State is present.';
    }
    required = ['TIMELINE_EVENT', 'WORLD_STATE'];
  } else {
    status = 'UNCLASSIFIED_MODEL';
    explanation = 'No supported scenario model is assigned.';
    required = [];
  }

  return {
    status,
    explanation,
    required,
    evidence: {
      reachableTimelineEventCount: eventCount,
      causallyReachedWorldStateCount: stateCount,
      contextualWorldStateCandidateCount: contextualStateCount,
    },
    breakpoints: terminalEvents.map((event) => ({
      id: event.id,
      label: event.label,
      kind: 'terminal-event',
      note: 'No outgoing explicit causal relation is recorded from this event.',
    })),
    contextualWorldStateCandidates: contextualStates.map((state) => ({
      id: state.id,
      label: state.label,
      note: 'Contextual association only; not established as a causal endpoint.',
    })),
    reviewAction: status === 'MODEL_SATISFIED'
      ? 'No model-coverage action indicated.'
      : 'Editorial review required. Confirm the intended outcome and supporting evidence before adding any causal relation.',
  };
}
