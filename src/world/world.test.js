import test from 'node:test';
import assert from 'node:assert/strict';
import { idScheme, personRecord, withPersonRecord } from './person.js';
import { institutionsFor, gmInstitutionsContext } from './institutions.js';
import { enrichChar, enrichCast, gmPersonContext, gmCivicContext, rememberWorld } from './attach.js';
import { buildRandomLifeStart } from '../life/start.js';
import { randomDraft, buildAuthoredLife } from '../life/draft.js';
import { startFromAuthored } from '../life/authored.js';
import { countryOf, usPresident } from './countries.js';

const now = new Date(2026, 11, 27, 12, 0);

test('identity numbers follow year and place', () => {
  assert.equal(idScheme(2026, 'Denver, Colorado').label, 'Social Security number');
  assert.match(personRecord({ name: 'Ada Cole', age: 34 }, { year: 2026, location: 'Denver, Colorado' }).idNumber, /^\d{3}-\d{2}-\d{4}$/);
  assert.equal(idScheme(1340, 'York, England').label, 'No official ID');
  assert.equal(personRecord({ name: 'Ada Cole', age: 34 }, { year: 1340, location: 'York, England' }).idNumber, null);
  assert.equal(idScheme(2026, 'Toronto, Canada').label, 'Social Insurance Number');
  assert.equal(idScheme(2026, 'London, England').label, 'National Insurance number');
  assert.equal(idScheme(1920, 'Denver, Colorado').label, 'National ID number');
  assert.equal(idScheme(1940, 'Denver, Colorado').label, 'Social Security number');
});

test('a personal record is stable and adult-only for sexuality and criminal history', () => {
  const a = personRecord({ name: 'Mara Quinn', age: 41, likes: ['tea'], role: 'nurse' }, { year: 2026, location: 'Denver, Colorado' });
  const b = personRecord({ name: 'Mara Quinn', age: 41, likes: ['tea'], role: 'nurse' }, { year: 2026, location: 'Denver, Colorado' });
  assert.deepEqual(a, b);
  assert.ok(a.attitude && a.demeanor && a.sexuality && a.favorites.food && a.values.length);
  assert.deepEqual(a.likes, ['tea']);
  const minor = personRecord({ name: 'Kid Example', age: 16 }, { year: 2026, location: 'Denver, Colorado' });
  assert.equal(minor.sexuality, null);
  assert.equal(minor.criminalRecord.status, 'none');
  assert.equal(minor.criminalRecord.entries.length, 0);
});

test('older people without a record get one without losing likes', () => {
  const filled = withPersonRecord({ name: 'Jon Hale', age: 50, likes: ['chess'], dislikes: ['noise'] }, { year: 1998, location: 'Chicago, Illinois' });
  assert.equal(filled.personRecord.idLabel, 'Social Security number');
  assert.deepEqual(filled.personRecord.likes, ['chess']);
  const again = withPersonRecord(filled, { year: 1998, location: 'Chicago, Illinois' });
  assert.equal(again.personRecord.idNumber, filled.personRecord.idNumber);
});

test('institutions match the year and stay predictive after 2026', () => {
  const nowUs = institutionsFor({ year: 2026, location: 'Denver, Colorado' });
  assert.equal(nowUs.country, 'United States');
  assert.equal(nowUs.government.leader.name, 'Donald Trump');
  assert.equal(nowUs.predicted, false);
  assert.ok(nowUs.laws.some(l => /21/.test(l.rule)));
  assert.equal(usPresident(1863), 'Abraham Lincoln');
  assert.equal(countryOf('Berlin, Germany'), 'Germany');
  assert.equal(countryOf('Sydney, New South Wales, Australia'), 'Australia');
  assert.equal(countryOf('Indianapolis, Indiana'), 'United States');
  assert.equal(countryOf('Tbilisi, Georgia'), 'Georgia');
  assert.equal(countryOf('Atlanta, Georgia'), 'United States');
  assert.equal(countryOf('Melbourne, Florida'), 'United States');
  assert.equal(countryOf('Perth, Scotland'), 'United Kingdom');
  assert.equal(countryOf('Melbourne, Australia'), 'Australia');
  assert.equal(institutionsFor({ year: 2018, location: 'London, England' }).government.leader.name, 'the officeholder of that year');
  assert.equal(institutionsFor({ year: 0, location: 'Rome' }).year, 0);
  assert.equal(personRecord({ name: 'Ada Cole', age: 40 }, { year: 0, location: 'Rome' }).idLabel, 'No official ID');
  const dry = institutionsFor({ year: 1925, location: 'Chicago, Illinois' });
  assert.equal(dry.laws.filter(l => l.topic === 'alcohol').length, 1);
  assert.match(dry.laws.find(l => l.topic === 'alcohol').rule, /Prohibition/);

  const future = institutionsFor({ year: 2999, location: 'Denver, Colorado' });
  assert.equal(future.predicted, true);
  assert.match(future.government.leader.name, /successor/);
  assert.ok(future.laws.some(l => l.topic === 'future'));

  const medieval = institutionsFor({ year: 1340, location: 'York, England' });
  assert.match(medieval.police.name, /watch|constable|sheriff/i);
  assert.equal(medieval.government.leader.factual, false);

  const dutch = institutionsFor({ year: 2026, location: 'Amsterdam, Netherlands' });
  assert.equal(dutch.government.leader.name, 'Rob Jetten');
  assert.match(gmInstitutionsContext(nowUs), /Police/);
});

test('random and authored lives carry records for the player and nearby people', () => {
  const random = buildRandomLifeStart({ seed: 11, now, year: 2026, location: 'Denver, Colorado' });
  assert.equal(random.charData.personRecord.idLabel, 'Social Security number');
  assert.ok(random.charData.personRecord.sexuality);
  assert.ok(random.people.every(p => p.personRecord?.attitude && p.age >= 21));
  assert.equal(random.worldSettings.institutions.government.leader.name, 'Donald Trump');

  const draft = randomDraft({ seed: 4, now, year: 2026, location: 'Toronto, Canada' });
  const built = buildAuthoredLife(draft, { now });
  assert.equal(built.ok, true, built.errors?.join('; '));
  const authored = startFromAuthored(built, { seed: 4 });
  assert.equal(authored.charData.personRecord.idLabel, 'Social Insurance Number');
  assert.ok(authored.people.every(p => p.personRecord?.favorites?.music));
  assert.equal(authored.worldSettings.institutions.country, 'Canada');
});

test('loading an older character fills a record and the game master sees the civic world', () => {
  rememberWorld({ year: 2026, location: 'Denver, Colorado' });
  const legacy = enrichChar({ firstName: 'Sam', lastName: 'Lee', age: 40, likes: ['coffee'] }, { year: 2026, location: 'Denver, Colorado' });
  assert.ok(legacy.personRecord.idNumber);
  const cast = enrichCast([{ name: 'Pat Moss', age: 33 }], { year: 2026, location: 'Denver, Colorado' });
  assert.ok(cast[0].personRecord.attitude);
  const people = gmPersonContext(legacy, cast);
  assert.match(people, /Sam|attitude/);
  assert.match(gmCivicContext({ year: 2026, location: 'Denver, Colorado' }), /Donald Trump/);
});
