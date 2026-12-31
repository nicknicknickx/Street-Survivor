/**
 * Person-name checks. Objects, loot, businesses, and places are never people.
 */
export const CITY_DISTRICTS = [
  'Warehouse District', 'Lower East', 'Canal Row', 'Dockyards', 'Upper Grid',
  'Midtown Strip', 'Ironmarket', 'Night Bazaar', 'Transit Hub', 'Old Port'
];

const EXTRA_PLACE_LABELS = [
  'Future Vegas', 'Dead Zones', 'City Limits'
];

const PLACE_WORDS = /\b(district|limits|row|dock|grid|market|hub|port|alley|street|ave|blvd|warehouse|canal|midtown|upper|lower|old|vegas|zone|zones|sector|catwalk|catwalks|ironmarket|bazaar|transit|east|west|north|south|downtown|uptown|outskirts|block|blocks|plaza|square|park|bridge|terminal|chatter|feed|scanner|network|area|areas|city|cities|town|village|future|past|present)\b/i;

const LOOT_AND_GEAR = [
  'Crumpled Five', 'Bent Cigarette', 'Transit Card (Low)', 'Rusty Screwdriver', 'Painkillers (2)',
  'Energy Drink', 'Burner SIM', 'House Key (Unknown)', 'Copper Coin', 'Bent Nail', 'Crust of Bread',
  'Payphone Quarter', 'Bus Token', 'Cardboard Sign', 'Dirty Blanket', 'Android Phone', 'Backpack',
  'Burner Phone', 'NA Chip', 'Bus Pass', 'Work Badge', 'Wallet', 'Car Keys', 'Sedan', 'iPhone',
  'MacBook', 'Student ID', 'Apartment Keys', 'Bar Keys', 'Knife', 'Rolex', 'SUV Keys', 'SUV',
  'Security Badge', 'Tactical Flashlight', 'Cash Bundle', 'Stash Key', 'Hospital Badge', 'Med Kit',
  'Camera', 'Work Apron', 'Clinic Badge', 'Cab Keys', 'Door Key', 'Horse', 'Scrap Beacon',
  'Thermal Wrap', 'Telegraph Key', 'Rotary Phone Access', 'Brick Phone', 'Car Phone', 'Pager',
  'Nokia 5110', 'Motorola StarTAC', 'Flip Phone', 'Nokia 3310', 'BlackBerry', 'Pixel Phone',
  'AR Link', 'Holo Phone', 'Neural Band', 'Neural Implant', 'Holo Deck', 'Post-Bio Link',
  'Terminal Access', 'Desktop PC', 'Workstation', 'Laptop', 'Chromebook', 'Holo Terminal',
  'Neural Deck', 'AR Workstation', 'Feature Phone', 'Notebook', 'Messenger Contact'
];

const BUSINESS_NAMES = [
  'Neon Spoon', 'Grease & Glory', 'All-Night Plate', 'Canal Café', 'Iron Pawn', 'Second Chance Goods',
  'Grid Pawn', 'Dockside Collateral', 'Afterhours Clinic', 'Bay Med Walk-In', 'Quiet Stitch',
  'Lower East Care', 'Static Bar', 'Blackout Room', 'Wire & Whiskey', 'The Relay', 'Torque Alley',
  'Nightshift Motors', 'Bay Patch Garage', 'Underpass Auto', '24 Mart', 'Grid Grocers',
  'Canal Convenience', 'QuickStop 9'
];

const WORKPLACES = [
  'Bay Med Walk-In', 'Neon Spoon', 'Dockyards', 'Transit Hub', 'Torque Alley', 'Iron Pawn',
  'Second Chance Goods'
];

const ERA_ITEMS = [
  'Flint Scraper', 'Woven Pouch', 'Dried Meat', 'Water Gourd', 'Coin Pouch', 'Clay Water Flask',
  'Flatbread', 'Bronze Comb', 'Coin Purse', 'Bread Loaf', 'Water Skin', 'Iron Spoon', 'Pocket Comb',
  'Bread Roll', 'Handkerchief', 'Pocket Watch', 'Sandwich', 'House Key', 'Pack of Gum', 'Wristwatch',
  'Granola Snack', 'Water Bottle', 'Earbuds', 'ID Band', 'Water Flask', 'Nutrient Pack', 'Home Pass',
  'Identity Token', 'Water Cell', 'Ration Pack', 'Access Charm'
];

