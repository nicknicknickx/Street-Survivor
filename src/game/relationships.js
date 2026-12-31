/**
 * Relationship memory: favors, refusals, debts — persisted and fed to the GM.
 */

const KINDS = new Set(['favor', 'refusal', 'debt', 'grudge', 'help']);

export function migrateRelationshipMemories(raw) {
  return Array.isArray(raw) ? raw.map(m => normalizeMemory(m)).filter(Boolean) : [];
}

/** Keep relationship memories on the live game snapshot so later turns cannot drop them. */
export function withRelationshipMemoriesOnLive(liveSnapshot, list) {
  const relationshipMemories = migrateRelationshipMemories(list);
  return { ...(liveSnapshot || {}), relationshipMemories };
}

function normalizeMemory(m) {
  if (!m?.npcName) return null;
  return {
    id: m.id || `mem_${String(m.npcName).toLowerCase().replace(/\s+/g, '_')}_${m.kind || 'note'}`,
    npcName: String(m.npcName).trim(),
    kind: KINDS.has(m.kind) ? m.kind : 'note',
    note: String(m.note || '').slice(0, 240),
    at: m.at || new Date().toISOString(),
    rapportDelta: Number(m.rapportDelta) || 0
  };
}

export function recordRelationshipMemory(memories, entry) {
  const mem = normalizeMemory(entry);
  if (!mem) return memories || [];
  const list = [...(memories || [])];
  const dup = list.findIndex(x =>
    x.npcName.toLowerCase() === mem.npcName.toLowerCase()
    && x.kind === mem.kind
    && x.note === mem.note
  );
  if (dup >= 0) return list;
  list.unshift(mem);
  return list.slice(0, 48);
}

export function rapportBiasFromMemories(memories, npcName) {
  const key = String(npcName || '').trim().toLowerCase();
  let bias = 0;
  (memories || []).forEach(m => {
    if (String(m.npcName).toLowerCase() !== key) return;
    if (m.kind === 'favor' || m.kind === 'help') bias += 2;
    if (m.kind === 'refusal' || m.kind === 'grudge') bias -= 3;
    if (m.kind === 'debt') bias -= 1;
    bias += (m.rapportDelta || 0) * 0.25;
  });
  return Math.max(-15, Math.min(15, Math.round(bias)));
}

export function relationshipMemoriesForGm(memories, npcNames = [], limit = 6) {
  const keys = new Set(npcNames.map(n => String(n).toLowerCase()));
  return (memories || [])
    .filter(m => !keys.size || keys.has(String(m.npcName).toLowerCase()))
  .slice(0, limit)
    .map(m => ({ who: m.npcName, kind: m.kind, note: m.note.slice(0, 100) }));
}

/** Infer memory from rapport shifts and conversation beats. */
export function ingestNpcRapportMemories(memories, prevNpcs, nextNpcs, atIso) {
  let out = [...(memories || [])];
  (nextNpcs || []).forEach(next => {
    const prev = (prevNpcs || []).find(p =>
      String(p?.name || '').toLowerCase() === String(next?.name || '').toLowerCase()
    );
    if (!prev || next.rapport === undefined) return;
    const delta = Number(next.rapport) - Number(prev.rapport || 0);
    if (delta >= 6) {
      out = recordRelationshipMemory(out, {
        npcName: next.name,
        kind: 'favor',
        note: next.last_talk || 'They warmed up after you helped or listened.',
        at: atIso,
        rapportDelta: delta
      });
    } else if (delta <= -6) {
      out = recordRelationshipMemory(out, {
        npcName: next.name,
        kind: 'refusal',
        note: next.last_talk || 'They cooled off after a refusal or insult.',
        at: atIso,
        rapportDelta: delta
      });
    }
    if (next.owes_you && next.owes_you !== prev.owes_you) {
      out = recordRelationshipMemory(out, {
        npcName: next.name,
        kind: 'debt',
        note: `They owe you: ${next.owes_you}`,
        at: atIso
      });
    }
    if (next.you_owe && next.you_owe !== prev.you_owe) {
      out = recordRelationshipMemory(out, {
        npcName: next.name,
        kind: 'debt',
        note: `You owe them: ${next.you_owe}`,
        at: atIso
      });
    }
  });
  return out;
}

export function detectFavorFromPlayerLine(text) {
  const t = String(text || '').toLowerCase();
  if (/\b(i'll help|i will help|let me help|count me in|i got you|i'll cover)\b/.test(t)) return 'help';
  if (/\b(no way|not happening|i refuse|can't help|won't help|leave me alone)\b/.test(t)) return 'refusal';
  return null;
}