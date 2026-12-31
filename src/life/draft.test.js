import test from 'node:test';
import assert from 'node:assert/strict';
import { randomDraft, draftFromProfile, buildAuthoredLife, parseDob, ageOn } from './draft.js';
import { MIN_ADULT_AGE, generateLife } from './generate.js';
import { startFromAuthored } from './authored.js';
import { routineAt } from './routine.js';

const now = new Date(2026, 11, 27, 12, 0);

function draft(extra = {}) {
  return { ...randomDraft({ seed: 4, now, year: 2026, location: 'Denver, Colorado' }), ...extra };
}

test('an unchanged draft rebuilds the same life details', () => {
  const d = draft();
  const built = buildAuthoredLife(d, { now });
  assert.equal(built.ok, true, built.errors?.join('; '));
  const p = built.profile;
  assert.equal(p.identity.firstName, d.identity.firstName);
  assert.deepEqual(p.family.map(f => f.name), d.family.map(f => f.name));
  assert.equal(p.housing.status, d.housing.status);
  assert.equal(p.finances.cashOnHand, Number(d.finances.cashOnHand));
});

test('every authored field lands in the profile and the start', () => {
  const d = draft();
  d.world = { year: '2999', location: 'Osaka, Japan' };
  d.identity = { ...d.identity, firstName: 'Mika', lastName: 'Sato', age: 34, dob: '', gender: 'woman', pronouns: 'she/her', birthplace: 'Kyoto', education: 'academy training' };
  d.appearance = { build: 'athletic', hair: 'short black hair', features: 'a scar on the cheek' };
  d.clothing = 'a fitted work suit';
  d.personality = 'calm under pressure';
  d.likes = 'tea, puzzles';
  d.dislikes = 'noise';
  d.skills = [{ name: 'Piloting', level: 'Expert' }];
  d.employment = 'employed';
  d.job = { title: 'Shuttle Pilot', workplace: 'the landing ring', shift: 'night', years: 6, monthlyIncome: 9000, satisfaction: 'enjoys it', daysOff: [2] };
  d.hustle = { activity: 'trading rare seeds', hoursPerWeek: 5, monthlyIncome: 400 };
  d.housing = { status: 'owned', description: 'a terrace dwelling', place: '', livesWith: 'Ken Sato', monthlyCost: 1200 };
  d.finances = { cashOnHand: 777, savings: 20000, debt: 500, monthlyExpenses: 3000 };
  d.health = { conditions: 'asthma', fitness: 'active', mental: 90, hp: 95 };
  d.addictions = [{ substance: 'sim immersion', status: 'recovering', years: 3, severity: 'mild' }];
  d.family = [{ name: 'Ken Sato', relation: 'brother', age: 31, gender: 'man', occupation: 'Cook', closeness: 80 }];
  d.friends = [{ name: 'Aiko Mori', relation: 'close friend', age: 33, gender: 'woman', occupation: 'Mentor', closeness: 90, howMet: 'childhood friend' }];
  d.goals = 'Fly the long route';
  d.secrets = 'keeps an old relic';
  d.history = [{ year: 2965, event: 'Born in Kyoto.' }, { year: 2993, event: 'Earned a pilot license.' }];
  d.start = { weekday: 3, hour: 23, minute: 10 };
  const built = buildAuthoredLife(d, { now });
  assert.equal(built.ok, true, built.errors?.join('; '));
  const start = startFromAuthored(built, { seed: 1 });
  const p = start.profile;
  assert.equal(p.world.year, 2999);
  assert.equal(start.when.getFullYear(), 2999);
  assert.equal(start.when.getDay(), 3);
  assert.equal(p.identity.age, 34);
  assert.match(p.appearance, /athletic, short black hair, a scar on the cheek/);
  assert.equal(p.clothing, 'a fitted work suit');
  assert.deepEqual(p.likes, ['tea', 'puzzles']);
  assert.equal(p.skills[0].level, 'Expert');
  assert.equal(p.job.title, 'Shuttle Pilot');
  assert.equal(p.job.shift, 'night');
  assert.deepEqual(p.routine.daysOff, [2]);
  assert.equal(p.hustle.activity, 'trading rare seeds');
  assert.equal(p.housing.status, 'owned');
  assert.deepEqual(p.housing.livesWith, ['Ken Sato']);
  assert.equal(start.stats.money, 777);
  assert.equal(p.finances.debt, 500);
  assert.deepEqual(start.healthData.conditions, ['asthma']);
  assert.equal(start.stats.hp, 95);
  assert.deepEqual(start.healthData.addictions, ['sim immersion (recovering)']);
  assert.equal(p.goals[0], 'Fly the long route');
  assert.equal(p.secrets[0], 'keeps an old relic');
  assert.equal(p.history.at(-1).event, 'Earned a pilot license.');
  const ken = start.people.find(n => n.name === 'Ken Sato');
  assert.ok(ken && ken.relationTo['Mika Sato'] === 'brother' && ken.age === 31 && ken.role === 'Cook');
  assert.equal(ken.home, p.housing.place);
  assert.ok(start.people.some(n => n.name === 'Aiko Mori'));
  const slot = routineAt(p.routine, start.when);
  assert.equal(p.moment.location, slot.place);
  assert.equal(start.charData.current_activity, slot.activity);
  assert.equal(start.charData.lifeProfile, p);
});

test('rejects underage characters and people', () => {
  const young = draft();
  young.identity = { ...young.identity, age: 19, dob: '' };
  assert.equal(buildAuthoredLife(young, { now }).ok, false);
  const kid = draft();
  kid.family = [{ name: 'Tiny Person', relation: 'daughter', age: 12, gender: 'woman' }];
  const r = buildAuthoredLife(kid, { now });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some(e => e.includes(`${MIN_ADULT_AGE}`)));
});

test('date of birth sets the age and must make them an adult', () => {
  assert.deepEqual(parseDob('03/14/500 BCE'), { year: -500, month: 2, day: 14 });
  const when = new Date(2026, 11, 28);
  assert.equal(ageOn('01/01/2000', when), 26);
  const d = draft();
  d.identity = { ...d.identity, dob: '01/01/2010' };
  assert.equal(buildAuthoredLife(d, { now }).ok, false);
  d.identity = { ...d.identity, dob: '01/01/1990' };
  const ok = buildAuthoredLife(d, { now });
  assert.equal(ok.ok, true, ok.errors?.join('; '));
  assert.equal(ok.profile.identity.age, 36);
});

test('far past years and reserved names are handled', () => {
  const d = draft();
  d.world = { year: '-3001', location: 'Nile valley' };
  d.identity = { ...d.identity, dob: '' };
  const built = buildAuthoredLife(d, { now });
  assert.equal(built.ok, true, built.errors?.join('; '));
  assert.equal(built.profile.world.era, 'prehistoric');
  assert.equal(built.profile.world.year, -3001);
  const taken = built.profile.family[0]?.name || 'Someone Else';
  const clash = buildAuthoredLife(d, { now, reservedNames: [taken] });
  if (built.profile.family.length) assert.equal(clash.ok, false);
});

test('draft round trip keeps random profile people', () => {
  const { profile } = generateLife({ seed: 12, now, year: 1850, location: 'London' });
  const again = draftFromProfile(profile);
  assert.equal(again.family.length, profile.family.length);
  assert.ok(again.family.every(f => f.gender === 'woman' || f.gender === 'man'));
  assert.ok(MIN_ADULT_AGE === 21);
});
