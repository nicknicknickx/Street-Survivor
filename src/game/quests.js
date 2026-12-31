/**
 * Quest normalization, save migration, GM merge, and idempotent payouts.
 */

const QUEST_STATUSES = new Set(['active', 'completed', 'failed']);

function slugId(title) {
  return `q_${String(title).toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 32)}`;
}

function normalizeObjectives(raw, prev = []) {
  if (!Array.isArray(raw)) return [];
  const byText = new Map((prev || []).map(o => [String(o.text).toLowerCase(), o]));
  return raw.map(o => {
    if (typeof o === 'string') {
      const old = byText.get(o.toLowerCase());
      return { text: o, done: old?.done || false, optional: old?.optional || false };
    }
    const text = String(o.text || o.description || '').trim() || 'Objective';
    const old = byText.get(text.toLowerCase());
    return {
      text,
      done: o.done !== undefined ? !!o.done : (old?.done || false),
      optional: o.optional !== undefined ? !!o.optional : (old?.optional || false),
      branch: o.branch || old?.branch || null,
      id: o.id || old?.id || null
    };
  }).filter(o => o.text);
}

/** Upgrade thin / legacy quest records from saves. */
export function migrateQuestsFromSave(quests) {
  if (!Array.isArray(quests)) return [];
  const now = new Date().toISOString();
  return quests.map(q => {
    const base = normalizeQuest({ ...q, title: q.title }, now, { fromSave: true }) || {};
    return {
      ...base,
      id: base.id || q.id || slugId(q.title || 'quest'),
      title: q.title || base.title || 'Untitled',
      category: q.category || base.category || 'personal',
      status: q.status || base.status || 'active',
      giver: q.giver || base.giver || 'Unknown',
      origin: q.origin || q.summary || base.origin || '',
      summary: q.summary || q.origin || base.summary || '',
      objectives: normalizeObjectives(q.objectives),
      rewards: q.rewards || q.reward || base.rewards || '',
      rewardsStructured: q.rewardsStructured || base.rewardsStructured || parseRewardsString(q.rewards || q.reward || ''),
      costs: q.costs ?? base.costs ?? '',
      stakes: q.stakes ?? base.stakes ?? '',
      rewardsApplied: !!(q.rewardsApplied || base.rewardsApplied),
      costsApplied: !!(q.costsApplied || base.costsApplied)
    };
  });
}

export function parseMoneyValue(val) {
  if (val == null) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const s = String(val).replace(/,/g, '');
  const m = s.match(/-?\$?([\d]+(?:\.\d{1,2})?)/);
  return m ? Number(m[1]) : 0;
}

export function parseExplicitDollarAmount(text) {
  const m = String(text || '').match(/\$[\d,]+(?:\.\d{2})?/);
  if (!m) return 0;
  return parseMoneyValue(m[0]);
}

/** Cash reward from structured money (numeric or $ text) or explicit $ in rewards string. */
export function questRewardMoney(rs, rewardsText = '') {
  const fromText = parseExplicitDollarAmount(rewardsText);
  if (fromText) return fromText;
  if (rs?.money == null) return 0;
  if (typeof rs.money === 'number' && Number.isFinite(rs.money) && rs.money > 0) return rs.money;
  return parseExplicitDollarAmount(rs.money);
}

export function failureCostsMentionReputation(costs) {
  const s = String(costs || '');
  return /\breputation\b/i.test(s) || /\brep\b/i.test(s);
}

/** Merge structured rewards with text; empty/stale structured must not block payouts from rewards text. */
export function effectiveRewardsStructured(quest) {
  const parsed = parseRewardsString(quest?.rewards || '');
  const rs = quest?.rewardsStructured;
  if (!rs || typeof rs !== 'object' || Object.keys(rs).length === 0) return parsed;
  return { ...rs, ...parsed };
}

