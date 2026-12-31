import test from 'node:test';
import assert from 'node:assert/strict';
import {
  migrateQuestsFromSave,
  mergeQuestUpdates,
  applyQuestDeadlines,
  applyQuestSettlements,
  normalizeQuest,
  findQuestIndex,
  effectiveRewardsStructured,
  parseExplicitDollarAmount,
  failureCostsMentionReputation,
  questRewardMoney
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
  assert.equal(out[0].title, 'Pay rent');
  assert.equal(typeof out[0].objectives[0], 'object');
});

test('resent objective strings keep done state', () => {
  const existing = [{
    id: 'q1',
    title: 'Job',
    objectives: [{ text: 'Show up', done: true }, { text: 'Finish', done: false }]
  }];
  const merged = mergeQuestUpdates(existing, [{
    id: 'q1',
    objectives: ['Show up', 'Finish']
  }], '2026-01-01T00:00:00.000Z');
  assert.equal(merged[0].objectives.find(o => o.text === 'Show up').done, true);
});

test('partial quest update does not rename to Untitled', () => {
  const existing = [{
    id: 'q1',
    title: 'Cover the shift',
    status: 'active',
    giver: 'Manager',
    stakes: 'Miss it and you are fired',
    deadlineAt: '2026-12-01T00:00:00.000Z',
    costs: '$50'
  }];
  const merged = mergeQuestUpdates(existing, [{ id: 'q1', status: 'completed' }], '2026-01-02T00:00:00.000Z');
  assert.equal(merged[0].title, 'Cover the shift');
  assert.equal(merged[0].giver, 'Manager');
  assert.equal(merged[0].stakes, 'Miss it and you are fired');
  assert.equal(merged[0].deadlineAt, '2026-12-01T00:00:00.000Z');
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

test('applyQuestSettlements pays rewards once', () => {
  const prev = [normalizeQuest({
    id: 'q_pay',
    title: 'Delivery',
    status: 'active',
    rewards: '$40',
    rewardsStructured: { money: '$40' },
    relatedNpc: 'Mara'
  })];
  const next = [{ ...prev[0], status: 'completed' }];
  const first = applyQuestSettlements(prev, next, {
    stats: { money: 100, rep: 10 },
    inventory: [],
    npcs: [{ name: 'Mara', rapport: 20 }]
  });
  assert.equal(first.stats.money, 140);
  assert.equal(first.quests[0].rewardsApplied, true);

  const second = applyQuestSettlements(first.quests, first.quests, {
    stats: first.stats,
    inventory: first.inventory,
    npcs: first.npcs
  });
  assert.equal(second.stats.money, 140);
});

test('applyQuestSettlements applies failure costs once', () => {
  const prev = [normalizeQuest({
    id: 'q_fail',
    title: 'Court date',
    status: 'active',
    costs: 'lose $30 and reputation',
    relatedNpc: 'Judge Hale'
  })];
  const next = [{ ...prev[0], status: 'failed' }];
  const out = applyQuestSettlements(prev, next, {
    stats: { money: 80, rep: 20 },
    inventory: [],
    npcs: []
  });
  assert.ok(out.stats.money < 80);
  assert.equal(out.quests[0].costsApplied, true);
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

test('findQuestIndex falls back to title when id mismatches', () => {
  const list = [{ id: 'q_real', title: 'Cover the shift', status: 'active' }];
  assert.equal(findQuestIndex(list, { id: 'wrong_id', title: 'Cover the shift' }), 0);
});

test('titled quest update keeps tracked when patch omits tracked', () => {
  const existing = [{
    id: 'q1',
    title: 'Find the crate',
    status: 'active',
    giver: 'Dex',
    tracked: true
  }];
  const merged = mergeQuestUpdates(existing, [{
    id: 'q1',
    title: 'Find the crate',
    status: 'active',
    progressNote: 'Warehouse checked'
  }], '2026-01-03T00:00:00.000Z');
  assert.equal(merged[0].tracked, true);
});

test('effectiveRewardsStructured pays from rewards text when structured empty', () => {
  const q = {
    rewards: '$75 bonus',
    rewardsStructured: {}
  };
  const rs = effectiveRewardsStructured(q);
  assert.equal(parseExplicitDollarAmount(rs.money ?? q.rewards), 75);
  const prev = [{ id: 'q', title: 'Bonus', status: 'active', rewards: '$75 bonus', rewardsStructured: {} }];
  const next = [{ ...prev[0], status: 'completed' }];
  const paid = applyQuestSettlements(prev, next, { stats: { money: 10 }, inventory: [], npcs: [] });
  assert.equal(paid.stats.money, 85);
});

test('failure costs use explicit dollars only and word-boundary reputation', () => {
  assert.equal(parseExplicitDollarAmount('file a police report'), 0);
  assert.equal(failureCostsMentionReputation('visit the repair shop'), false);
  assert.equal(failureCostsMentionReputation('lose reputation'), true);
  const prev = [normalizeQuest({
    id: 'q_rep',
    title: 'Paperwork',
    status: 'active',
    costs: 'five report pages due'
  })];
  const next = [{ ...prev[0], status: 'failed' }];
  const out = applyQuestSettlements(prev, next, { stats: { money: 50, rep: 40 }, inventory: [], npcs: [] });
  assert.equal(out.stats.money, 50);
  assert.equal(out.stats.rep, 40);
});

test('questRewardMoney pays numeric structured money without dollar text', () => {
  assert.equal(questRewardMoney({ money: 40 }, 'completion bonus'), 40);
  const prev = [normalizeQuest({
    id: 'q_num',
    title: 'Side gig',
    status: 'active',
    rewards: 'completion bonus',
    rewardsStructured: { money: 40 }
  })];
  const next = [{ ...prev[0], status: 'completed' }];
  const paid = applyQuestSettlements(prev, next, { stats: { money: 10 }, inventory: [], npcs: [] });
  assert.equal(paid.stats.money, 50);
});