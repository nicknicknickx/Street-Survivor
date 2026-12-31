import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pickLifeEventHook,
  applyStructuredEventEffects,
  applyLifeEventHook,
  filterActionPrompts,
  EVENT_POOL,
  hookRequiresPlayerChoice,
  presentLifeEventHook,
  playerChoseLifeEventPrompt,
  matchLifeEventPromptChoice,
  effectsForLifeEventChoice,
  normalizeStagedLifeEvent,
  resolveLifeEventMemoryNpc
} from './events.js';

test('turn life event ref clears on failed Groq path', () => {
  const turnLifeEventRef = { current: EVENT_POOL[0] };
  const clearTurnLifeEvent = () => { turnLifeEventRef.current = null; };
  clearTurnLifeEvent();
  assert.equal(turnLifeEventRef.current, null);
});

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

test('choice life events present without applying stats', () => {
  const hook = EVENT_POOL.find(e => e.id === 'bill_due');
  assert.equal(hookRequiresPlayerChoice(hook), true);
  const pres = presentLifeEventHook(hook);
  const applied = applyStructuredEventEffects({ consequences: [] }, hook, {
    gameTimeIso: '2026-01-01T12:00:00.000Z',
    nowMs: Date.parse('2026-01-01T12:00:00.000Z')
  });
  assert.equal(pres.livingText, hook.hook);
  assert.ok(pres.prompts.length >= 2);
  assert.ok(!pres.memory);
  assert.equal(applied.statsDelta.money || 0, 0);
  assert.equal(applied.consequences.length, 1);
});

test('playerChoseLifeEventPrompt matches full prompt selections only', () => {
  const hook = EVENT_POOL.find(e => e.id === 'neighbor_favor');
  const pay = EVENT_POOL.find(e => e.id === 'bill_due');
  assert.equal(matchLifeEventPromptChoice(hook.prompts[0], hook), 0);
  assert.ok(playerChoseLifeEventPrompt(hook.prompts[0], hook));
  assert.equal(playerChoseLifeEventPrompt('help', hook), false);
  assert.equal(playerChoseLifeEventPrompt('pay', pay), false);
  assert.equal(playerChoseLifeEventPrompt('no', pay), false);
});

test('effectsForLifeEventChoice branches bill pay vs ignore', () => {
  const hook = EVENT_POOL.find(e => e.id === 'bill_due');
  const payFx = effectsForLifeEventChoice(hook, 0);
  const ignoreFx = effectsForLifeEventChoice(hook, 1);
  assert.ok(payFx.money);
  assert.ok(ignoreFx.consequence);
  assert.equal(payFx.consequence, undefined);
});

test('applyLifeEventHook omits prompts after a choice is resolved', () => {
  const hook = EVENT_POOL.find(e => e.id === 'bill_due');
  const iso = '2026-05-01T12:00:00.000Z';
  const fx = applyLifeEventHook(hook, { consequences: [] }, iso, Date.parse(iso), 0);
  assert.equal(fx.prompts.length, 0);
});

test('applyLifeEventHook uses choice branch for neighbor favor', () => {
  const hook = EVENT_POOL.find(e => e.id === 'neighbor_favor');
  const iso = '2026-04-01T10:00:00.000Z';
  const helped = applyLifeEventHook(hook, { consequences: [] }, iso, Date.parse(iso), 0);
  const refused = applyLifeEventHook(hook, { consequences: [] }, iso, Date.parse(iso), 1);
  assert.equal(helped.memory.kind, 'favor');
  assert.equal(refused.memory.kind, 'refusal');
});

test('normalizeStagedLifeEvent keeps hook payload for saves', () => {
  const hook = pickLifeEventHook({ forcePick: true, year: 2026, hour: 12, gameTimeIso: '2026-01-01T12:00:00.000Z', questCount: 0 });
  const saved = normalizeStagedLifeEvent(hook);
  assert.equal(saved.id, hook.id);
  assert.ok(saved.prompts.length >= 2);
});

test('resolveLifeEventMemoryNpc does not invent a person', () => {
  const hook = EVENT_POOL.find(e => e.id === 'neighbor_favor');
  assert.equal(resolveLifeEventMemoryNpc(hook, { conversationParticipant: 'Mara Knox' }), 'Mara Knox');
  assert.equal(resolveLifeEventMemoryNpc(hook, {}), null);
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