import { countryOf } from './countries.js';
import { seededRng } from './rng.js';

export const PERSON_VERSION = 1;
export const ADULT_AGE = 21;

const SEXUALITY = [['straight', 86], ['gay or lesbian', 5], ['bisexual', 6], ['queer', 2], ['asexual', 1]];
const ATTITUDES = ['warm', 'guarded', 'cheerful', 'wary', 'easygoing', 'stern', 'curious', 'cynical', 'earnest', 'playful', 'reserved', 'confident'];
const TEMPERS = ['slow to anger', 'quick to anger', 'patient', 'restless', 'even-tempered', 'anxious'];
const VALUES = ['family first', 'honesty', 'loyalty', 'independence', 'ambition', 'faith', 'fairness', 'hard work', 'freedom', 'security'];
const HABITS = ['early riser', 'night owl', 'always early', 'often late', 'neat', 'messy', 'smokes', 'never drinks', 'exercises daily', 'skips meals when busy', 'talks to strangers', 'keeps to themselves'];
const QUIRKS = ['hums while thinking', 'collects small souvenirs', 'never forgets a face', 'talks with their hands', 'quotes old sayings', 'checks the door twice', 'keeps a notebook', 'always carries snacks'];
const COLORS = ['blue', 'green', 'red', 'black', 'yellow', 'orange', 'purple', 'white', 'teal', 'gold'];
const SEASONS = ['spring', 'summer', 'autumn', 'winter'];

const MUSIC = (y) => y < 1500 ? ['hymns and chants', 'folk songs', 'drumming'] : y < 1900 ? ['folk ballads', 'opera', 'church music', 'fiddle tunes'] : y < 1950 ? ['jazz', 'swing', 'blues', 'big band'] : y < 1980 ? ['rock and roll', 'soul', 'folk', 'country'] : y < 2010 ? ['hip-hop', 'pop', 'rock', 'electronic', 'R&B'] : y < 2040 ? ['pop', 'hip-hop', 'indie', 'electronic', 'lo-fi'] : ['generative soundscapes', 'live synth', 'archive classics'];
const FOOD = (y) => y < 1500 ? ['fresh bread', 'stew', 'roasted meat', 'fruit'] : y < 1900 ? ['roast dinner', 'fresh bread', 'soup', 'pie'] : ['noodles', 'rice dishes', 'grilled food', 'soup', 'street food', 'home cooking'];
const DRINKS = (y) => y < 1800 ? ['ale', 'water', 'wine'] : y < 1900 ? ['tea', 'coffee', 'beer'] : ['coffee', 'tea', 'soda', 'beer', 'water'];
const PASTIMES = (y) => y < 1800 ? ['games of chance', 'storytelling', 'walking', 'music'] : y < 1950 ? ['cards', 'dancing', 'reading', 'sports'] : y < 2010 ? ['television', 'sports', 'movies', 'music', 'reading'] : y < 2040 ? ['streaming shows', 'video games', 'gym', 'hiking', 'cooking'] : ['immersive games', 'sky gardens', 'archive films', 'cycling'];

const OFFENSES = (y) => y < 1800 ? ['petty theft', 'public brawling', 'debt default', 'poaching'] : y < 1950 ? ['petty theft', 'disorderly conduct', 'public drunkenness', 'minor fraud'] : ['petty theft', 'disorderly conduct', 'DUI', 'drug possession', 'shoplifting', 'minor fraud', 'trespassing'];

function weighted(rng, entries) {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rng.next() * total;
  for (const [v, w] of entries) { r -= w; if (r < 0) return v; }
  return entries[0][0];
}

export function idScheme(year, location) {
  const country = countryOf(location);
  if (year < 1800) return { label: 'No official ID', digits: 0 };
  if (country === 'United States' && year >= 1936) return { label: 'Social Security number', digits: 9, format: 'ssn' };
  if (country === 'Canada' && year >= 1964) return { label: 'Social Insurance Number', digits: 9 };
  if (country === 'United Kingdom' && year >= 1948) return { label: 'National Insurance number', digits: 9, format: 'nino' };
  if (country === 'India' && year >= 2010) return { label: 'Aadhaar number', digits: 12 };
  if (country === 'Japan' && year >= 2016) return { label: 'My Number', digits: 12 };
  if (country === 'South Korea' && year >= 1968) return { label: 'Resident registration number', digits: 13 };
  if (year > 2040) return { label: 'Biometric civic ID', digits: 12 };
  if (year >= 1900) return { label: 'National ID number', digits: 10 };
  return { label: 'Parish or census record', digits: 6 };
}

