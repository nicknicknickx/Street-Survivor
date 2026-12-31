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

export const EVENT_POOL = [
  { id: 'bill_due', types: ['money'], weight: 2, hook: 'A bill or fee is due soon — ignoring it has a cost.', effects: { consequence: { type: 'money', amount: -25, delay_minutes: 120, description: 'Late fee hit your balance.' } }, prompts: ['Pay the bill now before fees stack', 'Ignore it and hope it goes away'] },
  { id: 'neighbor_favor', types: ['relationship'], weight: 2, hook: 'Someone you know needs a small favor today; helping or refusing will be remembered.', effects: { rapport_hint: true, memory: { kind: 'favor', note: 'They asked for help today.' } }, prompts: ['Help them with the favor', 'Refuse — you have your own problems'] },
  { id: 'job_shift', types: ['work'], weight: 2, hook: 'Work is knocking — a shift, call-in, or deadline is in play.', effects: { stat: { hunger: 2 } }, prompts: ['Call work and confirm your shift', 'Skip it and risk getting fired'] },
  { id: 'health_nudge', types: ['health'], weight: 1, hook: 'Your body is sending a signal (pain, craving, exhaustion) that demands a choice.', effects: { stat: { hunger: 3 } }, prompts: ['Rest and deal with it', 'Push through and hope it passes'] },
  { id: 'street_chance', types: ['street'], weight: 2, hook: 'The block offers an opportunity or risk — not just atmosphere, but a fork.', effects: { heat_chance: 3, heat: 1 }, prompts: ['Take the risky opportunity', 'Walk away and stay unnoticed'] },
  { id: 'family_message', types: ['family'], weight: 1, hook: 'Family or someone close reaches out with news that pulls you into their problem.', effects: { quest_seed: 'personal', memory: { kind: 'debt', note: 'Family needs you.' } }, prompts: ['Answer and get involved', 'Let it go to voicemail'] },
  { id: 'rumor', types: ['social'], weight: 2, hook: 'A rumor or tip circulates that could advance a goal if you act on it.', effects: {}, prompts: ['Follow up on the rumor', 'Ignore the gossip'] },
  { id: 'windfall', types: ['money'], weight: 1, hook: 'A small windfall or refund is possible if you notice and claim it.', effects: { money_chance: 15, money_amount: 18 }, prompts: ['Claim the money you are owed', 'Leave it — not worth the hassle'] },
  { id: 'police_presence', types: ['heat'], weight: 1, hook: 'Police or security presence is heavier — your past choices matter right now.', effects: { heat: 2 }, prompts: ['Keep your head down', 'Ask what is going on'] },
  { id: 'old_debt', types: ['relationship'], weight: 1, hook: 'Someone you owe (or who owes you) surfaces with expectations.', effects: { memory: { kind: 'debt', note: 'Outstanding debt on the table.' } }, prompts: ['Settle the debt now', 'Stall and buy time'] }
];

export function pickLifeEventHook(ctx = {}) {
  const {
    year = 2026,
    hour = 12,
    location = '',
    stats = {},
    questCount = 0,
    lastHookId = '',
    gameTimeIso = '',
    forcePick = false,
    rng = null
  } = ctx;

  const seed = hashSeed([year, hour, location.slice(0, 40), gameTimeIso.slice(0, 16), questCount]);
  const rand = rng || mulberry32(seed);
  if (!forcePick && rand() > 0.42) return null;

  let pool = [...EVENT_POOL];
  if ((stats.heat || 0) > 35) pool = pool.filter(e => e.types.includes('heat') || e.types.includes('street'));
  if ((stats.money || 0) < 30) pool = pool.filter(e => e.types.includes('money') || e.types.includes('work'));
  if (hour >= 23 || hour < 6) pool = pool.filter(e => !e.types.includes('work') || e.id === 'job_shift');
  if (!pool.length) pool = [...EVENT_POOL];
  if (!pool.length) return null;

  const total = pool.reduce((s, e) => s + (e.weight || 1), 0) || pool.length;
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
  return { id: pick.id, hook: pick.hook, effects: pick.effects || {}, prompts: pick.prompts || [] };
}

export function hookRequiresPlayerChoice(hook) {
  return (hook?.prompts || []).length >= 2;
}

/** Presentation only — no stats until the player picks a prompt. */
export function presentLifeEventHook(hook) {
  if (!hook) return { prompts: [], livingText: '', memory: null };
  return {
    prompts: hook.prompts || [],
    livingText: hook.hook || '',
    memory: null
  };
}

export function matchLifeEventPromptChoice(command, stagedHook) {
  if (!stagedHook?.prompts?.length) return -1;
  const raw = String(command || '').trim();
  const cmd = raw.toLowerCase();
  if (!cmd) return -1;
  return stagedHook.prompts.findIndex((p) => {
    const prompt = String(p).trim();
    const pl = prompt.toLowerCase();
    if (!pl) return false;
    if (cmd === pl) return true;
    if (raw.length >= 12 && cmd.includes(pl)) return true;
    if (raw.length >= 12 && pl.includes(cmd)) return true;
    return false;
  });
}

export function playerChoseLifeEventPrompt(command, stagedHook) {
  return matchLifeEventPromptChoice(command, stagedHook) >= 0;
}

