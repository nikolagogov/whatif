import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnoseCausalModel } from '../src/lib/causality/model-diagnostics.mjs';

const event = { id: 'event-1', label: 'A pivotal event' };
const state = { id: 'state-1', label: 'A changed world' };
const contextual = { id: 'state-context', label: 'Contextually associated state' };

 test('event-driven model requires an event path but not a World State', () => {
  const result = diagnoseCausalModel({ model: 'EVENT_DRIVEN', events: [event] });
  assert.equal(result.status, 'EVENT_PATH_PRESENT');
  assert.deepEqual(result.required, ['TIMELINE_EVENT']);
  assert.equal(result.evidence.causallyReachedWorldStateCount, 0);
});

test('state-driven model distinguishes contextual association from causal reachability', () => {
  const result = diagnoseCausalModel({ model: 'STATE_DRIVEN', events: [event], contextualStates: [contextual] });
  assert.equal(result.status, 'STATE_CAUSAL_PATH_MISSING');
  assert.equal(result.contextualWorldStateCandidates.length, 1);
  assert.match(result.contextualWorldStateCandidates[0].note, /not established as a causal endpoint/);
});

test('hybrid model reports terminal events as breakpoints without inventing a missing relation', () => {
  const result = diagnoseCausalModel({ model: 'HYBRID', events: [event], contextualStates: [contextual], terminalEvents: [event] });
  assert.equal(result.status, 'STATE_CAUSAL_PATH_MISSING');
  assert.equal(result.breakpoints.length, 1);
  assert.match(result.breakpoints[0].note, /No outgoing explicit causal relation/);
  assert.match(result.reviewAction, /before adding any causal relation/);
});

test('hybrid model is satisfied only when event and state paths are both explicit', () => {
  const result = diagnoseCausalModel({ model: 'HYBRID', events: [event], states: [state] });
  assert.equal(result.status, 'MODEL_SATISFIED');
  assert.deepEqual(result.breakpoints, []);
  assert.deepEqual(result.contextualWorldStateCandidates, []);
});

test('diagnostics do not invent a target when no World State is associated', () => {
  const result = diagnoseCausalModel({ model: 'HYBRID', events: [event] });
  assert.equal(result.status, 'STATE_TARGET_NOT_IDENTIFIED');
  assert.deepEqual(result.contextualWorldStateCandidates, []);
  assert.equal(result.evidence.causallyReachedWorldStateCount, 0);
});
