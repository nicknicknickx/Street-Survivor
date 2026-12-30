import { institutionsFor, gmInstitutionsContext, INSTITUTIONS_VERSION } from './institutions.js';
import { withPersonRecord, compactRecord, PERSON_VERSION } from './person.js';

let live = { year: new Date().getFullYear(), location: '' };

export function rememberWorld(world = {}) {
  const year = Math.trunc(Number(world.year));
  live = {
    year: Number.isFinite(year) ? year : live.year,
    location: String(world.location || live.location || '').trim()
  };
  return live;
}

export function liveWorld() {
  return live;
}

export function worldFromState({ gameTime, worldSettings, charData, location } = {}) {
  const year = gameTime ? new Date(gameTime).getFullYear()
    : Math.trunc(Number(worldSettings?.year || charData?.lifeProfile?.world?.year || charData?.year));
  const place = worldSettings?.startingLocation
    || charData?.lifeProfile?.world?.location
    || live.location
    || charData?.location
    || location
    || '';
  return rememberWorld({ year: Number.isFinite(year) ? year : live.year, location: place });
}

export function enrichNpc(npc, world = live) {
  if (!npc?.name) return npc;
  return withPersonRecord(npc, world);
}

export function enrichChar(charData, world = live) {
  if (!charData) return charData;
  const name = `${charData.firstName || ''} ${charData.lastName || ''}`.trim();
  if (!name) return charData;
  const filled = withPersonRecord({
    name,
    age: charData.age || charData.lifeProfile?.identity?.age,
    likes: charData.likes || charData.lifeProfile?.likes,
    dislikes: charData.dislikes || charData.lifeProfile?.dislikes,
    demeanor: charData.demeanor,
    origin: charData.lifeProfile?.identity?.birthplace || charData.home,
    role: charData.occupation || charData.backgroundId,
    hustle: charData.lifeProfile?.hustle?.activity,
    personRecord: charData.personRecord?.version === PERSON_VERSION ? charData.personRecord : null
  }, world);
  const record = { ...filled.personRecord };
  const dob = String(charData.dob || charData.lifeProfile?.identity?.dob || '');
  const born = dob.match(/^(\d{1,2})\/(\d{1,2})/);
  if (born) record.birthday = `${Number(born[1])}/${Number(born[2])}`;
  return {
    ...charData,
    personRecord: record,
    demeanor: charData.demeanor || record.demeanor,
    idLabel: record.idLabel,
    ssn: record.idNumber || ''
  };
}

export function enrichCast(npcs, world = live) {
  return (npcs || []).map(n => enrichNpc(n, world));
}

export function civicFor(world = live, stored) {
  if (stored?.version === INSTITUTIONS_VERSION && stored.year === world.year && stored.location === world.location) return stored;
  return institutionsFor(world);
}

export function gmCivicContext(world = live) {
  return gmInstitutionsContext(institutionsFor(world));
}

export function gmPersonContext(charData, npcs = []) {
  const self = charData?.personRecord;
  const player = self ? {
    attitude: self.attitude,
    temperament: self.temperament,
    demeanor: self.demeanor,
    sexuality: self.sexuality || undefined,
    values: self.values,
    habits: self.habits,
    quirk: self.quirk,
    favorites: self.favorites,
    likes: charData.likes || self.likes,
    dislikes: charData.dislikes || self.dislikes,
    criminalRecord: self.criminalRecord?.status,
    identity: self.idLabel
  } : null;
  const people = (npcs || []).filter(n => n?.personRecord).slice(0, 8).map(n => ({
    name: n.name,
    ...compactRecord(n),
    likes: n.likes,
    dislikes: n.dislikes
  }));
  if (!player && !people.length) return '';
  return `PEOPLE: Every named person is a specific adult. Keep their attitude, habits, favorites, likes, and history consistent. Identity numbers stay private unless the scene requires them.\nPLAYER_PERSON=${JSON.stringify(player)}\nNEARBY_PEOPLE=${JSON.stringify(people)}`;
}
