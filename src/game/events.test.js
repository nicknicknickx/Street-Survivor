import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pickLifeEventHook,
  applyStructuredEventEffects,
  applyLifeEventHook,
  filterActionPrompts,
  EVENT_POOL
} from './events.js';

test('pickLifeEventHook survives empty filtered pool', () => {
  const hook = pickLifeEventHook({
    year: 2026,
    hour: 14,
    location: 'Industrial',
    stats: { heat: 99, money: 1 },
    gameTimeIso: '2026-01-01T14:00:00.000Z',
    questCount: 2,
    forcePick: true
  });
  assert.ok(hook && hook.id);
});

test('pickLifeEventHook with forcePick is deterministic', () => {
  const ctx = {
    year: 1998,
    hour: 14,
    location: 'Portland',
    gameTimeIso: '1998-06-01T14:00:00.000Z',
    questCount: 1,
    forcePick: true
  };
  const a = pickLifeEventHook(ctx);
  const b = pickLifeEventHook(ctx);
  assert.ok(a);
  assert.equal(a.id, b.id);
});

test('applyLifeEventHook applies bill_due consequence deterministically', () => {
  const hook = EVENT_POOL.find(e => e.id === 'bill_due');
  const iso = '2026-03-15T10:00:00.000Z';
  const fx = applyLifeEventHook(hook, { consequences: [] }, iso, new Date(iso).getTime());
  assert.equal(fx.consequences.length, 1);
  assert.equal(fx.consequences[0].type, 'money');
  const fx2 = applyLifeEventHook(hook, { consequences: [] }, iso, new Date(iso).getTime());
  assert.equal(fx2.consequences[0].id, fx.consequences[0].id);
});

test('windfall money uses seeded roll', () => {
  const hook = EVENT_POOL.find(e => e.id === 'windfall');
  const iso = '2026-07-01T18:30:00.000Z';
  const fx = applyStructuredEventEffects({ consequences: [] }, hook, {
    gameTimeIso: iso,
    nowMs: new Date(iso).getTime()
  });
  assert.ok(fx.prompts.length >= 2);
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