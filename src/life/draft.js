import { generateLife, MIN_ADULT_AGE, formatDob, dateInYear, summarize, PROFILE_VERSION } from './generate.js';
import { eraFor } from './eras.js';
import { placeIn, SHIFTS } from './routine.js';

export const FAMILY_RELATIONS = ['mother', 'father', 'sister', 'brother', 'wife', 'husband', 'partner', 'son', 'daughter', 'cousin', 'aunt', 'uncle', 'grandparent', 'relative'];
export const EMPLOYMENT = ['employed', 'unemployed', 'retired'];
export const HOUSING_STATUSES = ['owned', 'renting', 'shared', 'homeless'];
export const ADDICTION_STATUSES = ['active', 'recovering', 'relapsed'];
export const SHIFTS_LIST = Object.keys(SHIFTS);
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const csv = (text) => String(text || '').split(',').map(s => s.trim()).filter(Boolean);
export const uncsv = (list) => (Array.isArray(list) ? list : []).join(', ');

// Split generated appearance ("34-year-old, slim, curly brown hair, freckles") into editable parts.
export function splitAppearance(appearance, age) {
  const parts = String(appearance || '').split(',').map(s => s.trim()).filter(Boolean);
  const out = { build: '', hair: '', features: '' };
  const rest = parts.filter(p => p !== `${age}-year-old` && !/^\d+-year-old$/.test(p));
  out.build = rest.shift() || '';
  out.hair = rest.shift() || '';
  out.features = rest.join(', ');
  return out;
}

export function joinAppearance(age, a = {}) {
  return [`${age}-year-old`, a.build, a.hair, a.features].map(s => String(s || '').trim()).filter(Boolean).join(', ');
}

const yearLabel = (y) => (y < 0 ? `${Math.abs(y)} BCE` : String(y));

