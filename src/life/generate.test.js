import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLife, MIN_ADULT_AGE } from './generate.js';
import { buildRandomLifeStart, personalizePhone } from './start.js';
import { routineAt } from './routine.js';
import { eraFor } from './eras.js';
import { anchorStartResponse, gmProfileContext, profileFor, syncProfile, profileForNpc } from './profile.js';

const now = new Date(2026, 11, 27, 12, 0);
const life = (seed, extra = {}) => generateLife({ seed, now, year: 2026, location: 'Denver, Colorado', ...extra });
const many = (n, extra) => Array.from({ length: n }, (_, i) => life(i + 1, extra));

test('generation is deterministic for a seed', () => {
  assert.deepEqual(life(42).profile, life(42).profile);
  assert.notDeepEqual(life(42).profile, life(43).profile);
});

test('profile covers every life area', () => {
  const { profile: p } = life(7);
  for (const key of ['likes', 'dislikes', 'skills', 'friends', 'family', 'goals', 'secrets', 'history']) {
    assert.ok(Array.isArray(p[key]) && p[key].length > 0, key);
  }
  for (const key of ['job', 'hustle', 'housing', 'addictions', 'finances', 'health', 'employment']) {
    assert.ok(key in p, key);
  }
  assert.equal(typeof p.finances.monthlyIncome, 'number');
});

test('every generated person is at least 21', () => {
  for (const year of [-5000, 800, 1850, 2026, 2999]) {
    for (const { profile, people } of many(60, { year })) {
      assert.ok(profile.identity.age >= MIN_ADULT_AGE);
      for (const person of people) assert.ok(person.age >= MIN_ADULT_AGE, person.name);
    }
  }
});

test('family and friends are real people in the world', () => {
  for (const { profile, people } of many(80)) {
    const names = people.map(p => p.name);
    assert.equal(new Set(names).size, names.length);
    const self = `${profile.identity.firstName} ${profile.identity.lastName}`;
    assert.ok(!names.includes(self));
    for (const rel of [...profile.family, ...profile.friends]) {
      const npc = people.find(p => p.name === rel.name);
      assert.ok(npc, rel.name);
      assert.equal(npc.relationTo[self], rel.relation);
      assert.ok(npc.current_location && npc.current_activity);
    }
    for (const n of [self, ...names]) assert.match(n, /^[A-Z][a-z]+ [A-Z][a-z]+$/);
  }
});

test('respects the chosen year and location', () => {
  for (const year of [-800, 50, 1300, 1955, 2026, 2999]) {
    const { profile, people, when } = life(3, { year, location: 'Lisbon, Portugal' });
    assert.equal(when.getFullYear(), year);
    assert.equal(profile.world.year, year);
    assert.equal(profile.world.era, eraFor(year).id);
    assert.ok(profile.moment.location.endsWith('Lisbon, Portugal'));
    for (const p of people) assert.ok(p.current_location.endsWith('Lisbon, Portugal'));
    if (profile.job) assert.ok(eraFor(year).jobs.some(j => j.title === profile.job.title));
  }
});

test('starts mid-activity at the scheduled place and time', () => {
  for (const { profile, when } of many(80)) {
    const slot = routineAt(profile.routine, when);
    assert.equal(profile.moment.location, slot.place);
    assert.equal(profile.moment.activity, slot.activity);
    assert.equal(profile.moment.time, when.toISOString());
    assert.notEqual(slot.kind, 'sleep');
  }
});

test('covers ordinary lives and hardship', () => {
  const all = many(300).map(l => l.profile);
  const kinds = new Set(all.map(p => p.situation));
  for (const k of ['ordinary', 'comfortable', 'struggling', 'hardship']) assert.ok(kinds.has(k), k);
  assert.ok(all.some(p => p.housing.status === 'homeless'));
  assert.ok(all.some(p => p.housing.status === 'owned'));
  assert.ok(all.some(p => p.addictions.length) && all.some(p => !p.addictions.length));
  assert.ok(all.some(p => p.hustle) && all.some(p => !p.job));
});

test('start payload matches the profile', () => {
  const start = buildRandomLifeStart({ seed: 11, now, year: 2026, location: 'Osaka, Japan', situation: 'hardship' });
  assert.equal(start.charData.location, start.profile.moment.location);
  assert.equal(start.stats.money, start.profile.finances.cashOnHand);
  assert.deepEqual(start.skills, start.profile.skills);
  assert.equal(start.healthData.addictions.length, start.profile.addictions.length);
  assert.equal(start.worldSettings.startingLocation, 'Osaka, Japan');
  const phone = personalizePhone({}, start.profile, () => '555');
  assert.deepEqual(phone.contacts, [...start.profile.family, ...start.profile.friends].map(r => r.name));
});

test('opening response stays anchored to the generated moment', () => {
  const start = buildRandomLifeStart({ seed: 5, now, year: 2026, location: 'Austin, Texas' });
  const friend = start.people[0].name;
  const out = anchorStartResponse(start.command, { narrative: 'x', location: 'Elsewhere', time_elapsed_minutes: 90, stats_update: { money: 0 }, npc_updates: [{ name: friend }] }, start.charData, start.people);
  assert.equal(out.location, start.profile.moment.location);
  assert.equal(out.time_elapsed_minutes, 1);
  assert.equal(out.stats_update, undefined);
  assert.equal(out.npc_updates.length, 0);
  const later = { narrative: 'y', location: 'Elsewhere' };
  assert.equal(anchorStartResponse('Walk away', later, start.charData, start.people), later);
});

test('profile feeds the game master and survives a save round trip', () => {
  const start = buildRandomLifeStart({ seed: 9, now, year: 2026, location: 'Toronto, Canada' });
  const saved = JSON.parse(JSON.stringify(start.charData));
  assert.deepEqual(saved.lifeProfile, JSON.parse(JSON.stringify(start.profile)));
  const ctx = gmProfileContext(saved);
  assert.ok(ctx.includes(start.profile.family[0].name));
  assert.ok(ctx.includes('Toronto, Canada'));
  const synced = syncProfile(saved, { stats: { money: 12 }, update: { goals: ['Rest more'], history_add: 'Took a day off.' }, year: 2026 });
  assert.equal(synced.lifeProfile.finances.cashOnHand, 12);
  assert.deepEqual(synced.lifeProfile.goals, ['Rest more']);
  assert.equal(synced.lifeProfile.history.at(-1).event, 'Took a day off.');
});

test('legacy characters get a read-only profile without invented people', () => {
  const legacy = { firstName: 'Sam', lastName: 'Lee', likes: ['coffee'] };
  const p = profileFor(legacy, { stats: { money: 5 } });
  assert.equal(p.legacy, true);
  assert.deepEqual(p.likes, ['coffee']);
  assert.equal(p.family.length, 0);
  assert.equal(gmProfileContext(legacy), '');
  assert.equal(syncProfile(legacy, { stats: { money: 1 } }), legacy);
});

test('switching into a relative builds an adult profile linked back', () => {
  const start = buildRandomLifeStart({ seed: 21, now, year: 2026, location: 'Berlin, Germany' });
  const self = `${start.charData.firstName} ${start.charData.lastName}`;
  const rel = start.people[0];
  const p = profileForNpc(rel, [{ name: self, age: start.charData.age }, ...start.people], start.profile.world);
  assert.ok(p.identity.age >= MIN_ADULT_AGE);
  assert.ok([...p.family, ...p.friends].some(r => r.name === self));
});
