import test from 'node:test';
import assert from 'node:assert/strict';
import { pickLifeEventHook, applyStructuredEventEffects, filterActionPrompts } from './events.js';

test('pickLifeEventHook is deterministic for same context', () => {
  const ctx = { year: 1998, hour: 14, location: 'Portland', gameTimeIso: '1998-06-01T14:00:00.000Z', questCount: 1 };
  const a = pickLifeEventHook(ctx);
  const b = pickLifeEventHook(ctx);
  if (a && b) {
    assert.equal(a.id, b.id);
  } else {
    assert.equal(a, b);
  }
});

test('applyStructuredEventEffects queues consequence', () => {
  const hook = pickLifeEventHook({ year: 2026, hour: 10, location: 'Denver', gameTimeIso: '2026-01-01T10:00:00.000Z', questCount: 0 });
  if (!hook) return;
  const { consequences } = applyStructuredEventEffects({ consequences: [] }, hook);
  if (hook.effects?.consequence) {
    assert.ok(consequences.length >= 1);
  }
});

test('filterActionPrompts drops pure sensory fluff', () => {
  const out = filterActionPrompts([
    'You smell rain on the concrete',
    'Ask the clerk about work',
    'look around'
  ]);
  assert.ok(!out.some(p => /smell rain/i.test(p)));
  assert.ok(out.some(p => /Ask the clerk/i.test(p)));
});