export function findQuestIndex(list, raw) {
  if (!raw || (!raw.id && !raw.title)) return -1;
  if (raw.id) {
    const byId = (list || []).findIndex(x => x.id === raw.id);
    if (byId >= 0) return byId;
    if (raw.title) {
      return (list || []).findIndex(
        x => x.title && x.title.toLowerCase() === String(raw.title).toLowerCase()
      );
    }
    return -1;
  }
  return (list || []).findIndex(
    x => x.title && raw.title && x.title.toLowerCase() === String(raw.title).toLowerCase()
  );
}

export function normalizeQuest(q, nowIso = new Date().toISOString(), { fromSave = false } = {}) {
  if (!q || (!q.title && !q.id)) return null;
  const id = q.id || slugId(q.title || 'untitled');
  let status = q.status || 'active';
  if (!QUEST_STATUSES.has(status)) status = 'active';

  const objectives = q.objectives !== undefined ? q.objectives : undefined;
  const rewards = q.rewards !== undefined ? (q.rewards || q.reward || '') : undefined;
  const rewardsStructured = q.rewardsStructured && typeof q.rewardsStructured === 'object'
    ? { ...q.rewardsStructured }
    : (rewards !== undefined ? parseRewardsString(rewards) : undefined);

  return {
    id,
    title: q.title || undefined,
    category: q.category || 'personal',
    status,
    giver: q.giver,
    origin: q.origin,
    summary: q.summary,
    objectives,
    rewards,
    rewardsStructured,
    costs: q.costs !== undefined ? (q.costs || q.penalty || '') : undefined,
    stakes: q.stakes !== undefined ? (q.stakes || q.stakesText || '') : undefined,
    importance: q.importance || 'normal',
    deadlineAt: q.deadlineAt !== undefined ? (q.deadlineAt || q.deadline || null) : undefined,
    relatedNpc: q.relatedNpc,
    branch: q.branch,
    progressNote: q.progressNote,
    tracked: q.tracked !== undefined ? !!q.tracked : undefined,
    rewardsApplied: !!q.rewardsApplied,
    costsApplied: !!q.costsApplied,
    startedAt: q.startedAt || (fromSave && status === 'active' ? nowIso : q.startedAt) || (status !== 'active' ? null : nowIso),
    completedAt: q.completedAt || (status === 'completed' ? nowIso : null),
    failedAt: q.failedAt || (status === 'failed' ? nowIso : null),
    failedReason: q.failedReason || '',
    updatedAt: q.updatedAt || nowIso
  };
}

function parseRewardsString(str) {
  const s = String(str || '');
  const out = {};
  const money = s.match(/\$[\d,]+(?:\.\d{2})?/);
  if (money) out.money = money[0];
  const repAmt = s.match(/(\d+)\s*rep/i);
  if (repAmt) out.reputation = Number(repAmt[1]);
  else if (/reputation|rep\b/i.test(s)) out.reputation = 3;
  if (/rapport|trust|relationship/i.test(s)) out.rapport = 5;
  const item = s.match(/(?:item:|gain)\s*([^.;]+)/i);
  if (item) out.itemName = item[1].trim();
  if (/contact|introduc/i.test(s)) out.contact = true;
  if (/skill|training/i.test(s)) out.skill = true;
  if (/housing|apartment|lease/i.test(s)) out.housing = true;
  return out;
}

function mergeObjectives(prev = [], next = []) {
  if (!next.length) return [...prev];
  const byText = new Map(prev.map(o => [String(o.text).toLowerCase(), o]));
  const out = [];
  next.forEach(n => {
    const key = String(n.text).toLowerCase();
    const old = byText.get(key);
    out.push({
      ...n,
      done: n.done !== undefined ? !!n.done : (old?.done || false),
      optional: n.optional !== undefined ? !!n.optional : (old?.optional || false)
    });
    byText.delete(key);
  });
  byText.forEach(v => {
    if (!out.some(o => String(o.text).toLowerCase() === String(v.text).toLowerCase())) out.push(v);
  });
  return out;
}

function isPartialQuestPatch(raw) {
  return !!(raw?.id && !raw?.title);
}

