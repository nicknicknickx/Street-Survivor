import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeStagedLifeEvent, EVENT_POOL } from './events.js';

test('normalizeStagedLifeEvent round-trips staged hook for entity snapshots', () => {
  const hook = {
    id: 'bill_due',
    hook: EVENT_POOL.find(e => e.id === 'bill_due').hook,
    effects: {},
    prompts: EVENT_POOL.find(e => e.id === 'bill_due').prompts
  };
  const liveState = {
    charData: { firstName: 'Grant' },
    stagedLifeEvent: normalizeStagedLifeEvent(hook)
  };
  assert.equal(liveState.stagedLifeEvent.id, 'bill_due');
  assert.ok(liveState.stagedLifeEvent.prompts.length >= 2);
  const restored = normalizeStagedLifeEvent(liveState.stagedLifeEvent);
  assert.equal(restored.prompts[0], hook.prompts[0]);
});