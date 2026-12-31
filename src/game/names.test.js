import test from 'node:test';
import assert from 'node:assert/strict';
import { createNamer } from '../life/names.js';
import { createRng } from '../life/rng.js';
import {
  isRealPersonName,
  isFakePersonName,
  isNonPersonLabel,
  extractNamesFromText,
  filterPersonNpcs,
  sanitizePhonePeople,
  sanitizeEntitiesMap
} from './names.js';

const LOOT_NAMES = [
  'Bent Cigarette',
  'Crumpled Five',
  'Rusty Screwdriver',
  'Energy Drink',
  'Bent Nail',
  'Copper Coin',
  'Bus Token',
  'Crust of Bread',
  'Payphone Quarter',
  'Transit Card (Low)',
  'Painkillers (2)',
  'Burner SIM',
  'House Key (Unknown)'
];

test('loot and object names are not people', () => {
  assert.equal(isRealPersonName('Bent Cigarette'), false);
  for (const name of LOOT_NAMES) {
    assert.equal(isRealPersonName(name), false, name);
  }
  assert.equal(isRealPersonName('Neon Spoon'), false);
  assert.equal(isRealPersonName('Warehouse District'), false);
  assert.equal(isRealPersonName('Dried Meat'), false);
  assert.equal(isRealPersonName('Wallet'), false);
});

test('real person names stay people', () => {
  assert.equal(isRealPersonName('Cassian Park'), true);
  const namer = createNamer(createRng(11), 'Denver, Colorado', 2026);
  const generated = namer.person('woman');
  assert.equal(isRealPersonName(generated.name), true, generated.name);
  assert.equal(isRealPersonName('Maya Bennett'), true);
});

test('narrative mention of Bent Cigarette does not yield a person', () => {
  const names = extractNamesFromText(
    'A Bent Cigarette sits on the curb beside Cassian Park, who nods at you.'
  );
  assert.equal(names.includes('Bent Cigarette'), false);
  assert.equal(names.includes('Cassian Park'), true);
});

test('cleanup keeps real people with punctuation and drops only fake people', () => {
  assert.equal(isFakePersonName('Bent Cigarette'), true);
  assert.equal(isFakePersonName("Ana-Maria Cole"), false);
  assert.equal(isFakePersonName("Sean O'Neil"), false);
  assert.equal(isRealPersonName('Future Vegas'), false);
  assert.equal(isRealPersonName('Dead Zones'), false);
  assert.equal(isRealPersonName('Cassian Park'), true);
  assert.equal(isNonPersonLabel("West O'Neil"), false);
  assert.equal(isNonPersonLabel('Park Lee'), false);
  assert.equal(isNonPersonLabel('John Handler'), false);
  const kept = filterPersonNpcs([
    { name: "Sean O'Neil", network: ['Bent Cigarette', "Ana-Maria Cole", 'Future Vegas'] },
    { name: 'Bent Cigarette' },
    { name: 'Future Vegas' }
  ]);
  assert.deepEqual(kept.map(n => n.name), ["Sean O'Neil"]);
  assert.deepEqual(kept[0].network, ["Ana-Maria Cole"]);
  assert.equal(kept.some(n => n.name === 'Future Vegas'), false);
  const phone = sanitizePhonePeople({
    contacts: ["Sean O'Neil", 'Bent Cigarette'],
    messages: { "Sean O'Neil": [{ text: 'hey' }], 'Bent Cigarette': [{ text: 'no' }] }
  });
  assert.deepEqual(phone.contacts, ["Sean O'Neil"]);
  assert.deepEqual(Object.keys(phone.messages), ["Sean O'Neil"]);
});

test('save cleanup drops fake people and keeps real ones', () => {
  const npcs = filterPersonNpcs([
    { name: 'Bent Cigarette', role: 'Courier', network: ['Cassian Park', 'Energy Drink'] },
    { name: 'Cassian Park', role: 'Nurse', network: ['Bent Cigarette', 'Maya Bennett'] }
  ]);
  assert.deepEqual(npcs.map(n => n.name), ['Cassian Park']);
  assert.deepEqual(npcs[0].network, ['Maya Bennett']);

  const phone = sanitizePhonePeople({
    contacts: ['Bent Cigarette', 'Cassian Park', '911', 'Mom'],
    contactBook: [{ name: 'Energy Drink', number: '555' }, { name: 'Cassian Park', number: '555-0100' }],
    messages: { 'Bent Cigarette': [{ text: 'hi' }], 'Cassian Park': [{ text: 'hey' }] },
    callLogs: [{ caller: 'Bent Cigarette' }, { caller: 'Cassian Park' }]
  });
  assert.deepEqual(phone.contacts, ['Cassian Park', '911', 'Mom']);
  assert.deepEqual(phone.contactBook.map(c => c.name), ['Cassian Park']);
  assert.deepEqual(Object.keys(phone.messages), ['Cassian Park']);
  assert.deepEqual(phone.callLogs.map(c => c.caller), ['Cassian Park']);

  const cleaned = sanitizeEntitiesMap({
    ent_player: {
      charData: { firstName: 'Ada', lastName: 'Cole' },
      npcs: [{ name: 'Bent Cigarette' }, { name: 'Cassian Park' }],
      phoneData: { contacts: ['Bent Cigarette', 'Cassian Park'] }
    },
    npc_bent_cigarette: {
      charData: { firstName: 'Bent', lastName: 'Cigarette', isNpc: true, sourceNpc: 'Bent Cigarette' },
      npcs: []
    }
  }, 'npc_bent_cigarette');
  assert.equal(cleaned.entities.npc_bent_cigarette, undefined);
  assert.equal(cleaned.activeEntityId, 'ent_player');
  assert.deepEqual(cleaned.entities.ent_player.npcs.map(n => n.name), ['Cassian Park']);
  assert.deepEqual(cleaned.entities.ent_player.phoneData.contacts, ['Cassian Park']);
});
