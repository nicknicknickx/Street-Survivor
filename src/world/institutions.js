import { countryOf, LEADERS_2026, usPresident } from './countries.js';

export const INSTITUTIONS_VERSION = 1;

function governmentFor(year, country) {
  if (year < -500) return { system: 'tribal councils and chiefdoms', office: 'chief or council of elders' };
  if (year < 500) return { system: country ? `the ruling power of the era in ${country}` : 'city-states and early empires', office: 'king, governor, or ruling council' };
  if (year < 1500) return { system: 'monarchy and feudal rule', office: 'monarch and local lord' };
  if (year < 1800) return { system: 'monarchy with growing state bureaucracy', office: 'monarch and royal officials' };
  if (year < 1950) return { system: 'nation-state, increasingly constitutional', office: 'head of state and elected or appointed ministers' };
  return { system: 'modern nation-state', office: 'head of state or government' };
}

function leaderFor(year, country) {
  if (year > 2026) {
    const base = country && LEADERS_2026[country];
    const title = base?.title || governmentFor(year, country).office;
    const horizon = year < 2060 ? 'within a generation of 2026' : year < 2200 ? 'in the next two centuries' : 'centuries from now';
    return {
      title,
      name: `a successor chosen under the ${base?.system || 'prevailing'} system`,
      factual: false,
      note: `Predicted ${horizon}. Real leaders after 2026 are unknown, so the office is described instead of inventing a name.`
    };
  }
  if (country === 'United States') {
    const name = usPresident(year);
    if (name) return { title: 'President', name, factual: true };
    if (year >= 1776) return { title: 'Continental Congress', name: 'the wartime congress', factual: true };
  }
  if (country && year >= 2015 && LEADERS_2026[country]) {
    const l = LEADERS_2026[country];
    if (/^the sitting/.test(l.name)) return { title: l.title, name: 'the sitting officeholder', factual: false, note: 'The exact officeholder depends on the date.' };
    return { title: l.title, name: l.name, factual: year >= 2024, note: year < 2024 ? 'Current officeholder; earlier officeholders in this decade are not listed.' : undefined };
  }
  const gov = governmentFor(year, country);
  return { title: gov.office, name: 'the officeholder of the time', factual: false, note: 'Named leaders for this place and year are left to the game master, who is told to use real history.' };
}

function policeFor(year, country) {
  if (year < 1700) return { name: year < 500 ? 'city watch and soldiers' : 'sheriffs, constables, and the watch', armed: true, note: 'No professional police force yet.' };
  if (year < 1830) return { name: 'watchmen and constables', armed: false, note: 'Organized police forces are only beginning.' };
  if (country === 'United States') return { name: 'city police department, county sheriff, and state police', armed: true };
  if (country === 'United Kingdom') return { name: 'the local constabulary', armed: false };
  if (country === 'Japan') return { name: 'the prefectural police and neighborhood koban', armed: true };
  return { name: country ? `the national and local police of ${country}` : 'the local police', armed: true };
}

function militaryFor(year, country) {
  if (year < 1500) return { name: 'levies, household guards, and hired soldiers', conscription: true };
  if (year < 1800) return { name: 'standing royal armies and navies', conscription: false };
  const conscript = ['South Korea', 'Israel', 'Norway', 'Sweden', 'Russia', 'Ukraine', 'Brazil', 'Mexico', 'Turkey', 'Egypt', 'Singapore'].includes(country);
  return { name: country ? `the armed forces of ${country}` : 'the national armed forces', conscription: conscript };
}

