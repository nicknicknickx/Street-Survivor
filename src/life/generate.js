import { createRng } from './rng.js';
import { createNamer, DEFAULT_PLACES } from './names.js';
import { eraFor, LIFE_SITUATIONS } from './eras.js';
import { routineAt, placeIn, article } from './routine.js';
import { withPersonRecord, personRecord } from '../world/person.js';

export const MIN_ADULT_AGE = 21;
export const PROFILE_VERSION = 1;

const PERSONALITIES = [
  'warm and talkative', 'quiet and observant', 'driven and impatient', 'easygoing with a dry sense of humor',
  'cautious and organized', 'stubborn but generous', 'curious and restless', 'reserved until comfortable',
  'optimistic and a little scattered', 'practical and blunt', 'anxious but dependable', 'charming and competitive'
];
const VOICES = ['speaks plainly', 'jokes often', 'soft-spoken', 'talks quickly', 'chooses words carefully', 'tells long stories'];
const HAIR = ['short black hair', 'curly brown hair', 'long dark hair', 'cropped red hair', 'wavy blond hair', 'braided hair', 'a shaved head', 'shoulder-length auburn hair'];
const BUILDS = ['slim', 'average build', 'athletic', 'broad-shouldered', 'stocky', 'tall and lanky'];
const FEATURES = ['freckles', 'round glasses', 'a warm smile', 'tired eyes', 'a small scar on the chin', 'dimples', 'a nose ring', 'laugh lines'];
const CONDITIONS = ['asthma', 'chronic back pain', 'high blood pressure', 'migraines', 'type 2 diabetes', 'anxiety', 'an old knee injury', 'insomnia', 'arthritis'];
const HOBBY_SKILLS = ['Cooking', 'Music', 'Gardening', 'Drawing', 'Chess', 'Swimming', 'Sewing', 'Storytelling', 'Languages', 'Dancing', 'Fishing', 'Negotiation'];
const LEVELS = ['Novice', 'Competent', 'Skilled', 'Expert'];

export function dateInYear(year, month, day, hour, minute) {
  const d = new Date(2000, 0, 1, 0, 0, 0, 0);
  d.setFullYear(year, month, day);
  d.setHours(hour, minute, 0, 0);
  return d;
}

export function formatDob(year, month, day) {
  const y = year < 0 ? `${Math.abs(year)} BCE` : String(year);
  return `${String(month + 1).padStart(2, '0')}/${String(day).padStart(2, '0')}/${y}`;
}

export function money(era, base) {
  const v = base * era.money;
  return v >= 100 ? Math.round(v) : Math.round(v * 100) / 100;
}

function appearanceFor(rng, age) {
  const hair = age > 60 ? rng.pick(['gray hair', 'white hair', 'thinning silver hair']) : rng.pick(HAIR);
  return `${age}-year-old, ${rng.pick(BUILDS)}, ${hair}, ${rng.pick(FEATURES)}`;
}

export function skill(name, level, source) {
  return {
    name,
    level,
    desc: `${name}, built through ${source}.`,
    how: `Practiced through ${source}.`,
    uses: `Helps whenever ${name.toLowerCase()} matters in daily life.`
  };
}

function levelFor(rng, years) {
  const idx = Math.min(3, Math.max(0, Math.floor(years / 6) + (rng.chance(0.3) ? 1 : 0)));
  return LEVELS[idx];
}

export function makeRoutine(rng, era, region, { home, job, hustle, likes, homeless, seeking }) {
  const leisure = placeIn(rng.pick(era.places), region);
  const errand = placeIn(rng.pick(era.places), region);
  return {
    home,
    work: job ? job.workplace : null,
    jobTitle: job?.title || null,
    task: job?.task || null,
    shift: job?.shift || 'day',
    daysOff: job ? (job.shift === 'day' ? [0, 6] : rng.sample([0, 1, 2, 3, 4, 5, 6], 2)) : [],
    commute: era.commute,
    commutePlace: placeIn('the way to work', region),
    leisure,
    leisureActivity: `Enjoying ${likes[0]}`,
    errand,
    hustle: hustle || null,
    hustlePlace: hustle ? placeIn(rng.pick(era.places), region) : null,
    seeking: !!seeking,
    homeless: !!homeless,
    social: rng.chance(0.5),
    homeActivity: homeless ? 'Settling in for the night' : `Relaxing with ${likes[likes.length - 1]}`
  };
}

