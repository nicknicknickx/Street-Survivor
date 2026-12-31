/**
 * Conversation merge, GM history, suggestion filtering, and reply validation.
 */

export function lineKey(line) {
  if (!line) return '';
  const sp = String(line.speaker || '').trim().toLowerCase();
  const tx = String(line.text || '').trim().replace(/\s+/g, ' ').toLowerCase();
  return `${sp}::${tx}`;
}

export function getPlayerNameLabels(charData = {}) {
  const first = String(charData.firstName || '').trim();
  const full = `${charData.firstName || ''} ${charData.lastName || ''}`.trim();
  const out = new Set(['you', 'player', 'me']);
  if (first) out.add(first.toLowerCase());
  if (full) out.add(full.toLowerCase());
  return out;
}

export function isPlayerSpeaker(speaker, playerLabels) {
  const s = String(speaker || '').trim().toLowerCase();
  if (!s) return false;
  if (playerLabels?.has?.(s)) return true;
  if (playerLabels instanceof Set) return playerLabels.has(s);
  const list = Array.isArray(playerLabels) ? playerLabels : [...(playerLabels || [])];
  return list.some(p => String(p).toLowerCase() === s);
}

export function isParticipantSpeaker(speaker, participants = [], playerLabels) {
  if (isPlayerSpeaker(speaker, playerLabels)) return false;
  const s = String(speaker || '').trim().toLowerCase();
  if (!s) return false;
  return (participants || []).some(p => String(p).trim().toLowerCase() === s);
}

/** Merge GM incoming lines without duplicating history or NPC stuck-loops. */
export function mergeConversationLines(prevLines, incoming, { playerLabels = new Set(), participants = [] } = {}) {
  const merged = [...(prevLines || [])];
  const seen = new Set(merged.map(l => lineKey(l)));

  for (const raw of incoming || []) {
    if (!raw?.text || !String(raw.text).trim()) continue;
    const line = { speaker: raw.speaker, text: String(raw.text).trim() };
    const key = lineKey(line);
    if (seen.has(key)) continue;

    const npcLine = isParticipantSpeaker(line.speaker, participants, playerLabels)
      || (!isPlayerSpeaker(line.speaker, playerLabels) && participants.some(
        p => String(line.speaker || '').toLowerCase().includes(String(p).toLowerCase().split(' ')[0])
      ));

    if (npcLine) {
      const dupIdx = merged.findIndex(l => lineKey(l) === key);
      if (dupIdx >= 0 && dupIdx < merged.length - 1) continue;
    }

    const last = merged[merged.length - 1];
    if (last && lineKey(last) === key) continue;

    merged.push(line);
    seen.add(key);
  }
  return merged.slice(-40);
}

export function conversationNeedsNpcReply(lines, playerLabels) {
  if (!Array.isArray(lines) || !lines.length) return false;
  const last = lines[lines.length - 1];
  return isPlayerSpeaker(last.speaker, playerLabels);
}

export function lastIncomingNpcLines(incoming, playerLabels, participants) {
  return (incoming || []).filter(l =>
    l?.text && !isPlayerSpeaker(l.speaker, playerLabels)
    && (isParticipantSpeaker(l.speaker, participants, playerLabels) || participants.length === 0)
  );
}

export function compactGmHistoryText(gm) {
  try {
    const conv = gm?.conversation;
    const convTail = conv?.active !== false && Array.isArray(conv?.lines)
      ? { participants: conv.participants, lines: conv.lines.slice(-6) }
      : undefined;
    return JSON.stringify({
      narrative: String(gm?.narrative || '').slice(0, 700),
      location: gm?.location,
      time_elapsed_minutes: gm?.time_elapsed_minutes,
      stats_update: gm?.stats_update,
      context_prompts: Array.isArray(gm?.context_prompts) ? gm.context_prompts.slice(0, 4) : undefined,
      conversation: convTail,
      quest_updates: Array.isArray(gm?.quest_updates)
        ? gm.quest_updates.slice(0, 2).map(q => ({ id: q.id, title: q.title, status: q.status }))
        : undefined
    });
  } catch (_) {
    return String(gm?.narrative || '').slice(0, 700);
  }
}

export function buildConversationContextPayload(conversation, { maxLines = 14 } = {}) {
  if (!conversation?.active && conversation?.active !== undefined) return null;
  if (!conversation) return null;
  const lines = (conversation.lines || []).slice(-maxLines);
  return {
    participants: conversation.participants,
    location: conversation.location,
    line_count: (conversation.lines || []).length,
    lines,
    last_player: [...lines].reverse().find(l => l?.text)?.text?.slice(0, 200)
  };
}