function lawsFor(year, country) {
  const laws = [];
  const add = (topic, rule, since) => laws.push({ topic, rule, since });
  if (year < 1800) {
    add('violence', 'Assault and killing are punished by local authority, often harshly.', null);
    add('theft', 'Theft can bring fines, corporal punishment, or worse.', null);
    add('property', 'Land and goods are held by custom, title, or the local lord.', null);
  } else {
    add('violence', 'Assault, robbery, and homicide are crimes prosecuted by the state.', null);
    add('theft', 'Theft and fraud are crimes; penalties rise with the value taken.', null);
    add('weapons', year < 1900 ? 'Carrying weapons is lightly regulated in most places.' : 'Firearms are regulated; rules vary widely by country and region.', null);
  }
  if (year >= 1900) {
    const driveAge = country === 'United States' ? 16 : 18;
    add('driving', year >= 1903 ? `Driving requires a license, generally from about age ${driveAge}, and traffic laws are enforced.` : 'Early motor vehicles face new registration rules.', 1903);
  }
  if (year >= 1800) add('alcohol', year >= 1984 && country === 'United States' ? 'Drinking age is 21.' : year < 1920 ? 'Alcohol is legal with local licensing.' : 'Alcohol sales are licensed and age-limited.', null);
  if (country === 'United States' && year >= 1920 && year < 1933) add('alcohol', 'Prohibition: manufacture and sale of alcohol are banned nationwide.', 1920);
  if (year >= 1900) {
    if (country === 'United States') add('drugs', year >= 1971 ? 'Federal controlled-substance law bans most recreational drugs; cannabis rules vary by state.' : 'Federal drug controls are expanding.', 1914);
    else add('drugs', 'Recreational drugs are generally illegal, with penalties that vary by country.', null);
  }
  if (year >= 1850) add('taxes', 'Income, sales, or property taxes are assessed and enforced.', null);
  if (year >= 1900) add('work', year >= 1938 && country === 'United States' ? 'Minimum wage, overtime, and child-labor limits apply.' : 'Labor protections exist and are expanding.', null);
  if (year >= 1960) add('civil rights', 'Discrimination by race, sex, or religion is increasingly prohibited.', null);
  if (year >= 2016) add('privacy', country && /Germany|France|Spain|Italy|Netherlands|Ireland|Poland|Sweden|Portugal|Greece/.test(country) && year >= 2018 ? 'The GDPR governs personal data.' : 'Data protection and surveillance laws are expanding.', null);
  if (year > 2026) add('future', 'Predicted: biometric identity, AI oversight rules, and climate restrictions are likely.', year);
  return laws;
}

function economyFor(year, country) {
  const currency = year < -600 ? 'barter and weighed metal' : year < 1500 ? 'coin' : year < 1971 ? 'banknotes and coin' : 'banknotes, cards, and electronic payments';
  const events = [];
  if (year >= 1929 && year <= 1939) events.push('the Great Depression');
  if (year >= 1939 && year <= 1945) events.push('wartime rationing and mobilization');
  if (year >= 1973 && year <= 1982) events.push('oil shocks and high inflation');
  if (year === 2008 || year === 2009) events.push('the global financial crisis');
  if (year === 2020 || year === 2021) events.push('the COVID-19 pandemic');
  if (year > 2026) events.push('predicted climate and automation pressures');
  return { currency, conditions: events.length ? events.join(', ') : 'ordinary conditions for the era' };
}

export function institutionsFor({ year, location }) {
  const y = Math.trunc(Number(year)) || new Date().getFullYear();
  const place = String(location || '').trim();
  const country = countryOf(place);
  const gov = governmentFor(y, country);
  return {
    version: INSTITUTIONS_VERSION,
    year: y,
    location: place,
    country: country || 'unspecified',
    government: { system: country && y >= 2015 && LEADERS_2026[country] ? LEADERS_2026[country].system : gov.system, leader: leaderFor(y, country) },
    police: policeFor(y, country),
    military: militaryFor(y, country),
    laws: lawsFor(y, country),
    economy: economyFor(y, country),
    predicted: y > 2026
  };
}

export function gmInstitutionsContext(inst) {
  if (!inst) return '';
  const laws = inst.laws.map(l => `${l.topic}: ${l.rule}`).join(' | ');
  return `INSTITUTIONS: ${inst.location || 'unknown place'}, ${inst.year}${inst.country !== 'unspecified' ? `, ${inst.country}` : ''}. ` +
    `Government: ${inst.government.system}; ${inst.government.leader.title}: ${inst.government.leader.name}${inst.government.leader.note ? ` (${inst.government.leader.note})` : ''}. ` +
    `Police: ${inst.police.name}. Military: ${inst.military.name}${inst.military.conscription ? ', with conscription' : ''}. ` +
    `Laws: ${laws}. Economy: ${inst.economy.currency}; ${inst.economy.conditions}. ` +
    (inst.predicted ? 'This is a predicted future; keep it consistent. ' : 'Use real history for this year and place; do not invent false leaders. ') +
    'Police, courts, officials, and soldiers act within these institutions.';
}
