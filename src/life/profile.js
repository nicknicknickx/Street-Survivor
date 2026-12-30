import { generateLife, MIN_ADULT_AGE, PROFILE_VERSION } from './generate.js';

export const START_PREFIX = '[LXFE START]';

const list = (v) => Array.isArray(v) ? v.filter(Boolean) : (v ? String(v).split(',').map(s => s.trim()).filter(Boolean) : []);

export function fullName(charData) {
  return `${charData?.firstName || ''} ${charData?.lastName || ''}`.trim();
}

export function addictionLabels(profile) {
  return (profile?.addictions || []).map(a => `${a.substance} (${a.status})`);
}

// Legacy saves and hand-made characters have no stored profile. Describe only what is known.
export function legacyProfile(charData = {}, { skills = [], healthData = {}, stats = {} } = {}) {
  return {
    version: PROFILE_VERSION,
    legacy: true,
    identity: {
      firstName: charData.firstName || '', lastName: charData.lastName || '',
      age: Number(charData.age) || null, gender: charData.gender || '', dob: charData.dob || '', education: charData.education || ''
    },
    summary: charData.backstory || charData.backgroundDetails || '',
    personality: charData.personality || '',
    likes: list(charData.likes),
    dislikes: list(charData.dislikes),
    skills: (skills || []).map(s => ({ name: s.name || s, level: s.level || '' })),
    job: charData.occupation ? { title: charData.occupation } : null,
    hustle: null,
    housing: charData.home ? { status: 'unknown', description: charData.home, place: charData.home } : null,
    finances: { cashOnHand: Number(stats?.money) || 0 },
    health: { conditions: list(healthData?.conditions), mental: healthData?.mental, mentalStatus: healthData?.mental_status },
    addictions: list(healthData?.addictions).map(a => ({ substance: String(a), status: 'recorded' })),
    family: [],
    friends: [],
    relationshipsNote: charData.relationships || '',
    goals: list(charData.goals),
    secrets: list(charData.secrets),
    history: []
  };
}

export function profileFor(charData, extra) {
  return charData?.lifeProfile || legacyProfile(charData || {}, extra);
}

export function relationOf(profile, name) {
  const key = String(name || '').toLowerCase();
  const hit = [...(profile?.family || []), ...(profile?.friends || [])].find(r => String(r.name).toLowerCase() === key);
  return hit || null;
}

export function orderByCloseness(npcs, profile) {
  if (!profile) return npcs || [];
  const rank = (n) => {
    const r = relationOf(profile, n?.name);
    return r ? r.closeness || 1 : -1;
  };
  return [...(npcs || [])].sort((a, b) => rank(b) - rank(a));
}

export function gmProfileContext(charData) {
  const p = charData?.lifeProfile;
  if (!p) return '';
  const compact = {
    name: fullName(charData),
    age: p.identity?.age,
    gender: p.identity?.gender,
    world: p.world,
    personality: charData.personality || p.personality,
    likes: p.likes,
    dislikes: p.dislikes,
    skills: (p.skills || []).map(s => `${s.name} (${s.level})`),
    employment: p.employment,
    job: p.job ? `${p.job.title} at ${p.job.workplace}, ${p.job.shift} shift, ${p.job.satisfaction}` : null,
    hustle: p.hustle?.activity || null,
    housing: p.housing ? `${p.housing.status}: ${p.housing.place}${p.housing.livesWith?.length ? ` with ${p.housing.livesWith.join(', ')}` : ''}` : null,
    finances: p.finances,
    health: p.health?.conditions,
    addictions: addictionLabels(p),
    family: (p.family || []).map(f => `${f.name} (${f.relation}, ${f.age})`),
    friends: (p.friends || []).map(f => `${f.name} (${f.relation})`),
    goals: p.goals,
    secrets: p.secrets,
    history: (p.history || []).slice(-4).map(h => `${h.year}: ${h.event}`),
    doing_now: charData.current_activity
  };
  return `LIFE_PROFILE=${JSON.stringify(compact)}\nLIFE: This is the player's established life. Stay consistent with it, the year ${p.world?.year}, and the place ${p.world?.location}. Family and friends are real people in this world. Every playable character is an adult aged ${MIN_ADULT_AGE} or older. If a lasting life fact changes, include life_update with any of: job {title, workplace}, employment, hustle {activity}, housing {status, description, place}, goals [], secrets [], addictions [{substance, status}], finances {savings, debt, monthlyIncome}, history_add.`;
}