const NARRATION_VERBS = [
  'demands', 'slowly', 'removes', 'examines', 'looks', 'turns', 'walks', 'runs', 'uncovers',
  'reveals', 'grabs', 'pulls', 'steps', 'moves', 'nods', 'shakes', 'whispers', 'shouts',
  'opens', 'closes', 'reaches', 'slides', 'lifts', 'drops', 'watches', 'stares', 'glances'
];

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Drop third-person scene narration masquerading as player suggestions. */
export function filterPlayerSuggestions(suggestions, { playerFirst = 'You', participants = [] } = {}) {
  const playerNorm = String(playerFirst || 'you').trim().toLowerCase();
  const npcNames = (participants || []).filter(n => String(n).trim().toLowerCase() !== playerNorm);

  return (suggestions || [])
    .map(s => String(s).trim())
    .filter(s => s.length > 2)
    .filter(s => !isNarrationSuggestion(s, npcNames, playerFirst))
    .slice(0, 8);
}

export function isNarrationSuggestion(text, npcNames = [], playerFirst = 'You') {
  const t = String(text || '').trim();
  if (!t) return true;

  for (const name of npcNames) {
    const n = String(name).trim();
    if (!n) continue;
    const first = n.split(/\s+/)[0];
    for (const token of [n, first]) {
      const re = new RegExp(`^${escapeRe(token)}\\s+(${NARRATION_VERBS.join('|')})\\b`, 'i');
      if (re.test(t)) return true;
      const reMid = new RegExp(`\\b${escapeRe(token)}\\s+(slowly|quietly|carefully)?\\s*(${NARRATION_VERBS.join('|')})\\b`, 'i');
      if (reMid.test(t) && !/^i\b/i.test(t)) return true;
    }
  }

  if (/^(you|the player)\s+(examines|watches|demands|sees|smells|notices)\b/i.test(t)) return true;
  if (/\b(revealing the|uncovering the|the wound|the injury)\b/i.test(t) && !/^i\b/i.test(t) && !/\?/.test(t)) {
    return true;
  }

  const thirdPersonLead = /^[A-Z][a-z]+(\s+[A-Z][a-z]+)?\s+(demands|examines|uncovers|removes|reveals)\b/.test(t);
  if (thirdPersonLead && !/^i\b/i.test(t)) return true;

  return false;
}

export function defaultPlayerSuggestions(participants = [], focus = {}) {
  const who = participants[0] || 'them';
  return [
    `I need you to walk me through what happened — start from the beginning.`,
    `Why should I believe you?`,
    `What do you need from me right now?`,
    `Tell me about ${focus.drive || focus.role || 'your situation'}.`,
    `I have to go.`
  ].slice(0, 5);
}

export function isConversationCommand(command) {
  return /^\[CONVERSATION(\s|$|])/.test(String(command || ''));
}

export function shouldAttemptConversationRepair(command, mergedLines, playerLabels, participants) {
  if (!isConversationCommand(command)) return false;
  if (!conversationNeedsNpcReply(mergedLines, playerLabels)) return false;
  return true;
}

export function conversationRepairPrompt(charData, participants) {
  const first = String(charData?.firstName || 'the player').trim();
  const who = (participants || []).join(' and ') || 'the other person';
  return (
    `Active conversation: the player (${first}) just spoke. Reply as one JSON object. ` +
    `${who} MUST answer in their own voice in conversation.lines — directly responding to the player's last line, ` +
    `remembering what was already said in this talk. Do NOT repeat an earlier line verbatim. Do NOT restart the scene. ` +
    `Do NOT write dialogue for ${first}. conversation.suggestions must be things ${first} could say or do next (first person or direct questions), NOT third-person narration of what ${who} does. ` +
    `Keep conversation.active true unless the talk naturally ends.`
  );
}

export function gmConversationHasNpcReply(gmResponse, playerLabels, participants) {
  const incoming = gmResponse?.conversation?.lines || [];
  return lastIncomingNpcLines(incoming, playerLabels, participants).some(l => String(l.text || '').trim());
}

export function synthesizeNpcReplyFromNarrative(narrative, participants, playerLabels) {
  const text = String(narrative || '').trim();
  if (!text) return null;
  const who = participants?.[0];
  if (!who) return null;
  const quote = text.match(/["""]([^"""]{12,220})["""]/);
  if (quote?.[1] && !isPlayerSpeaker(who, playerLabels)) {
    return { speaker: who, text: quote[1].trim() };
  }
  const said = text.match(new RegExp(`${escapeRe(who.split(' ')[0])}[^.]{0,40}\\bsaid[,]?\\s+["""']?([^."""]{12,200})`, 'i'));
  if (said?.[1]) return { speaker: who, text: said[1].trim() };
  return null;
}