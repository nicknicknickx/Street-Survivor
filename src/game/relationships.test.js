import test from 'node:test';
import assert from 'node:assert/strict';
import {
  recordRelationshipMemory,
  rapportBiasFromMemories,
  ingestNpcRapportMemories,
  detectFavorFromPlayerLine,
  withRelationshipMemoriesOnLive
} from './relationships.js';

test('relationship memory biases rapport', () => {
  let mem = [];
  mem = recordRelationshipMemory(mem, { npcName: 'Elias Thorn', kind: 'favor', note: 'Helped with wound' });
  mem = recordRelationshipMemory(mem, { npcName: 'Elias Thorn', kind: 'refusal', note: 'Hung up' });
  assert.ok(rapportBiasFromMemories(mem, 'Elias Thorn') < 2);
});

test('ingestNpcRapportMemories records large rapport swings', () => {
  const prev = [{ name: 'Mara', rapport: 10 }];
  const next = [{ name: 'Mara', rapport: 20, last_talk: 'Thanks for the ride.' }];
  const mem = ingestNpcRapportMemories([], prev, next, '2026-01-01T00:00:00.000Z');
  assert.equal(mem[0].kind, 'favor');
});

test('withRelationshipMemoriesOnLive writes onto live snapshot', () => {
  const live = { stats: { money: 12 }, quests: [] };
  const entry = { npcName: 'Mara', kind: 'favor', note: 'Gave a ride' };
  const next = withRelationshipMemoriesOnLive(live, [entry]);
  assert.equal(next.relationshipMemories.length, 1);
  assert.equal(next.stats.money, 12);
  const again = withRelationshipMemoriesOnLive(next, next.relationshipMemories);
  assert.equal(again.relationshipMemories[0].note, 'Gave a ride');
});

test('detectFavorFromPlayerLine', () => {
  assert.equal(detectFavorFromPlayerLine("I'll help you with that"), 'help');
  assert.equal(detectFavorFromPlayerLine('No way — not happening'), 'refusal');
});