/**
 * Life-sim event hooks and lightweight consequence application (testable).
 */

function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(parts) {
  const s = parts.join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const EVENT_POOL = [
  { id: 'bill_due', types: ['money'], weight: 2, hook: 'A bill or fee is due soon — ignoring it has a cost.', effects: { consequence: { type: 'money', amount: -25, delay_minutes: 120, description: 'Late fee hit your balance.' } } },
  { id: 'neighbor_favor', types: ['relationship'], weight: 2, hook: 'Someone you know needs a small favor today; helping or refusing will be remembered.', effects: { rapport_hint: true } },
  { id: 'job_shift', types: ['work'], weight: 2, hook: 'Work is knocking — a shift, call-in, or deadline is in play.', effects: {} },
  { id: 'health_nudge', types: ['health'], weight: 1, hook: 'Your body is sending a signal (pain, craving, exhaustion) that demands a choice.', effects: { stat: { hunger: 3 } } },
  { id: 'street_chance', types: ['street'], weight: 2, hook: 'The block offers an opportunity or risk — not just atmosphere, but a fork.', effects: { heat_chance: 3 } },
  { id: 'family_message', types: ['family'], weight: 1, hook: 'Family or someone close reaches out with news that pulls you into their problem.', effects: { quest_seed: 'personal' } },
  { id: 'rumor', types: ['social'], weight: 2, hook: 'A rumor or tip circulates that could advance a goal if you act on it.', effects: {} },
  { id: 'windfall', types: ['money'], weight: 1, hook: 'A small windfall or refund is possible if you notice and claim it.', effects: { money_chance: 15 } },
  { id: 'police_presence', types: ['heat'], weight: 1, hook: 'Police or security presence is heavier — your past choices matter right now.', effects: { heat: 2 } },
  { id: 'old_debt', types: ['relationship'], weight: 1, hook: 'Someone you owe (or who owes you) surfaces with expectations.', effects: { rapport_hint: true } }
];

export function pickLifeEventHook(ctx = {}) {
  const {
    year = 2026,
    hour = 12,
    location = '',
    stats = {},
    questCount = 0,
    lastHookId = '',
    gameTimeIso = ''
  } = ctx;

  const seed = hashSeed([year, hour, location.slice(0, 40), gameTimeIso.slice(0, 16), questCount]);
  const rand = mulberry32(seed);
  if (rand() > 0.42) return null;

  let pool = [...EVENT_POOL];
  if ((stats.heat || 0) > 35) pool = pool.filter(e => e.types.includes('heat') || e.types.includes('street'));
  if ((stats.money || 0) < 30) pool = pool.filter(e => e.types.includes('money') || e.types.includes('work'));
  if (hour >= 23 || hour < 6) pool = pool.filter(e => !e.types.includes('work') || e.id === 'job_shift');

  const total = pool.reduce((s, e) => s + e.weight, 0);
  let roll = rand() * total;
  let pick = pool[0];
  for (const e of pool) {
    roll -= e.weight;
    if (roll <= 0) {
      pick = e;
      break;
    }
  }
  if (pick.id === lastHookId && pool.length > 1) {
    pick = pool.find(e => e.id !== lastHookId) || pick;
  }
  return { id: pick.id, hook: pick.hook, effects: pick.effects || {} };
}

export function applyStructuredEventEffects(state = {}, hook) {
  if (!hook?.effects) return { state, consequences: [], statsDelta: {} };
  const effects = hook.effects;
  const next = { ...state };
  const consequences = [...(state.consequences || [])];
  const statsDelta = {};

  if (effects.consequence) {
    const c = effects.consequence;
    const triggerAt = new Date(Date.now() + (c.delay_minutes || 60) * 60000).toISOString();
    consequences.push({
      id: `ev_${hook.id}_${Date.now()}`,
      type: c.type || 'other',
      amount: c.amount,
      description: c.description || hook.hook,
      triggerAt,
      resolved: false
    });
  }
  if (effects.stat) {
    Object.entries(effects.stat).forEach(([k, v]) => {
      statsDelta[k] = (statsDelta[k] || 0) + Number(v);
    });
  }
  if (effects.heat) statsDelta.heat = (statsDelta.heat || 0) + effects.heat;
  if (effects.heat_chance && Math.random() * 100 < effects.heat_chance) {
    statsDelta.heat = (statsDelta.heat || 0) + 2;
  }
  if (effects.money_chance && Math.random() * 100 < effects.money_chance) {
    statsDelta.money = (statsDelta.money || 0) + 8 + Math.floor(Math.random() * 20);
  }

  next.consequences = consequences;
  return { state: next, consequences, statsDelta };
}

export function filterActionPrompts(prompts, { inConversation = false } = {}) {
  return (prompts || [])
    .map(p => String(p).trim())
    .filter(Boolean)
    .filter(p => {
      if (/^(you smell|you see|you hear|the air smells|shadows lengthen)/i.test(p)) return false;
      if (!inConversation && /^(look around|wait|check pockets)$/i.test(p)) return false;
      return true;
    })
    .slice(0, 6);
}