export function startCommand(profile) {
  const m = profile.moment;
  const when = new Date(m.time);
  const clock = when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `${START_PREFIX} The player steps into the life of ${profile.identity.firstName} ${profile.identity.lastName} in ${profile.world.location}, year ${profile.world.year}. ` +
    `It is ${clock}. They are already at ${m.location}, in the middle of this: ${m.activity}.` +
    (m.with ? ` ${m.with} is with them.` : '') +
    ` ${profile.summary} Narrate this exact moment in second person as it is happening. Do not move them, skip time, or change their money, health, or belongings. Set location to "${m.location}" and time_elapsed_minutes to 1.`;
}

// Keep the opening scene anchored to the generated moment.
export function anchorStartResponse(command, gm, charData, npcs = []) {
  const p = charData?.lifeProfile;
  if (!p?.moment || !String(command || '').startsWith(START_PREFIX)) return gm;
  const known = new Set((npcs || []).map(n => String(n?.name || '').toLowerCase()));
  const out = { ...gm };
  out.location = p.moment.location;
  out.time_elapsed_minutes = 1;
  ['stats_update', 'health_update', 'inventory_add', 'inventory_remove', 'skills_update', 'life_update', 'faction_update', 'consequences_add'].forEach(k => delete out[k]);
  out.name_update = { current_activity: p.moment.activity, mood: p.moment.mood, liveBio: gm?.name_update?.liveBio || gm?.live_bio || charData.liveBio };
  out.npc_updates = (Array.isArray(gm.npc_updates) ? gm.npc_updates : []).filter(n => n?.name && !known.has(String(n.name).toLowerCase()));
  return out;
}

function mergeObj(prev, next) {
  if (next === null) return null;
  if (!next || typeof next !== 'object' || Array.isArray(next)) return prev;
  return { ...(prev || {}), ...next };
}

// Fold live game state and any GM life_update back into the stored profile.
export function syncProfile(charData, { skills, healthData, stats, update, year } = {}) {
  const p = charData?.lifeProfile;
  if (!p) return charData;
  const next = { ...p };
  if (Array.isArray(charData.likes) && charData.likes.length) next.likes = charData.likes;
  if (Array.isArray(charData.dislikes) && charData.dislikes.length) next.dislikes = charData.dislikes;
  if (charData.personality) next.personality = charData.personality;
  if (Array.isArray(skills) && skills.length) next.skills = skills.map(s => ({ name: s.name, level: s.level, desc: s.desc }));
  next.finances = { ...p.finances, cashOnHand: stats?.money != null ? Number(stats.money) || 0 : p.finances?.cashOnHand };
  if (healthData) {
    next.health = { ...p.health, mental: healthData.mental ?? p.health?.mental, mentalStatus: healthData.mental_status || p.health?.mentalStatus };
    if (Array.isArray(healthData.addictions)) {
      const prev = p.addictions || [];
      next.addictions = healthData.addictions.filter(Boolean).map(label => {
        const text = String(label);
        const hit = prev.find(a => text.toLowerCase().startsWith(String(a.substance).toLowerCase()));
        return hit || { substance: text, status: 'active' };
      });
    }
  }
  if (update && typeof update === 'object') {
    if ('job' in update) next.job = mergeObj(next.job, update.job);
    if (typeof update.employment === 'string') next.employment = update.employment;
    if ('hustle' in update) next.hustle = mergeObj(next.hustle, update.hustle);
    if (update.housing) next.housing = mergeObj(next.housing, update.housing);
    if (update.finances) next.finances = { ...mergeObj(next.finances, update.finances), cashOnHand: next.finances.cashOnHand };
    if (Array.isArray(update.goals) && update.goals.length) next.goals = update.goals.map(String).slice(0, 6);
    if (Array.isArray(update.secrets) && update.secrets.length) next.secrets = update.secrets.map(String).slice(0, 4);
    if (Array.isArray(update.addictions)) {
      next.addictions = update.addictions.filter(a => a && (a.substance || typeof a === 'string'))
        .map(a => typeof a === 'string' ? { substance: a, status: 'active' } : { status: 'active', ...a });
    }
    if (typeof update.history_add === 'string' && update.history_add.trim()) {
      next.history = [...(next.history || []), { year: year ?? p.world?.year, event: update.history_add.trim() }];
    }
  }
  return { ...charData, lifeProfile: next };
}