function pickJob(rng, era, region, situation, age) {
  const pool = situation === 'comfortable' ? era.jobs.filter(j => j.pay >= 3)
    : situation === 'hardship' || situation === 'struggling' ? era.jobs.filter(j => j.pay <= 2)
    : era.jobs;
  const base = rng.pick(pool.length ? pool : era.jobs);
  const years = Math.max(0, Math.min(age - 18, rng.int(0, 18)));
  return {
    title: base.title,
    workplace: placeIn(base.workplace, region),
    skill: base.skill,
    shift: base.shift,
    task: base.task,
    pay: base.pay,
    years,
    monthlyIncome: money(era, [0, 2200, 3800, 6200, 9500][base.pay] * (0.85 + rng.next() * 0.3)),
    satisfaction: rng.pick(['enjoys it', 'finds it tolerable', 'feels stuck', 'is proud of it', 'is burned out'])
  };
}

export function relationPerson(rng, ctx, { relation, gender, age, familyName, closeness }) {
  const { era, region } = ctx;
  const g = gender || rng.pick(['woman', 'man']);
  const ident = ctx.namer.person(g, familyName);
  const safeAge = Math.max(MIN_ADULT_AGE, age);
  const likes = rng.sample(era.likes, 2);
  const dislikes = rng.sample(era.dislikes, 2);
  const retired = safeAge >= 68 && rng.chance(0.7);
  const job = retired ? null : pickJob(rng, era, region, 'ordinary', safeAge);
  const home = placeIn(`${ident.firstName}'s home`, region);
  const routine = makeRoutine(rng, era, region, { home, job, likes });
  return {
    ...ident,
    relation,
    gender: g,
    age: safeAge,
    closeness,
    role: job ? job.title : 'Retired',
    job,
    home,
    workplace: job ? job.workplace : routine.leisure,
    appearance: appearanceFor(rng, safeAge),
    clothing: rng.pick(era.clothing),
    personality: rng.pick(PERSONALITIES),
    voice: rng.pick(VOICES),
    likes,
    dislikes,
    routine
  };
}

function buildFamily(rng, ctx, self) {
  const family = [];
  const parentAge = self.age + rng.int(20, 32);
  const maxAge = ctx.year < 1900 ? 78 : 95;
  if (parentAge <= maxAge) {
    family.push(relationPerson(rng, ctx, { relation: 'mother', gender: 'woman', age: parentAge, familyName: self.lastName, closeness: rng.int(30, 95) }));
    if (rng.chance(0.75)) family.push(relationPerson(rng, ctx, { relation: 'father', gender: 'man', age: parentAge + rng.int(0, 5), familyName: self.lastName, closeness: rng.int(20, 90) }));
  }
  const siblings = rng.int(0, 2);
  for (let i = 0; i < siblings; i++) {
    const gender = rng.pick(['woman', 'man']);
    family.push(relationPerson(rng, ctx, {
      relation: gender === 'woman' ? 'sister' : 'brother', gender,
      age: self.age + rng.int(-6, 7), familyName: self.lastName, closeness: rng.int(25, 95)
    }));
  }
  if (rng.chance(self.age > 26 ? 0.6 : 0.35)) {
    const married = rng.chance(0.6);
    const gender = rng.chance(0.88) ? (self.gender === 'woman' ? 'man' : 'woman') : self.gender;
    const relation = married ? (gender === 'woman' ? 'wife' : 'husband') : 'partner';
    family.push(relationPerson(rng, ctx, { relation, gender, age: self.age + rng.int(-4, 5), closeness: rng.int(55, 98) }));
  }
  if (self.age >= 45 && rng.chance(0.7)) {
    const gender = rng.pick(['woman', 'man']);
    family.push(relationPerson(rng, ctx, {
      relation: gender === 'woman' ? 'daughter' : 'son', gender,
      age: self.age - rng.int(21, 26), familyName: self.lastName, closeness: rng.int(40, 95)
    }));
  }
  if (!family.length) {
    family.push(relationPerson(rng, ctx, { relation: 'cousin', age: self.age + rng.int(-3, 6), familyName: self.lastName, closeness: rng.int(30, 80) }));
  }
  return family;
}