function mergeQuestRecord(prev, patch, raw, nowIso) {
  const merged = { ...prev };
  const fields = [
    'status', 'summary', 'origin', 'category', 'giver', 'stakes', 'costs', 'deadlineAt',
    'progressNote', 'failedReason', 'relatedNpc', 'branch', 'importance', 'rewards', 'tracked'
  ];
  fields.forEach(f => {
    if (patch[f] !== undefined) merged[f] = patch[f];
  });
  if (patch.title) merged.title = patch.title;
  if (patch.objectives !== undefined) {
    merged.objectives = mergeObjectives(
      prev.objectives || [],
      normalizeObjectives(patch.objectives, prev.objectives || [])
    );
  }
  if (patch.rewards !== undefined) {
    merged.rewardsStructured = {
      ...(parseRewardsString(patch.rewards)),
      ...(patch.rewardsStructured || {})
    };
  } else if (patch.rewardsStructured) {
    merged.rewardsStructured = { ...(prev.rewardsStructured || {}), ...patch.rewardsStructured };
  }
  if (raw.tracked !== undefined) merged.tracked = !!raw.tracked;
  merged.updatedAt = nowIso;
  if (merged.status === 'completed' && !merged.completedAt) merged.completedAt = nowIso;
  if (merged.status === 'failed' && !merged.failedAt) merged.failedAt = nowIso;
  if (!merged.title) merged.title = prev.title || 'Untitled';
  return merged;
}

export function mergeQuestUpdates(existingQuests, updates, nowIso = new Date().toISOString()) {
  let list = [...(existingQuests || [])];

  (updates || []).forEach(raw => {
    if (!raw?.title && !raw?.id) return;
    const idx = findQuestIndex(list, raw);

    if (isPartialQuestPatch(raw)) {
      if (idx < 0) return;
      const partial = { id: raw.id };
      [
        'status', 'progressNote', 'failedReason', 'tracked', 'objectives', 'summary',
        'rewards', 'stakes', 'costs', 'deadlineAt', 'completedAt', 'failedAt'
      ].forEach((k) => {
        if (raw[k] !== undefined) partial[k] = raw[k];
      });
      if (raw.objectives !== undefined) {
        partial.objectives = normalizeObjectives(raw.objectives, list[idx].objectives || []);
      }
      list[idx] = mergeQuestRecord(list[idx], partial, raw, nowIso);
      return;
    }

    const patch = normalizeQuest(raw, nowIso);
    if (!patch) return;
    const full = {
      ...patch,
      title: patch.title || 'Untitled',
      giver: patch.giver || 'Unknown',
      origin: patch.origin || patch.summary || '',
      summary: patch.summary || patch.origin || '',
      objectives: patch.objectives !== undefined
        ? normalizeObjectives(patch.objectives, idx >= 0 ? list[idx]?.objectives : [])
        : [],
      rewards: patch.rewards || '',
      stakes: patch.stakes || '',
      costs: patch.costs || '',
      relatedNpc: patch.relatedNpc || patch.giver || null,
      tracked: patch.tracked !== undefined
        ? !!patch.tracked
        : (idx >= 0 ? !!list[idx].tracked : false)
    };

    if (idx >= 0) {
      list[idx] = mergeQuestRecord(list[idx], full, raw, nowIso);
    } else {
      list.unshift({
        ...full,
        rewardsApplied: false,
        costsApplied: false
      });
    }
  });

  list = applyQuestDeadlines(list, nowIso);
  return list;
}

export function applyQuestDeadlines(quests, nowIso = new Date().toISOString()) {
  const now = new Date(nowIso).getTime();
  return (quests || []).map(q => {
    if (q.status !== 'active' || !q.deadlineAt) return q;
    const dl = new Date(q.deadlineAt).getTime();
    if (Number.isFinite(dl) && dl < now) {
      return {
        ...q,
        status: 'failed',
        failedAt: q.failedAt || nowIso,
        failedReason: q.failedReason || 'Missed the deadline.',
        updatedAt: nowIso
      };
    }
    return q;
  });
}