export function parseDob(dob) {
  const m = String(dob || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(-?\d+)(?:\s*(BCE|BC))?$/i);
  if (!m) return null;
  const month = Number(m[1]) - 1;
  const day = Number(m[2]);
  let year = Number(m[3]);
  if (m[4] || /BCE/i.test(String(dob))) year = -Math.abs(year);
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function ageOn(dob, when) {
  const b = parseDob(dob);
  if (!b || !(when instanceof Date)) return null;
  let age = when.getFullYear() - b.year;
  if (when.getMonth() < b.month || (when.getMonth() === b.month && when.getDate() < b.day)) age -= 1;
  return age;
}

const num = (v, fallback = 0) => {
  const n = Number(String(v ?? '').replace(/[$,]/g, ''));
  return Number.isFinite(n) ? n : fallback;
};

const person = (r, genderFor) => ({
  name: r.name || '',
  relation: r.relation || 'friend',
  age: r.age ?? MIN_ADULT_AGE,
  gender: r.gender || genderFor(r),
  occupation: r.occupation || '',
  closeness: r.closeness ?? 60,
  howMet: r.howMet || ''
});

const genderFromRelation = (r) => {
  if (['mother', 'sister', 'wife', 'daughter', 'aunt'].includes(r.relation)) return 'woman';
  if (['father', 'brother', 'husband', 'son', 'uncle'].includes(r.relation)) return 'man';
  return 'woman';
};

// Turn a random or switched profile into an editable draft.
export function draftFromProfile(profile) {
  const id = profile.identity || {};
  const start = profile.moment?.time ? new Date(profile.moment.time) : null;
  return {
    world: { year: profile.world?.year ?? new Date().getFullYear(), location: profile.world?.location || '' },
    identity: {
      firstName: id.firstName || '', lastName: id.lastName || '', age: id.age || MIN_ADULT_AGE,
      gender: id.gender || 'woman', pronouns: id.pronouns || '', dob: id.dob || '',
      birthplace: id.birthplace || '', education: id.education || ''
    },
    appearance: splitAppearance(profile.appearance, id.age),
    clothing: profile.clothing || '',
    personality: profile.personality || '',
    voice: profile.voice || '',
    likes: uncsv(profile.likes),
    dislikes: uncsv(profile.dislikes),
    skills: (profile.skills || []).map(s => ({ name: s.name || '', level: s.level || 'Competent' })),
    employment: EMPLOYMENT.includes(profile.employment) ? profile.employment : (profile.job ? 'employed' : 'unemployed'),
    job: {
      title: profile.job?.title || '', workplace: profile.job?.workplace || '', shift: profile.job?.shift || 'day',
      years: profile.job?.years ?? 0, monthlyIncome: profile.job?.monthlyIncome ?? 0, satisfaction: profile.job?.satisfaction || 'finds it tolerable',
      daysOff: profile.routine?.daysOff || [0, 6]
    },
    hustle: { activity: profile.hustle?.activity || '', hoursPerWeek: profile.hustle?.hoursPerWeek ?? 0, monthlyIncome: profile.hustle?.monthlyIncome ?? 0 },
    housing: {
      status: profile.housing?.status || 'renting', description: profile.housing?.description || '',
      place: profile.housing?.place || '', livesWith: uncsv(profile.housing?.livesWith), monthlyCost: profile.housing?.monthlyCost ?? 0
    },
    finances: {
      cashOnHand: profile.finances?.cashOnHand ?? 0, savings: profile.finances?.savings ?? 0,
      debt: profile.finances?.debt ?? 0, monthlyExpenses: profile.finances?.monthlyExpenses ?? 0
    },
    health: {
      conditions: uncsv(profile.health?.conditions), fitness: profile.health?.fitness || 'average',
      mental: profile.health?.mental ?? 80, hp: profile.health?.hp ?? 100
    },
    addictions: (profile.addictions || []).map(a => ({ substance: a.substance || '', status: a.status || 'active', years: a.years ?? 1, severity: a.severity || 'moderate' })),
    family: (profile.family || []).map(r => person(r, genderFromRelation)),
    friends: (profile.friends || []).map(r => person(r, () => 'woman')),
    goals: uncsv(profile.goals),
    secrets: uncsv(profile.secrets),
    history: (profile.history || []).map(h => ({ year: h.year, event: h.event })),
    start: { weekday: start ? start.getDay() : 1, hour: start ? start.getHours() : 10, minute: start ? start.getMinutes() : 0 },
    worldLore: '',
    localLore: ''
  };
}

export function randomDraft(options) {
  return draftFromProfile(generateLife(options).profile);
}

function cleanName(v) {
  return String(v || '').trim().replace(/\s+/g, ' ');
}

function normalizePerson(p, fallbackRelation) {
  const name = cleanName(p.name);
  const age = Math.trunc(num(p.age, MIN_ADULT_AGE));
  return {
    name,
    firstName: name.split(' ')[0] || name,
    relation: cleanName(p.relation).toLowerCase() || fallbackRelation,
    age,
    gender: p.gender === 'man' ? 'man' : 'woman',
    occupation: cleanName(p.occupation),
    closeness: Math.max(0, Math.min(100, Math.round(num(p.closeness, 60)))),
    howMet: cleanName(p.howMet)
  };
}

// Build the same structured profile and people the random start produces, from authored fields.
export function buildAuthoredLife(draft, { now = new Date(), reservedNames = [] } = {}) {
  const errors = [];
  const year = Math.trunc(num(String(draft.world?.year ?? '').replace(/,/g, ''), NaN));
  const location = cleanName(draft.world?.location);
  if (!Number.isFinite(year) || Math.abs(year) > 200000) errors.push('Enter a year. Use a negative number for BCE.');
  if (!location) errors.push('Choose where this life takes place.');

  const era = eraFor(Number.isFinite(year) ? year : now.getFullYear());
  const firstName = cleanName(draft.identity?.firstName);
  const lastName = cleanName(draft.identity?.lastName);
  const full = `${firstName} ${lastName}`.trim();
  const age = Math.trunc(num(draft.identity?.age, 0));
  if (!firstName) errors.push('Give them a first name.');
  if (age < MIN_ADULT_AGE) errors.push(`The character must be ${MIN_ADULT_AGE} or older.`);

  const people = [
    ...(draft.family || []).map(p => normalizePerson(p, 'relative')),
    ...(draft.friends || []).map(p => normalizePerson(p, 'friend'))
  ];
  const taken = new Set([full.toLowerCase(), ...reservedNames.map(n => String(n).toLowerCase())]);
  people.forEach((p, i) => {
    const who = i < (draft.family || []).length ? 'Family member' : 'Friend';
    if (!p.name || !p.name.includes(' ')) errors.push(`${who} ${p.name || i + 1} needs a first and last name.`);
    if (p.age < MIN_ADULT_AGE) errors.push(`${p.name || who} must be ${MIN_ADULT_AGE} or older.`);
    if (taken.has(p.name.toLowerCase())) errors.push(`${p.name} is already someone in this world.`);
    taken.add(p.name.toLowerCase());
  });

  const likes = csv(draft.likes);
  const dislikes = csv(draft.dislikes);
  if (!likes.length) errors.push('Add at least one thing they like.');
  const skills = (draft.skills || []).filter(s => cleanName(s.name)).map(s => ({ name: cleanName(s.name), level: s.level || 'Competent' }));
  if (!skills.length) errors.push('Add at least one skill.');
  const employment = EMPLOYMENT.includes(draft.employment) ? draft.employment : 'unemployed';
  const jobTitle = cleanName(draft.job?.title);
  if (employment === 'employed' && !jobTitle) errors.push('Give their job a title, or mark them unemployed or retired.');

  const dob = cleanName(draft.identity?.dob);
  const parsedDob = dob ? parseDob(dob) : null;
  if (dob && !parsedDob) errors.push('Date of birth should look like 03/14/1990, or 03/14/500 BCE.');

  if (errors.length) return { ok: false, errors };

  const family = (draft.family || []).map(p => normalizePerson(p, 'relative'));
  const friends = (draft.friends || []).map(p => normalizePerson(p, 'friend'));
  friends.forEach((f, i) => { if (!f.howMet) f.howMet = i === 0 ? 'close friend' : 'friend'; });
  const livesWithNames = csv(draft.housing?.livesWith);
  const housingStatus = HOUSING_STATUSES.includes(draft.housing?.status) ? draft.housing.status : 'renting';
  const homeDesc = cleanName(draft.housing?.description) || era.homes[{ owned: 'own', renting: 'rent', shared: 'shared', homeless: 'none' }[housingStatus]];
  const housing = {
    status: housingStatus,
    description: homeDesc,
    place: cleanName(draft.housing?.place) ? placeIn(cleanName(draft.housing.place), location) : placeIn(housingStatus === 'homeless' ? homeDesc : `${firstName}'s home`, location),
    livesWith: housingStatus === 'homeless' ? [] : livesWithNames.filter(n => family.some(f => f.name === n) || friends.some(f => f.name === n)),
    monthlyCost: housingStatus === 'homeless' ? 0 : Math.max(0, num(draft.housing?.monthlyCost))
  };

  const authoredJob = era.jobs.find(j => j.title.toLowerCase() === jobTitle.toLowerCase());
  const job = employment === 'employed' ? {
    title: jobTitle,
    workplace: cleanName(draft.job?.workplace) ? placeIn(cleanName(draft.job.workplace), location) : placeIn(authoredJob?.workplace || 'work', location),
    skill: authoredJob?.skill || jobTitle,
    shift: SHIFTS[draft.job?.shift] ? draft.job.shift : 'day',
    task: authoredJob?.task || `getting on with the day's ${jobTitle.toLowerCase()} work`,
    years: Math.max(0, Math.trunc(num(draft.job?.years))),
    monthlyIncome: Math.max(0, num(draft.job?.monthlyIncome)),
    satisfaction: cleanName(draft.job?.satisfaction) || 'finds it tolerable'
  } : null;
  const hustleActivity = cleanName(draft.hustle?.activity);
  const hustle = hustleActivity ? {
    activity: hustleActivity,
    hoursPerWeek: Math.max(0, num(draft.hustle?.hoursPerWeek)),
    monthlyIncome: Math.max(0, num(draft.hustle?.monthlyIncome))
  } : null;

  const addictions = (draft.addictions || []).filter(a => cleanName(a.substance)).map(a => ({
    substance: cleanName(a.substance),
    status: ADDICTION_STATUSES.includes(a.status) ? a.status : 'active',
    years: Math.max(0, Math.trunc(num(a.years, 1))),
    severity: ['mild', 'moderate', 'severe'].includes(a.severity) ? a.severity : 'moderate'
  }));
  const conditions = csv(draft.health?.conditions);
  const mental = Math.max(0, Math.min(100, Math.round(num(draft.health?.mental, 80))));
  const health = {
    conditions,
    fitness: cleanName(draft.health?.fitness) || 'average',
    mental,
    mentalStatus: mental > 70 ? 'Stable' : mental > 50 ? 'Stressed' : 'Struggling',
    hp: Math.max(1, Math.min(100, Math.round(num(draft.health?.hp, 100))))
  };
  const cash = Math.max(0, num(draft.finances?.cashOnHand));
  const savings = Math.max(0, num(draft.finances?.savings));
  const debt = Math.max(0, num(draft.finances?.debt));
  const finances = {
    currency: era.currency,
    cashOnHand: cash,
    monthlyIncome: (job?.monthlyIncome || 0) + (hustle?.monthlyIncome || 0),
    monthlyExpenses: Math.max(0, num(draft.finances?.monthlyExpenses, housing.monthlyCost)),
    savings,
    debt,
    standing: debt > savings + cash && cash < 50 ? 'stretched thin' : savings >= 5000 * era.money ? 'comfortable' : 'getting by'
  };

  const daysOff = Array.isArray(draft.job?.daysOff) ? draft.job.daysOff.map(Number).filter(d => d >= 0 && d <= 6) : [0, 6];
  const routine = {
    home: housing.place,
    work: job ? job.workplace : null,
    jobTitle: job?.title || null,
    task: job?.task || null,
    shift: job?.shift || 'day',
    daysOff: job ? daysOff : [],
    commute: era.commute,
    commutePlace: placeIn('the way to work', location),
    leisure: placeIn(era.places[0], location),
    leisureActivity: `Enjoying ${likes[0]}`,
    errand: placeIn(era.places[1] || era.places[0], location),
    hustle: hustle?.activity || null,
    hustlePlace: hustle ? placeIn(era.places[2] || era.places[0], location) : null,
    seeking: employment === 'unemployed',
    homeless: housing.status === 'homeless',
    social: true,
    homeActivity: housing.status === 'homeless' ? 'Settling in for the night' : `Relaxing with ${likes[likes.length - 1]}`
  };

  // Start on the chosen weekday of the current calendar week, in the chosen year.
  const weekday = Math.max(0, Math.min(6, Math.trunc(num(draft.start?.weekday, 1))));
  const hour = Math.max(0, Math.min(23, Math.trunc(num(draft.start?.hour, 10))));
  const minute = Math.max(0, Math.min(59, Math.trunc(num(draft.start?.minute, 0))));
  const baseDay = Math.min(now.getDate(), 28);
  const when = dateInYear(year, now.getMonth(), baseDay, hour, minute);
  when.setDate(when.getDate() + ((weekday - when.getDay() + 7) % 7));
  if (when.getFullYear() !== year) when.setDate(when.getDate() - 7);

  let dobText = dob;
  let finalAge = age;
  if (parsedDob) {
    const a = ageOn(dob, when);
    if (a == null || a < 0) return { ok: false, errors: [`That date of birth is after the start of this life in ${yearLabel(year)}.`] };
    if (a < MIN_ADULT_AGE) return { ok: false, errors: [`On the start date they are ${a}. Playable characters must be ${MIN_ADULT_AGE} or older.`] };
    finalAge = a;
  } else {
    dobText = formatDob(year - age, 5, 15);
    finalAge = ageOn(dobText, when);
  }

  const toRef = (p) => ({ name: p.name, relation: p.relation, age: p.age, closeness: p.closeness, occupation: p.occupation || (p.relation === 'friend' ? '' : ''), ...(p.howMet ? { howMet: p.howMet } : {}) });
  const profile = {
    version: PROFILE_VERSION,
    authored: true,
    world: { year, location, era: era.id },
    situation: 'authored',
    identity: {
      firstName, lastName, age: finalAge, gender: cleanName(draft.identity?.gender) || 'unspecified',
      pronouns: cleanName(draft.identity?.pronouns), dob: dobText,
      birthplace: cleanName(draft.identity?.birthplace) || location,
      education: cleanName(draft.identity?.education)
    },
    appearance: joinAppearance(finalAge, draft.appearance),
    clothing: cleanName(draft.clothing) || era.clothing[0],
    personality: cleanName(draft.personality) || 'hard to read at first',
    voice: cleanName(draft.voice),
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
    family: family.map(toRef),
    friends: friends.map(toRef),
    relationshipStatus: family.some(f => f.relation === 'wife' || f.relation === 'husband') ? 'married'
      : family.some(f => f.relation === 'partner') ? 'in a relationship' : 'single',
    goals: csv(draft.goals),
    secrets: csv(draft.secrets),
    history: (draft.history || []).filter(h => cleanName(h.event)).map(h => ({ year: Math.trunc(num(h.year, year)), event: cleanName(h.event) })).sort((a, b) => a.year - b.year),
    routine,
    moment: null
  };
  if (!profile.history.length) profile.history = [{ year: year - finalAge, event: `Born in ${profile.identity.birthplace}.` }];
  profile.summary = summarize({ firstName, lastName, age: finalAge }, profile);

  // Someone who lives with the character shares the home.
  const authoredPeople = [...family, ...friends].map((p, i) => {
    const livesHere = housing.livesWith.includes(p.name);
    const home = livesHere ? housing.place : placeIn(`${p.firstName}'s home`, location);
    const work = p.occupation ? placeIn(`${p.occupation.toLowerCase()} work`, location) : null;
    const role = p.occupation || (p.age >= 68 ? 'Retired' : 'Unemployed');
    return {
      ...p,
      role,
      job: p.occupation ? { title: p.occupation, workplace: work, skill: p.occupation } : null,
      home,
      workplace: work || placeIn(era.places[(i + 2) % era.places.length], location),
      appearance: joinAppearance(p.age, {}),
      clothing: era.clothing[i % era.clothing.length],
      personality: `someone ${firstName} knows well`,
      voice: 'speaks plainly',
      likes: [likes[i % likes.length]],
      dislikes: dislikes.length ? [dislikes[i % dislikes.length]] : [],
      routine: {
        home,
        work,
        jobTitle: p.occupation || null,
        task: p.occupation ? `getting on with their ${p.occupation.toLowerCase()} work` : null,
        shift: 'day',
        daysOff: [0, 6],
        commute: era.commute,
        commutePlace: placeIn('the way to work', location),
        leisure: placeIn(era.places[(i + 1) % era.places.length], location),
        leisureActivity: `Enjoying ${likes[i % likes.length]}`,
        errand: placeIn(era.places[(i + 3) % era.places.length], location),
        hustle: null,
        hustlePlace: null,
        seeking: !p.occupation && p.age < 68,
        homeless: false,
        social: i % 2 === 0,
        homeActivity: 'At home for the evening'
      }
    };
  });

  return {
    ok: true,
    profile,
    people: authoredPeople,
    when,
    worldLore: String(draft.worldLore || '').trim(),
    localLore: String(draft.localLore || '').trim()
  };
}