function buildFriends(rng, ctx, self, situation) {
  const count = situation === 'hardship' ? rng.int(1, 2) : rng.int(2, 4);
  const how = ['childhood friend', 'former coworker', 'neighbor', 'friend from school', 'met through a shared hobby', 'friend of a friend'];
  return Array.from({ length: count }, (_, i) => {
    const f = relationPerson(rng, ctx, {
      relation: i === 0 ? 'close friend' : 'friend',
      age: self.age + rng.int(-5, 6),
      closeness: i === 0 ? rng.int(70, 95) : rng.int(40, 75)
    });
    f.howMet = rng.pick(how);
    return f;
  });
}

function buildHousing(rng, ctx, self, situation, family) {
  const { era, region } = ctx;
  const status = situation === 'hardship' ? rng.weighted([['homeless', 45], ['shared', 35], ['renting', 20]])
    : situation === 'struggling' ? rng.weighted([['renting', 55], ['shared', 40], ['homeless', 5]])
    : situation === 'comfortable' ? rng.weighted([['owned', 75], ['renting', 25]])
    : rng.weighted([['owned', self.age > 32 ? 45 : 15], ['renting', 55], ['shared', self.age < 30 ? 25 : 5]]);
  const partner = family.find(f => ['wife', 'husband', 'partner'].includes(f.relation));
  const kind = { owned: 'own', renting: 'rent', shared: 'shared', homeless: 'none' }[status];
  const description = era.homes[kind];
  const place = placeIn(status === 'homeless' ? description : `${self.firstName}'s ${description.replace(/^(a|an|the) /, '')}`, region);
  const livesWith = partner && status !== 'homeless' ? [partner.name] : [];
  return {
    status,
    description,
    place,
    livesWith,
    monthlyCost: status === 'homeless' ? 0 : money(era, { owned: 1600, renting: 1300, shared: 650 }[status] * (situation === 'comfortable' ? 1.6 : 1))
  };
}

function buildAddiction(rng, era, situation) {
  const p = { comfortable: 0.12, ordinary: 0.18, struggling: 0.35, hardship: 0.55 }[situation];
  if (!rng.chance(p)) return [];
  const substance = rng.pick(era.addictions);
  const status = rng.weighted([['active', 60], ['recovering', 30], ['relapsed', 10]]);
  return [{
    substance,
    status,
    years: rng.int(1, 12),
    severity: rng.pick(['mild', 'moderate', 'severe'])
  }];
}

function buildHealth(rng, age, situation, addictions) {
  const count = (age > 50 ? 1 : 0) + (situation === 'hardship' ? 1 : 0) + (rng.chance(0.25) ? 1 : 0);
  const conditions = rng.sample(CONDITIONS, Math.min(2, count));
  const active = addictions.some(a => a.status !== 'recovering');
  const mental = Math.max(25, Math.min(100, { comfortable: 85, ordinary: 78, struggling: 60, hardship: 45 }[situation] + rng.int(-12, 12)));
  return {
    conditions,
    fitness: rng.pick(['sedentary', 'average', 'active', 'athletic']),
    mental,
    mentalStatus: mental > 70 ? 'Stable' : mental > 50 ? 'Stressed' : 'Struggling',
    hp: Math.max(55, 100 - conditions.length * 8 - (active ? 8 : 0) - (situation === 'hardship' ? 10 : 0))
  };
}

function buildHistory(rng, self, year, job, family, addictions, education) {
  const events = [{ year: year - self.age, event: `Born in ${self.birthplace}.` }];
  events.push({ year: year - self.age + 18, event: `Finished early education: ${education}.` });
  if (job) events.push({ year: year - job.years, event: `Started working as ${article(job.title)} ${job.title}.` });
  const spouse = family.find(f => f.relation === 'wife' || f.relation === 'husband');
  if (spouse) events.push({ year: Math.max(year - self.age + 21, year - rng.int(1, 10)), event: `Married ${spouse.name}.` });
  const child = family.find(f => f.relation === 'son' || f.relation === 'daughter');
  if (child) events.push({ year: year - child.age, event: `${child.firstName} was born.` });
  addictions.forEach(a => events.push({ year: year - a.years, event: `Began struggling with ${a.substance}.` }));
  events.push({
    year: year - rng.int(1, Math.max(1, self.age - 20)),
    event: rng.pick(['Moved to a new neighborhood.', 'Lost someone close.', 'Went through a painful breakup.', 'Took a trip that changed their outlook.', 'Started over after a layoff.', 'Reconnected with an old friend.'])
  });
  return events.sort((a, b) => a.year - b.year);
}

