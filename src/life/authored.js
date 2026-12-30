import { createRng } from './rng.js';
import { createNamer } from './names.js';
import { eraFor } from './eras.js';
import { routineAt, placeIn } from './routine.js';
import { relationPerson, toNpc, startingItems } from './generate.js';
import { addictionLabels, lifeSuggestions, startCommand } from './profile.js';
import { withPersonRecord, personRecord } from '../world/person.js';
import { institutionsFor } from '../world/institutions.js';

// Turn an authored profile into the same start payload a random life produces.
export function startFromAuthored(built, { seed } = {}) {
  const { profile, when } = built;
  const year = profile.world.year;
  const location = profile.world.location;
  const era = eraFor(year);
  const selfName = `${profile.identity.firstName} ${profile.identity.lastName}`;

  const people = built.people.map(p => {
    const npc = toNpc(p, when, selfName);
    if (!p.occupation) {
      const retired = p.age >= 68;
      npc.role = retired ? 'Retired' : 'Unemployed';
      npc.trade = npc.role.toLowerCase();
      npc.drive = retired ? 'enjoy retirement' : 'find their footing';
      npc.backstory = `${p.name} is ${p.age} and ${retired ? 'retired' : 'looking for work'}.`;
    }
    if (p.howMet) npc.notes = `${p.name} is ${selfName}'s ${p.relation}, ${p.howMet}.`;
    return withPersonRecord(npc, { year, location });
  });
  const familyNames = profile.family.map(f => f.name);
  people.forEach(p => {
    if (familyNames.includes(p.name)) p.network = [selfName, ...familyNames.filter(n => n !== p.name)].slice(0, 4);
  });

  // Neighbors fill out the world around the authored people.
  const rng = createRng(seed);
  const namer = createNamer(rng, location, year);
  [selfName, ...people.map(p => p.name)].forEach(n => namer.person(rng.pick(['woman', 'man']), n.split(' ').slice(1).join(' ')));
  const ctx = { era, region: location, year, namer };
  for (let i = 0; i < 3; i++) {
    const n = relationPerson(rng, ctx, { relation: 'acquaintance', age: rng.int(22, 65), closeness: rng.int(5, 25) });
    people.push(withPersonRecord(toNpc(n, when, selfName), { year, location }));
  }

  // Where the character already is at the chosen start time.
  const slot = routineAt(profile.routine, when);
  let companion = null;
  if (slot.kind === 'home' && profile.housing.livesWith.length) companion = profile.housing.livesWith[0];
  if (companion) {
    const c = people.find(p => p.name === companion);
    if (c) {
      c.routine = { ...c.routine, companionUntil: when.getTime() + 60 * 60000, companionPlace: slot.place, companionActivity: `Spending time with ${profile.identity.firstName}` };
      c.current_location = slot.place;
      c.current_activity = c.routine.companionActivity;
      c.mood = 'Engaged';
    }
  }
  profile.moment = { location: placeIn(slot.place, location) === slot.place ? slot.place : slot.place, activity: slot.activity, mood: slot.mood, time: when.toISOString(), with: companion };

  profile.personRecord = profile.personRecord || personRecord({
    name: selfName,
    age: profile.identity.age,
    likes: profile.likes,
    dislikes: profile.dislikes,
    origin: profile.identity.birthplace,
    role: profile.job?.title,
    hustle: profile.hustle?.activity
  }, { year, location });

  const id = profile.identity;
  const occupation = profile.job?.title || (profile.employment === 'retired' ? 'Retired' : 'Unemployed');
  const active = profile.addictions.find(a => a.status !== 'recovering');
  const hardship = profile.housing.status === 'homeless';
  const charData = {
    firstName: id.firstName,
    lastName: id.lastName,
    age: id.age,
    gender: id.gender,
    pronouns: id.pronouns,
    dob: id.dob,
    education: id.education,
    occupation,
    backgroundId: occupation,
    backgroundDetails: profile.summary,
    backstory: profile.summary,
    appearance: profile.appearance,
    clothing: profile.clothing,
    personality: profile.personality,
    likes: profile.likes,
    dislikes: profile.dislikes,
    home: profile.housing.place,
    mood: profile.moment.mood,
    current_activity: profile.moment.activity,
    liveBio: `${id.firstName} is at ${profile.moment.location}: ${profile.moment.activity}.`,
    year,
    location: profile.moment.location,
    money: profile.finances.cashOnHand,
    lifeProfile: profile,
    personRecord: profile.personRecord,
    idLabel: profile.personRecord?.idLabel,
    ssn: profile.personRecord?.idNumber || '',
    demeanor: profile.personRecord?.demeanor
  };
  return {
    profile,
    charData,
    people,
    when,
    items: startingItems(era, profile),
    stats: {
      hp: profile.health.hp,
      maxHp: 100,
      hunger: hardship ? 55 : 25,
      thirst: hardship ? 45 : 20,
      high: active && active.severity === 'severe' ? 20 : 0,
      heat: 0,
      money: profile.finances.cashOnHand,
      rep: 0
    },
    healthData: {
      physical: [],
      mental: profile.health.mental,
      mental_status: profile.health.mentalStatus,
      addictions: addictionLabels(profile),
      conditions: profile.health.conditions
    },
    skills: profile.skills,
    diary: profile.history.slice(-5).reverse().map(h => ({ time: String(h.year), text: h.event })),
    contextPrompts: lifeSuggestions(charData, profile.moment.location),
    worldSettings: {
      year, startingLocation: location, techLevel: era.id, tone: 'realistic',
      worldLore: built.worldLore || '', localLore: built.localLore || '',
      institutions: institutionsFor({ year, location })
    },
    command: startCommand(profile)
  };
}