/** Apply rewards/costs once when quest status transitions from active. */
export function applyQuestSettlements(prevQuests, nextQuests, state = {}) {
  const stats = { ...(state.stats || {}) };
  const inventory = [...(state.inventory || [])];
  let npcs = [...(state.npcs || [])];
  const log = [];
  let quests = (nextQuests || []).map(q => ({ ...q }));

  quests = quests.map(q => {
    const prev = (prevQuests || []).find(p => p.id === q.id);
    const wasActive = !prev || prev.status === 'active';

    if (wasActive && q.status === 'completed' && !q.rewardsApplied) {
      const rs = effectiveRewardsStructured(q);
      const money = questRewardMoney(rs, q.rewards);
      if (money) {
        stats.money = Math.max(0, Number(stats.money || 0) + money);
        log.push(`Quest reward: +$${money.toFixed(2)} (${q.title})`);
      }
      if (rs.reputation) {
        stats.rep = Math.min(100, (stats.rep || 0) + (typeof rs.reputation === 'number' ? rs.reputation : 3));
        log.push(`Quest reward: reputation up (${q.title})`);
      }
      if (rs.rapport && q.relatedNpc) {
        npcs = npcs.map(n => {
          if (String(n.name).toLowerCase() !== String(q.relatedNpc).toLowerCase()) return n;
          return { ...n, rapport: Math.min(100, (n.rapport || 0) + (typeof rs.rapport === 'number' ? rs.rapport : 8)) };
        });
        log.push(`Quest reward: ${q.relatedNpc} trusts you more`);
      }
      if (rs.itemName) {
        const name = String(rs.itemName).trim();
        if (name && !inventory.some(i => String(i.name).toLowerCase() === name.toLowerCase())) {
          inventory.push({ name, desc: `Quest reward: ${q.title}`, type: 'item', tags: ['quest_reward'] });
          log.push(`Quest reward: gained ${name}`);
        }
      }
      return { ...q, rewardsApplied: true };
    }

    if (wasActive && q.status === 'failed' && !q.costsApplied) {
      const costMoney = parseExplicitDollarAmount(q.costs);
      if (costMoney) {
        stats.money = Math.max(0, Number(stats.money || 0) - Math.abs(costMoney));
        log.push(`Quest failed: -$${Math.abs(costMoney).toFixed(2)} (${q.title})`);
      }
      if (failureCostsMentionReputation(q.costs)) {
        stats.rep = Math.max(0, (stats.rep || 0) - 5);
        log.push(`Quest failed: reputation hit (${q.title})`);
      }
      if (q.relatedNpc && /rapport|trust|angry/i.test(String(q.costs || ''))) {
        npcs = npcs.map(n => {
          if (String(n.name).toLowerCase() !== String(q.relatedNpc).toLowerCase()) return n;
          return { ...n, rapport: Math.max(0, (n.rapport || 0) - 6) };
        });
      }
      return { ...q, costsApplied: true };
    }
    return q;
  });

  return { quests, stats, inventory, npcs, log };
}

export function questSummaryForGm(quests, limit = 5) {
  return (quests || [])
    .filter(q => q.status === 'active')
    .slice(0, limit)
    .map(q => ({
      id: q.id,
      title: q.title,
      giver: q.giver,
      open: (q.objectives || []).filter(o => !o.done).length,
      stakes: (q.stakes || '').slice(0, 80),
      deadline: q.deadlineAt || null,
      tracked: !!q.tracked
    }));
}

export function normalizeQuestForDisplay(q) {
  const n = normalizeQuest(q || {}, new Date().toISOString(), { fromSave: true });
  if (!n) return null;
  return {
    ...n,
    title: n.title || 'Untitled',
    giver: n.giver || 'Unknown',
    summary: n.summary || n.origin || '',
    objectives: n.objectives || []
  };
}

export function questsByStatus(quests) {
  const list = quests || [];
  return {
    active: list.filter(q => q.status === 'active'),
    completed: list.filter(q => q.status === 'completed'),
    failed: list.filter(q => q.status === 'failed')
  };
}