const OBJECT_NOUNS = new Set([
  'cigarette', 'cigarettes', 'nail', 'nails', 'screwdriver', 'coin', 'coins', 'token', 'tokens',
  'drink', 'drinks', 'bread', 'quarter', 'card', 'cards', 'sim', 'key', 'keys', 'blanket',
  'backpack', 'badge', 'badges', 'wallet', 'knife', 'flashlight', 'apron', 'scraper', 'pouch',
  'gourd', 'flask', 'flasks', 'comb', 'loaf', 'skin', 'spoon', 'handkerchief', 'watch',
  'sandwich', 'gum', 'wristwatch', 'bottle', 'snack', 'earbuds', 'band', 'pack', 'pass',
  'charm', 'cell', 'meat', 'phone', 'pager', 'laptop', 'sedan', 'suv', 'camera', 'sign',
  'chip', 'bundle', 'kit', 'notebook', 'macbook', 'rolex', 'horse', 'wrap', 'beacon'
]);

const OBJECT_DESCRIPTORS = new Set([
  'bent', 'rusty', 'crumpled', 'crust', 'copper', 'bus', 'energy', 'payphone', 'transit',
  'house', 'burner', 'dirty', 'cardboard', 'work', 'car', 'apartment', 'tactical', 'hospital',
  'security', 'stash', 'cash', 'pocket', 'water', 'granola', 'identity', 'nutrient', 'home',
  'access', 'flint', 'woven', 'dried', 'clay', 'bronze', 'iron', 'coin', 'bread', 'student',
  'clinic', 'cab', 'door', 'android', 'pixel', 'flip', 'brick', 'car', 'holo', 'neural',
  'scrap', 'thermal', 'ration', 'id', 'na'
]);