function buildGoals(rng, { situation, job, hustle, housing, addictions, family }) {
  const goals = [];
  if (housing.status === 'homeless') goals.push('Find a stable place to live');
  else if (housing.status !== 'owned' && rng.chance(0.5)) goals.push('Save up for a home of their own');
  if (!job) goals.push('Find steady work');
  else if (job.satisfaction === 'feels stuck' || job.satisfaction === 'is burned out') goals.push(`Leave the ${job.title.toLowerCase()} job for something better`);
  else goals.push(`Advance as ${article(job.title)} ${job.title.toLowerCase()}`);
  addictions.forEach(a => goals.push(a.status === 'recovering' ? `Stay clean from ${a.substance}` : `Get ${a.substance} under control`));
  if (hustle && rng.chance(0.5)) goals.push(`Turn ${hustle.activity} into a real income`);
  if (situation === 'struggling' || situation === 'hardship') goals.push('Pay off what they owe');
  const distant = family.find(f => f.closeness < 45);
  if (distant) goals.push(`Repair things with ${distant.firstName}`);
  goals.push(rng.pick(['Travel somewhere new', 'Get in better shape', 'Learn something completely new', 'Spend more time with the people who matter']));
  return goals.slice(0, 4);
}

function buildSecrets(rng, { addictions, finances, family, job }) {
  const pool = [
    'has been quietly applying to leave town',
    'still has feelings for an ex',
    'never told anyone about a childhood mistake',
    'is far lonelier than they let on',
    'lied about their experience to get ahead'
  ];
  if (addictions.some(a => a.status !== 'recovering')) pool.push(`hides how much ${addictions[0].substance} they use`);
  if (finances.debt > 0) pool.push('has hidden the true size of their debt');
  if (family.some(f => ['wife', 'husband', 'partner'].includes(f.relation))) pool.push('has doubts about the relationship');
  if (job) pool.push('is planning to quit without telling anyone');
  return rng.sample(pool, rng.int(1, 2));
}

export function summarize(self, p) {
  const work = p.job ? `works as ${article(p.job.title)} ${p.job.title}` : p.employment === 'retired' ? 'is retired' : 'is out of work';
  const home = p.housing.status === 'homeless' ? 'has no fixed home' : `lives in ${p.housing.description}`;
  return `${self.firstName} ${self.lastName} is ${self.age}, ${work} in ${p.world.location}, and ${home}.`;
}

function relationRef(person) {
  return {
    name: person.name,
    relation: person.relation,
    age: person.age,
    gender: person.gender,
    closeness: person.closeness,
    occupation: person.role,
    ...(person.howMet ? { howMet: person.howMet } : {})
  };
}

export function toNpc(person, when, owner) {
  const slot = routineAt(person.routine, when);
  return {
    name: person.name,
    age: person.age,
    gender: person.gender,
    role: person.role,
    trade: person.role.toLowerCase(),
    appearance: person.appearance,
    style: person.appearance,
    clothing: person.clothing,
    personality: person.personality,
    voice: person.voice,
    likes: person.likes,
    dislikes: person.dislikes,
    origin: `Lives around ${person.home.split(', ').slice(1).join(', ') || person.home}`,
    turning_point: 'settled into their current life',
    drive: person.job ? `keep their ${person.role.toLowerCase()} work steady` : 'enjoy their retirement',
    secret: 'keeps a private worry to themselves',
    backstory: `${person.name} is ${person.age} and ${person.job ? `works as ${article(person.role)} ${person.role}` : 'is retired'}.`,
    dossier: `${person.name}: ${person.personality}.`,
    notes: `${person.name}: ${person.personality}.`,
    home: person.home,
    workplace: person.workplace,
    haunt: person.routine.leisure,
    routeStreet: person.routine.errand,
    streetAnchor: person.routine.errand,
    skills: person.job ? [skill(person.job.skill, 'Competent', `work as ${article(person.role)} ${person.role}`)] : [],
    network: owner ? [owner] : [],
    rapport: person.closeness,
    demeanor: person.closeness > 60 ? 'Warm' : person.closeness > 35 ? 'Friendly' : 'Distant',
    health_status: 'Alive',
    relationTo: owner ? { [owner]: person.relation } : {},
    routine: person.routine,
    current_location: slot.place,
    current_activity: slot.activity,
    mood: slot.mood,
    schedule_label: slot.kind,
    lastSeen: when.toISOString()
  };
}

