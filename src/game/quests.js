/**
 * Quest normalization, save migration, and GM update merging.
 */

const QUEST_STATUSES = new Set(['active', 'completed', 'failed']);

function slugId(title) {
  return `q_${String(title).toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 32)}`;
}

function normalizeObjectives(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(o => {
    if (typeof o === 'string') return { text: o, done: false, optional: false };
    return {
      text: String(o.text || o.description || '').trim() || 'Objective',
      done: !!o.done,
      optional: !!o.optional,
      branch: o.branch || null,
      id: o.id || null
    };
  }).filter(o => o.text);
}

/** Upgrade thin / legacy quest records from saves. */
export function migrateQuestsFromSave(quests) {
  if (!Array.isArray(quests)) return [];
  const now = new Date().toISOString();
  return quests.map(q => normalizeQuest(q, now, { fromSave: true }));
}

export function normalizeQuest(q, nowIso = new Date().toISOString(), { fromSave = false } = {}) {
  if (!q || (!q.title && !q.id)) return null;
  const id = q.id || slugId(q.title || 'untitled');
  let status = q.status || 'active';
  if (!QUEST_STATUSES.has(status)) status = 'active';

  const objectives = normalizeObjectives(q.objectives);
  const rewards = q.rewards || q.reward || '';
  const rewardsStructured = q.rewardsStructured && typeof q.rewardsStructured === 'object'
    ? { ...q.rewardsStructured }
    : parseRewardsString(rewards);

  return {
    id,
    title: q.title || 'Untitled',
    category: q.category || 'personal',
    status,
    giver: q.giver || 'Unknown',
    origin: q.origin || q.summary || '',
    summary: q.summary || q.origin || '',
    objectives,
    rewards,
    rewardsStructured,
    costs: q.costs || q.penalty || '',
    stakes: q.stakes || q.stakesText || '',
    importance: q.importance || 'normal',
    deadlineAt: q.deadlineAt || q.deadline || null,
    relatedNpc: q.relatedNpc || q.giver || null,
    branch: q.branch || null,
    progressNote: q.progressNote || '',
    tracked: !!q.tracked,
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
  if (/reputation|rep\b/i.test(s)) out.reputation = true;
  if (/rapport|trust|relationship/i.test(s)) out.rapport = true;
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

export function mergeQuestUpdates(existingQuests, updates, nowIso = new Date().toISOString()) {
  let list = [...(existingQuests || [])];

  (updates || []).forEach(raw => {
    if (!raw?.title && !raw?.id) return;
    const patch = normalizeQuest(raw, nowIso);
    if (!patch) return;
    const idx = list.findIndex(x =>
      x.id === patch.id
      || (x.title && patch.title && x.title.toLowerCase() === patch.title.toLowerCase())
    );
    if (idx >= 0) {
      const prev = list[idx];
      const merged = {
        ...prev,
        ...patch,
        objectives: mergeObjectives(prev.objectives, patch.objectives),
        startedAt: prev.startedAt || patch.startedAt,
        tracked: raw.tracked !== undefined ? !!raw.tracked : prev.tracked,
        rewardsStructured: {
          ...(prev.rewardsStructured || {}),
          ...(patch.rewardsStructured || {})
        }
      };
      if (patch.status === 'completed' && !merged.completedAt) merged.completedAt = nowIso;
      if (patch.status === 'failed' && !merged.failedAt) merged.failedAt = nowIso;
      list[idx] = merged;
    } else {
      list.unshift(patch);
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
  return normalizeQuest(q || {}, new Date().toISOString(), { fromSave: true });
}