/** Per-prompt mechanical outcome (index 0 = first chip, usually the proactive option). */
export function effectsForLifeEventChoice(hook, promptIndex) {
  const id = hook?.id;
  const base = hook?.effects || {};
  const pick = Number(promptIndex);
  if (!Number.isFinite(pick) || pick < 0) return { ...base };
  const branches = {
    bill_due: [
      { money: -25 },
      { consequence: base.consequence }
    ],
    neighbor_favor: [
      { memory: { kind: 'favor', note: 'Helped when they asked.' } },
      { memory: { kind: 'refusal', note: 'Refused the favor.' } }
    ],
    job_shift: [
      { stat: { hunger: 2 } },
      { heat: 4 }
    ],
    health_nudge: [
      { stat: { hunger: 1 } },
      { stat: { hunger: 5 }, heat: 1 }
    ],
    street_chance: [
      { heat_chance: base.heat_chance, heat: base.heat },
      {}
    ],
    family_message: [
      { quest_seed: 'personal', memory: base.memory },
      {}
    ],
    rumor: [
      { quest_seed: 'social' },
      {}
    ],
    windfall: [
      { money_chance: base.money_chance, money_amount: base.money_amount },
      {}
    ],
    police_presence: [
      {},
      { heat: base.heat || 2 }
    ],
    old_debt: [
      { memory: { kind: 'debt', note: 'Paid toward the debt.' } },
      { memory: { kind: 'debt', note: 'Stalled on the debt.' } }
    ]
  };
  const list = branches[id];
  if (!list || pick >= list.length) return pick === 0 ? { ...base } : {};
  return list[pick] || {};
}

export function normalizeStagedLifeEvent(hook) {
  if (!hook?.id) return null;
  return {
    id: hook.id,
    hook: hook.hook || '',
    effects: hook.effects || {},
    prompts: hook.prompts || []
  };
}

export function resolveLifeEventMemoryNpc(hook, ctx = {}) {
  const mem = hook?.effects?.memory;
  if (!mem) return null;
  if (mem.npcName) return String(mem.npcName).trim();
  const fromCtx = ctx.npcName || ctx.conversationParticipant || ctx.questGiver;
  if (fromCtx) return String(fromCtx).trim();
  const updates = ctx.npcUpdates || [];
  const related = updates.find(n => n?.name && (mem.note || '').toLowerCase().includes(String(n.name).split(' ')[0].toLowerCase()));
  if (related?.name) return related.name;
  return null;
}

export function applyStructuredEventEffects(state = {}, hook, opts = {}) {
  if (!hook?.effects) {
    return { state, consequences: [], statsDelta: {}, prompts: [], memory: null, livingText: '' };
  }
  const effects = hook.effects;
  const next = { ...state };
  const consequences = [...(state.consequences || [])];
  const statsDelta = {};
  const seed = hashSeed([hook.id, opts.gameTimeIso || '', 'fx']);
  const rand = opts.rng || mulberry32(seed);

  if (effects.consequence) {
    const c = effects.consequence;
    const baseMs = opts.nowMs != null ? opts.nowMs : Date.now();
    const triggerAt = new Date(baseMs + (c.delay_minutes || 60) * 60000).toISOString();
    consequences.push({
      id: `ev_${hook.id}_${baseMs}`,
      type: c.type || 'other',
      amount: c.amount,
      description: c.description || hook.hook,
      triggerAt,
      resolved: false
    });
    statsDelta.pending = c.description;
  }
  if (effects.stat) {
    Object.entries(effects.stat).forEach(([k, v]) => {
      statsDelta[k] = (statsDelta[k] || 0) + Number(v);
    });
  }
  if (effects.heat) statsDelta.heat = (statsDelta.heat || 0) + effects.heat;
  if (effects.heat_chance && rand() * 100 < effects.heat_chance) {
    statsDelta.heat = (statsDelta.heat || 0) + 2;
  }
  if (effects.money_chance && rand() * 100 < effects.money_chance) {
    const amt = effects.money_amount || 8 + Math.floor(rand() * 20);
    statsDelta.money = (statsDelta.money || 0) + amt;
  }
  if (effects.money) {
    statsDelta.money = (statsDelta.money || 0) + Number(effects.money);
  }

  next.consequences = consequences;
  const outPrompts = opts.omitChoicePrompts ? [] : (hook.prompts || []);
  return {
    state: next,
    consequences,
    statsDelta,
    prompts: outPrompts,
    memory: effects.memory || null,
    livingText: hook.hook
  };
}

export function applyLifeEventHook(hook, state, gameTimeIso, nowMs, choiceIndex = null) {
  const useChoice = choiceIndex != null && hookRequiresPlayerChoice(hook);
  const effects = useChoice ? effectsForLifeEventChoice(hook, choiceIndex) : (hook?.effects || {});
  const hookForFx = { ...hook, effects };
  return applyStructuredEventEffects(state, hookForFx, {
    gameTimeIso,
    nowMs,
    omitChoicePrompts: useChoice,
    rng: mulberry32(hashSeed([hook.id, gameTimeIso, String(choiceIndex ?? ''), 'land']))
  });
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