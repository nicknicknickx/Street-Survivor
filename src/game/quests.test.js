import test from 'node:test';
import assert from 'node:assert/strict';
import {
  migrateQuestsFromSave,
  mergeQuestUpdates,
  applyQuestDeadlines,
  normalizeQuest
} from './quests.js';

test('migrateQuestsFromSave upgrades thin quest shape', () => {
  const legacy = [{
    id: 'q_old',
    title: 'Pay rent',
    category: 'personal',
    status: 'active',
    giver: 'Landlord',
    objectives: ['Earn $500', { text: 'Talk to landlord', done: true }],
    rewards: '$50 slack'
  }];
  const out = migrateQuestsFromSave(legacy);
  assert.equal(out.length, 1);
  assert.equal(out[0].stakes !== undefined, true);
  assert.equal(out[0].objectives.length, 2);
  assert.equal(typeof out[0].objectives[0], 'object');
});

test('mergeQuestUpdates preserves completed objectives', () => {
  const existing = [normalizeQuest({
    id: 'q1',
    title: 'Fix the car',
    objectives: [{ text: 'Find parts', done: true }, { text: 'Install', done: false }]
  })];
  const merged = mergeQuestUpdates(existing, [{
    id: 'q1',
    objectives: [{ text: 'Install', done: true }],
    status: 'completed',
    progressNote: 'Runs again'
  }], '2026-01-01T00:00:00.000Z');
  assert.equal(merged[0].status, 'completed');
  assert.equal(merged[0].objectives.find(o => o.text === 'Find parts').done, true);
  assert.equal(merged[0].objectives.find(o => o.text === 'Install').done, true);
});

test('applyQuestDeadlines fails overdue quests', () => {
  const quests = [normalizeQuest({
    id: 'q_late',
    title: 'Court date',
    deadlineAt: '2020-01-01T00:00:00.000Z',
    status: 'active'
  })];
  const out = applyQuestDeadlines(quests, '2026-06-01T12:00:00.000Z');
  assert.equal(out[0].status, 'failed');
  assert.ok(out[0].failedReason);
});