function makeId(rng, scheme) {
  if (!scheme.digits) return null;
  let digits = '';
  for (let i = 0; i < scheme.digits; i++) digits += rng.int(i === 0 ? 1 : 0, 9);
  if (scheme.format === 'ssn') return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
  if (scheme.format === 'nino') return `QQ ${digits.slice(0, 2)} ${digits.slice(2, 4)} ${digits.slice(4, 6)} ${digits.slice(6, 8)} A`;
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

function criminalRecord(rng, person, year) {
  const age = Number(person.age) || 30;
  if (age < ADULT_AGE || year < -500) return { status: 'none', entries: [] };
  const risky = /hustle|dealer|runner|smuggl|thief|gang/i.test(`${person.role || ''} ${person.hustle || ''}`);
  const chance = risky ? 0.45 : 0.14;
  if (!rng.chance(chance)) return { status: 'none', entries: [] };
  const count = rng.chance(0.25) ? 2 : 1;
  const entries = Array.from({ length: count }, () => {
    const offenseYear = year - rng.int(1, Math.max(1, age - 18));
    const outcome = rng.pick(['fine paid', 'charges dropped', 'probation completed', 'short jail term served', 'community service completed']);
    return { year: offenseYear, offense: rng.pick(OFFENSES(year)), outcome };
  }).sort((a, b) => a.year - b.year);
  return { status: rng.chance(0.2) ? 'open case' : 'record on file', entries };
}

// Build a stable personal record. Same name, year, and place always give the same person.
export function personRecord(person, world = {}) {
  const name = String(person?.name || 'Unknown').trim();
  const year = Math.trunc(Number(world.year)) || new Date().getFullYear();
  const location = String(world.location || '').trim();
  const rng = seededRng(`person:${name.toLowerCase()}:${year}:${location.toLowerCase()}`);
  const age = Number(person?.age) || null;
  const adult = age == null || age >= ADULT_AGE;
  const scheme = idScheme(year, location);
  const likes = Array.isArray(person?.likes) && person.likes.length ? person.likes : [];
  const dislikes = Array.isArray(person?.dislikes) && person.dislikes.length ? person.dislikes : [];
  return {
    version: PERSON_VERSION,
    idLabel: scheme.label,
    idNumber: makeId(rng, scheme),
    attitude: rng.pick(ATTITUDES),
    temperament: rng.pick(TEMPERS),
    demeanor: person?.demeanor || rng.pick(['Friendly', 'Neutral', 'Reserved', 'Guarded', 'Warm']),
    sexuality: adult ? weighted(rng, SEXUALITY) : null,
    values: rng.sample(VALUES, 2),
    habits: rng.sample(HABITS, 2),
    quirk: rng.pick(QUIRKS),
    favorites: {
      food: rng.pick(FOOD(year)),
      drink: rng.pick(DRINKS(year)),
      music: rng.pick(MUSIC(year)),
      pastime: rng.pick(PASTIMES(year)),
      color: rng.pick(COLORS),
      season: rng.pick(SEASONS)
    },
    likes,
    dislikes,
    criminalRecord: adult ? criminalRecord(rng, person, year) : { status: 'none', entries: [] },
    birthday: `${rng.int(1, 12)}/${rng.int(1, 28)}`,
    hometown: person?.origin || location || 'unknown'
  };
}

// Fill a record onto an NPC without overwriting one it already has.
export function withPersonRecord(npc, world) {
  if (!npc?.name) return npc;
  const record = npc.personRecord?.version === PERSON_VERSION ? npc.personRecord : personRecord(npc, world);
  return {
    ...npc,
    personRecord: { ...record, likes: npc.likes?.length ? npc.likes : record.likes, dislikes: npc.dislikes?.length ? npc.dislikes : record.dislikes },
    demeanor: npc.demeanor || record.demeanor
  };
}

export function compactRecord(npc) {
  const r = npc?.personRecord;
  if (!r) return null;
  return {
    attitude: r.attitude,
    demeanor: r.demeanor,
    sexuality: r.sexuality || undefined,
    favorites: r.favorites,
    record: r.criminalRecord?.status
  };
}