export function lifeSuggestions(charData, location) {
  const p = charData?.lifeProfile;
  if (!p) return null;
  const out = [];
  if (charData.current_activity) out.push(`Keep going with what I was doing: ${charData.current_activity}`);
  const close = orderByCloseness([...(p.family || []), ...(p.friends || [])], p)[0];
  if (close) out.push(`Reach out to ${close.name}, my ${close.relation}, and catch up`);
  if (p.goals?.[0]) out.push(`Take a step toward my goal: ${p.goals[0]}`);
  if (p.housing?.place && location !== p.housing.place) out.push(`Head back to ${p.housing.place}`);
  return out;
}

const INVERSE = { mother: 'child', father: 'child', son: 'parent', daughter: 'parent', sister: 'sibling', brother: 'sibling', wife: 'spouse', husband: 'spouse', partner: 'partner', cousin: 'cousin' };

// Build a profile for an existing world person when the player switches into them.
export function profileForNpc(npc, cast, world) {
  const name = String(npc?.name || '').trim();
  const [firstName, ...rest] = name.split(' ');
  const { profile } = generateLife({ year: world.year, location: world.location, seed: `npc:${name}:${world.year}` });
  const age = Math.max(MIN_ADULT_AGE, Number(npc.age) || profile.identity.age);
  const family = [];
  const friends = [];
  Object.entries(npc.relationTo || {}).forEach(([other, rel]) => {
    const person = (cast || []).find(c => c?.name === other);
    const ref = { name: other, age: person?.age || null, closeness: npc.rapport || 50, occupation: person?.role || '' };
    if (INVERSE[rel]) family.push({ ...ref, relation: INVERSE[rel] });
    else if (/friend/.test(rel)) friends.push({ ...ref, relation: rel });
  });
  (npc.network || []).forEach(other => {
    if (family.some(f => f.name === other) || friends.some(f => f.name === other)) return;
    const person = (cast || []).find(c => c?.name === other);
    if (!person) return;
    const ref = { name: other, age: person.age || null, closeness: 50, occupation: person.role || '' };
    if (rest.length && other.endsWith(` ${rest.join(' ')}`)) family.push({ ...ref, relation: 'relative' });
    else friends.push({ ...ref, relation: 'friend' });
  });
  const retired = /retired/i.test(npc.role || '');
  return {
    ...profile,
    identity: { ...profile.identity, firstName, lastName: rest.join(' '), age, gender: npc.gender || profile.identity.gender, dob: '' },
    appearance: npc.appearance || profile.appearance,
    clothing: npc.clothing || profile.clothing,
    personality: npc.personality || profile.personality,
    likes: npc.likes?.length ? npc.likes : profile.likes,
    dislikes: npc.dislikes?.length ? npc.dislikes : profile.dislikes,
    skills: npc.skills?.length ? npc.skills : profile.skills,
    employment: retired ? 'retired' : 'employed',
    job: retired ? null : { ...(profile.job || {}), title: npc.role || 'Worker', workplace: npc.workplace || world.location, shift: npc.routine?.shift || 'day', satisfaction: profile.job?.satisfaction || 'finds it tolerable' },
    housing: { ...profile.housing, status: profile.housing.status === 'homeless' ? 'renting' : profile.housing.status, description: npc.home || profile.housing.description, place: npc.home || profile.housing.place, livesWith: [] },
    family,
    friends,
    relationshipStatus: family.some(f => f.relation === 'spouse') ? 'married' : family.some(f => f.relation === 'partner') ? 'in a relationship' : 'single',
    history: [{ year: world.year - age, event: `Born.` }],
    goals: profile.goals.filter(g => !/stable place|steady work|Leave the|Advance as|Repair things/.test(g)).concat(npc.drive ? [`Keep going: ${npc.drive}`] : []),
    routine: npc.routine || profile.routine,
    summary: npc.backstory || `${name} is ${age}.`,
    moment: null,
    personRecord: npc.personRecord || null
  };
}