const normalizeName = (name) => String(name || '')
  .trim()
  .toLowerCase()
  .replace(/[’‘`]/g, "'")
  .replace(/\s+/g, ' ');

const stripDecorations = (name) => normalizeName(name)
  .replace(/\s*\([^)]*\)\s*/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const KNOWN_NON_PERSON = new Set();

function rememberNonPerson(name) {
  const raw = normalizeName(name);
  if (!raw) return;
  KNOWN_NON_PERSON.add(raw);
  const stripped = stripDecorations(name);
  if (stripped) KNOWN_NON_PERSON.add(stripped);
}

[
  ...CITY_DISTRICTS,
  ...EXTRA_PLACE_LABELS,
  ...LOOT_AND_GEAR,
  ...BUSINESS_NAMES,
  ...WORKPLACES,
  ...ERA_ITEMS
].forEach(rememberNonPerson);

export function isKnownNonPersonName(name) {
  const raw = normalizeName(name);
  if (!raw) return false;
  if (KNOWN_NON_PERSON.has(raw)) return true;
  const stripped = stripDecorations(name);
  return !!(stripped && KNOWN_NON_PERSON.has(stripped));
}

export function looksLikeObjectPhrase(name) {
  const words = stripDecorations(name).split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;
  const last = words[words.length - 1];
  if (!OBJECT_NOUNS.has(last)) return false;
  if (words.some(w => OBJECT_DESCRIPTORS.has(w))) return true;
  if (words.every(w => OBJECT_NOUNS.has(w) || OBJECT_DESCRIPTORS.has(w) || w === 'of' || w === 'a' || w === 'the')) {
    return true;
  }
  return false;
}

export function isFakePersonName(name) {
  if (!name || typeof name !== 'string') return false;
  const n = name.trim();
  if (!n) return false;
  return isKnownNonPersonName(n) || looksLikeObjectPhrase(n);
}

export function looksLikePlaceName(name) {
  const n = String(name || '').trim();
  if (!n) return false;
  const lower = n.toLowerCase();
  const words = lower.split(/\s+/);
  if (CITY_DISTRICTS.some(d => lower === d.toLowerCase() || lower.includes(d.toLowerCase()))) return true;
  // First+last names stay people even when the surname is a place word ("Cassian Park").
  if (words.length < 2 && PLACE_WORDS.test(n)) return true;
  if (words.length >= 2 && PLACE_WORDS.test(words[0])) return true;
  if (/^(gang|syndicate|handler|chatter|zones?|dead|future|vegas|sector|area|district|market|hub|port|row|grid)$/i.test(words[words.length - 1]) && words.length < 3) return true;
  return false;
}

export function isNonPersonLabel(name) {
  return isFakePersonName(name);
}

export function isRealPersonName(name) {
  if (!name || typeof name !== 'string') return false;
  const n = name.trim();
  if (n.length < 2 || n.length > 40) return false;
  if (isNonPersonLabel(n) || looksLikePlaceName(n)) return false;
  if (!/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*$/.test(n)) return false;
  const words = n.toLowerCase().split(/\s+/);
  if (/^(the|a|an|with|from|near|at|in|on|and|or|but|for|to|of)$/i.test(words[0])) return false;
  if (words.length === 1 && n.length < 4) return false;
  return true;
}

export function extractNamesFromText(text, excludeNames = []) {
  if (!text) return [];
  const exclude = new Set(excludeNames.map(n => String(n).toLowerCase()));
  const found = new Set();
  const patterns = [
    /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)\b/g,
    /(?:named|called|meet|meets|met|with|to)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/g
  ];
  patterns.forEach(re => {
    let m;
    const r = new RegExp(re.source, re.flags);
    while ((m = r.exec(text)) !== null) {
      const name = m[1].trim();
      if (name.length < 3 || name.length > 40) continue;
      if (/^(The|A|An|You|Your|Player|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Street|City|Police|Officer)$/i.test(name.split(' ')[0])) continue;
      if (exclude.has(name.toLowerCase())) continue;
      if (!isRealPersonName(name)) continue;
      found.add(name);
    }
  });
  return Array.from(found).slice(0, 8);
}

export function filterPersonNpcs(npcs) {
  return (npcs || []).filter(n => n?.name && !isNonPersonLabel(n.name)).map(n => ({
    ...n,
    network: Array.isArray(n.network) ? n.network.filter(nm => !isNonPersonLabel(String(nm || ''))) : n.network
  }));
}

function contactLabel(entry) {
  if (!entry) return '';
  if (typeof entry === 'string') return entry.trim();
  return String(entry.name || entry.contact || '').trim();
}

export function isPersonContactName(name) {
  const n = String(name || '').trim();
  if (!n) return false;
  if (/^[\d\s\-()+.*#]+$/.test(n) && n.replace(/\D/g, '').length >= 2) return true;
  return !isNonPersonLabel(n);
}

function keepPhoneLabel(name) {
  return isPersonContactName(name);
}

export function sanitizePhonePeople(phone) {
  if (!phone || typeof phone !== 'object') return phone;
  const next = { ...phone };
  if (Array.isArray(phone.contacts)) next.contacts = phone.contacts.filter(c => keepPhoneLabel(contactLabel(c)));
  if (Array.isArray(phone.contactBook)) next.contactBook = phone.contactBook.filter(c => keepPhoneLabel(contactLabel(c)));
  if (phone.messages && typeof phone.messages === 'object') {
    next.messages = {};
    Object.entries(phone.messages).forEach(([name, thread]) => {
      if (keepPhoneLabel(name)) next.messages[name] = thread;
    });
  }
  if (Array.isArray(phone.callLogs)) {
    next.callLogs = phone.callLogs.filter(c => keepPhoneLabel(c?.caller || c?.target || c?.name));
  }
  if (Array.isArray(phone.voicemails)) {
    next.voicemails = phone.voicemails.filter(v => keepPhoneLabel(v?.caller || v?.name));
  }
  if (phone.incomingCall && !keepPhoneLabel(phone.incomingCall.caller || phone.incomingCall.name)) {
    next.incomingCall = null;
  }
  if (phone.activeCall && !keepPhoneLabel(phone.activeCall.with || phone.activeCall.name)) {
    next.activeCall = null;
  }
  return next;
}

export function entityPersonName(ent) {
  return `${ent?.charData?.firstName || ''} ${ent?.charData?.lastName || ''}`.trim();
}

export function isNpcShell(id, ent) {
  return !!(ent?.charData?.isNpc || ent?.charData?.sourceNpc || String(id || '').startsWith('npc_'));
}

export function sanitizeEntityPeople(ent) {
  if (!ent || typeof ent !== 'object') return ent;
  return {
    ...ent,
    npcs: filterPersonNpcs(ent.npcs),
    phoneData: sanitizePhonePeople(ent.phoneData)
  };
}

export function sanitizeEntitiesMap(entities, activeEntityId = null) {
  const source = entities && typeof entities === 'object' ? entities : {};
  const next = {};
  Object.entries(source).forEach(([id, ent]) => {
    const name = entityPersonName(ent);
    if (isNpcShell(id, ent) && name && isNonPersonLabel(name)) return;
    next[id] = sanitizeEntityPeople(ent);
  });
  if (!Object.keys(next).length) {
    Object.entries(source).forEach(([id, ent]) => {
      next[id] = sanitizeEntityPeople(ent);
    });
  }
  let nextActive = activeEntityId && next[activeEntityId] ? activeEntityId : null;
  if (!nextActive) {
    nextActive = Object.keys(next).find(id => {
      const name = entityPersonName(next[id]);
      return name && !isNonPersonLabel(name);
    }) || Object.keys(next)[0] || null;
  }
  return { entities: next, activeEntityId: nextActive };
}