export function generateLife({ year = new Date().getFullYear(), location, seed, now = new Date(), situation: forced } = {}) {
  const rng = createRng(seed);
  const y = Math.trunc(Number(year));
  const worldYear = Number.isFinite(y) ? y : now.getFullYear();
  const region = String(location || '').trim() || rng.pick(DEFAULT_PLACES);
  const era = eraFor(worldYear);
  const ctx = { era, region, year: worldYear, namer: createNamer(rng, region, worldYear) };
  const situation = forced || rng.weighted(LIFE_SITUATIONS);

  const gender = rng.pick(['woman', 'man']);
  const ident = ctx.namer.person(gender);
  const maxAge = worldYear < 1800 ? 62 : 74;
  const age = Math.max(MIN_ADULT_AGE, Math.round(21 + (rng.next() + rng.next()) / 2 * (maxAge - 21)));
  const self = { ...ident, gender, age, birthplace: rng.chance(0.65) ? region : rng.pick(DEFAULT_PLACES) };

  const likes = rng.sample(era.likes, 3);
  const dislikes = rng.sample(era.dislikes, 3);
  let education = rng.pick(era.education);

  let employment = 'employed';
  if (age >= 66 && rng.chance(0.75)) employment = 'retired';
  else if (rng.chance({ comfortable: 0.02, ordinary: 0.06, struggling: 0.25, hardship: 0.55 }[situation])) employment = 'unemployed';
  const job = employment === 'employed' ? pickJob(rng, era, region, situation, age) : null;
  if (job && era.id === 'present') {
    education = job.pay >= 3 ? rng.pick(['bachelor’s degree', 'master’s degree', 'trade certificate']) : rng.pick(['high school diploma', 'some college', 'trade certificate']);
  }

  const hustleChance = { comfortable: 0.15, ordinary: 0.3, struggling: 0.55, hardship: 0.7 }[situation];
  const hustle = rng.chance(hustleChance) ? {
    activity: rng.pick(era.hustles),
    monthlyIncome: money(era, rng.int(150, 900)),
    hoursPerWeek: rng.int(4, 20)
  } : null;

  const family = buildFamily(rng, ctx, self);
  const friends = buildFriends(rng, ctx, self, situation);
  const housing = buildHousing(rng, ctx, self, situation, family);
  family.forEach(f => {
    if (housing.livesWith.includes(f.name)) {
      f.home = housing.place;
      f.routine.home = housing.place;
    }
  });

  const addictions = buildAddiction(rng, era, situation);
  const health = buildHealth(rng, age, situation, addictions);

  const pension = employment === 'retired' ? money(era, situation === 'comfortable' ? 3500 : 1600) : 0;
  const monthlyIncome = Math.round(((job?.monthlyIncome || 0) + (hustle?.monthlyIncome || 0) + pension) * 100) / 100;
  const savings = money(era, { comfortable: rng.int(15000, 90000), ordinary: rng.int(800, 12000), struggling: rng.int(0, 600), hardship: rng.int(0, 80) }[situation]);
  const debt = money(era, { comfortable: rng.chance(0.3) ? rng.int(2000, 15000) : 0, ordinary: rng.chance(0.5) ? rng.int(1000, 20000) : 0, struggling: rng.int(2000, 25000), hardship: rng.int(500, 15000) }[situation]);
  const cash = money(era, { comfortable: rng.int(150, 600), ordinary: rng.int(40, 220), struggling: rng.int(10, 60), hardship: rng.int(0, 20) }[situation]);
  const finances = {
    currency: era.currency,
    cashOnHand: cash,
    monthlyIncome,
    monthlyExpenses: Math.round((housing.monthlyCost + money(era, 900)) * 100) / 100,
    savings,
    debt,
    standing: { comfortable: 'comfortable', ordinary: 'getting by', struggling: 'stretched thin', hardship: 'in crisis' }[situation]
  };

  const skills = [];
  if (job) skills.push(skill(job.skill, levelFor(rng, job.years), `work as ${article(job.title)} ${job.title}`));
  else skills.push(skill(rng.pick(era.jobs).skill, 'Competent', 'earlier work'));
  rng.sample(HOBBY_SKILLS.filter(s => !skills.some(k => k.name === s)), 2).forEach(s => skills.push(skill(s, rng.pick(LEVELS.slice(0, 3)), 'a long-running hobby')));
  if (situation === 'hardship') skills.push(skill('Resourcefulness', 'Skilled', 'getting by with very little'));

  const goals = buildGoals(rng, { situation, job, hustle, housing, addictions, family });
  const secrets = buildSecrets(rng, { addictions, finances, family, job });
  const history = buildHistory(rng, self, worldYear, job, family, addictions, education);

  const routine = makeRoutine(rng, era, region, {
    home: housing.place, job, hustle: hustle?.activity, likes,
    homeless: housing.status === 'homeless', seeking: employment === 'unemployed'
  });

  // Drop in during waking hours of the chosen year.
  const wake = routine.shift === 'night' && job ? 16 : routine.shift === 'evening' && job ? 10 : 8;
  const hour = (wake + rng.int(0, 12)) % 24;
  const when = dateInYear(worldYear, now.getMonth(), Math.min(now.getDate(), 28), hour, rng.int(0, 59));
  const moment = routineAt(routine, when);

  // Someone close may be right there with them.
  let companion = null;
  if (moment.kind === 'home' && housing.livesWith.length) companion = family.find(f => f.name === housing.livesWith[0]);
  else if (moment.kind === 'leisure' && friends.length && rng.chance(0.7)) companion = friends[0];
  else if (moment.kind === 'break' && rng.chance(0.3)) companion = rng.pick(friends);
  if (companion) {
    companion.routine.companionUntil = when.getTime() + 60 * 60000;
    companion.routine.companionPlace = moment.place;
    companion.routine.companionActivity = `Spending time with ${self.firstName}`;
  }

  const birthMonth = rng.int(0, 11);
  const birthDay = rng.int(1, 28);
  const hadBirthday = birthMonth < when.getMonth() || (birthMonth === when.getMonth() && birthDay <= when.getDate());
  const birthYear = worldYear - age - (hadBirthday ? 0 : 1);

  const profile = {
    version: PROFILE_VERSION,
    world: { year: worldYear, location: region, era: era.id },
    situation,
    identity: {
      firstName: self.firstName, lastName: self.lastName, age, gender,
      pronouns: gender === 'woman' ? 'she/her' : 'he/him',
      dob: formatDob(birthYear, birthMonth, birthDay),
      birthplace: self.birthplace,
      education
    },
    appearance: appearanceFor(rng, age),
    clothing: rng.pick(era.clothing),
    personality: rng.pick(PERSONALITIES),
    voice: rng.pick(VOICES),
    likes,
    dislikes,
    skills,
    employment,
    job,
    hustle,
    housing,
    finances,
    health,
    addictions,
    family: family.map(relationRef),
    friends: friends.map(relationRef),
    relationshipStatus: family.some(f => f.relation === 'wife' || f.relation === 'husband') ? 'married'
      : family.some(f => f.relation === 'partner') ? 'in a relationship' : 'single',
    goals,
    secrets,
    history,
    routine,
    moment: { location: moment.place, activity: moment.activity, mood: moment.mood, time: when.toISOString(), with: companion?.name || null }
  };
  profile.summary = summarize(self, profile);

  const world = { year: worldYear, location: region };
  profile.personRecord = personRecord({
    name: `${self.firstName} ${self.lastName}`,
    age,
    likes,
    dislikes,
    origin: self.birthplace,
    role: job?.title,
    hustle: hustle?.activity
  }, world);

  const people = [...family, ...friends].map(p => withPersonRecord(toNpc(p, when, self.name), world));
  const familyNames = family.map(f => f.name);
  people.forEach(p => {
    if (familyNames.includes(p.name)) p.network = [self.name, ...familyNames.filter(n => n !== p.name)].slice(0, 4);
  });

  // A few neighbors round out the world.
  for (let i = 0; i < 3; i++) {
    const n = relationPerson(rng, ctx, { relation: 'acquaintance', age: rng.int(22, 65), closeness: rng.int(5, 25) });
    people.push(withPersonRecord(toNpc(n, when, self.name), world));
  }

  return { profile, people, when, items: startingItems(era, profile) };
}

export function startingItems(era, profile) {
  const items = era.items
    .filter(name => !(profile.housing.status === 'homeless' && /key|pass/i.test(name)))
    .map(name => ({ name, desc: `${profile.identity.firstName}'s ${name.toLowerCase()}.` }));
  if (profile.job) items.push({ name: `${profile.job.title} Work Gear`, type: 'tool', desc: `Gear used for ${profile.job.title.toLowerCase()} work.` });
  return items;
}
