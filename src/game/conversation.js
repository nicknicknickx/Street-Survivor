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
  return (participants || []).some(p => {
    const pl = String(p).trim().toLowerCase();
    if (!pl) return false;
    return pl === s || pl.split(/\s+/)[0] === s || pl.startsWith(`${s} `);
  });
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

export function buildConversationContextPayload(conversation, { maxLines = 14, playerLabels } = {}) {
  if (!conversation?.active && conversation?.active !== undefined) return null;
  if (!conversation) return null;
  const lines = (conversation.lines || []).slice(-maxLines);
  const labels = playerLabels || new Set(['you', 'player', 'me']);
  const lastPlayerLine = [...lines].reverse().find(l => l?.text && isPlayerSpeaker(l.speaker, labels));
  return {
    participants: conversation.participants,
    location: conversation.location,
    line_count: (conversation.lines || []).length,
    lines,
    last_player: lastPlayerLine?.text?.slice(0, 200) || null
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

  const playerActionNarration = /^(you|the player)\s+([\w]+\s+){0,3}(examine|examines|watch|watches|demand|demands|see|sees|smell|smells|notice|notices|reach|reaches|pull|pulls|remove|removes|uncover|uncovers|reveal|reveals|lift|lifts|study|studies|inspect|inspects|check|checks)\b/i;
  if (playerActionNarration.test(t)) return true;
  if (/\b(revealing the|uncovering the)\b/i.test(t) && !/^i\b/i.test(t) && !/\?/.test(t)) {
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

export function isConversationEndCommand(command) {
  return /^\[CONVERSATION END\]/.test(String(command || ''));
}

export function isConversationCommand(command) {
  return /^\[CONVERSATION(\s|$|])/.test(String(command || ''));
}

/** Player line / start turns that expect an NPC reply — not END. */
export function isConversationReplyTurn(command) {
  const c = String(command || '');
  if (isConversationEndCommand(c)) return false;
  return /^\[CONVERSATION\]/.test(c) || /^\[CONVERSATION START\]/.test(c);
}

/** GM explicitly ended the talk — omitting conversation is not an end signal. */
export function gmExplicitlyEndedConversation(gmResponse) {
  const conv = gmResponse?.conversation;
  if (!conv) return false;
  return conv.end === true || conv.active === false;
}

export function conversationStillActive(gmResponse) {
  return !gmExplicitlyEndedConversation(gmResponse);
}

export function shouldRunConversationRepair(gmResponse, command, liveTalkActive) {
  if (!liveTalkActive || !isConversationReplyTurn(command)) return false;
  return !gmExplicitlyEndedConversation(gmResponse);
}

export function shouldAttemptConversationRepair(command, mergedLines, playerLabels, participants) {
  if (!isConversationReplyTurn(command)) return false;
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

/** True if incoming contains an NPC line that is not already in prior talk history. */
export function incomingAddsNewNpcReply(incoming, prevLines, playerLabels, participants) {
  const priorNpcKeys = new Set(
    (prevLines || [])
      .filter(l => l?.text && !isPlayerSpeaker(l.speaker, playerLabels))
      .map(l => lineKey(l))
  );
  const npcLines = lastIncomingNpcLines(incoming, playerLabels, participants);
  return npcLines.some(l => {
    const key = lineKey(l);
    return key && !priorNpcKeys.has(key);
  });
}

export function gmConversationHasNpcReply(gmResponse, playerLabels, participants, prevLines = []) {
  const incoming = gmResponse?.conversation?.lines || [];
  return incomingAddsNewNpcReply(incoming, prevLines, playerLabels, participants);
}

function clauseBeforeQuoteOnly(text, quoteIndex, quoteLen) {
  const { before } = attributionOutsideQuotes(text, quoteIndex, quoteLen);
  const clauses = clausesBeforeQuote(before);
  return clauses[clauses.length - 1] || before;
}

/** Speech tag glued to this quote's closing delimiter — not a later sentence. */
function attributionTagAfterQuote(text, quoteIndex, quoteLen) {
  const raw = String(text || '').slice(quoteIndex + quoteLen);
  const beforeNextQuote = raw.split(/["""]/)[0] || '';
  const sentenceBreak = beforeNextQuote.search(/\.\s+(?=[A-Za-z"'“])/);
  const segment = sentenceBreak >= 0 ? beforeNextQuote.slice(0, sentenceBreak) : beforeNextQuote.slice(0, 56);
  return segment.trim();
}

function attributionRegionsForQuote(text, quoteIndex, quoteLen) {
  return {
    beforeClause: clauseBeforeQuoteOnly(text, quoteIndex, quoteLen),
    afterTag: attributionTagAfterQuote(text, quoteIndex, quoteLen),
  };
}

function narrativeAttributesQuoteToNpc(text, quoteIndex, quoteLen, npcFirst, playerLabels, participants) {
  const names = playerNameLabelsOnly(playerLabels);
  const npcTokens = npcAttributionTokens(npcFirst, participants);
  const side = attributionSpeakerSideForQuote(text, quoteIndex, quoteLen, names, npcTokens);
  return side === 'npc';
}

const GENERIC_PLAYER_LABELS = new Set(['you', 'player', 'me']);

function playerNameLabelsOnly(playerLabels) {
  const labels = playerLabels instanceof Set ? [...playerLabels] : (playerLabels || []);
  return labels.filter((label) => {
    const s = String(label || '').trim().toLowerCase();
    return s.length > 1 && !GENERIC_PLAYER_LABELS.has(s);
  });
}

const ATTRIBUTION_SPEECH_VERBS = 'said|asks|asked|replied|whispers|whispered|mutters|muttered|yells';

const COMMA_ASIDE_DENY = new Set([
  'then', 'and', 'but', 'or', 'so', 'yet', 'when', 'while', 'after', 'before', 'because', 'if', 'as',
  'at', 'to', 'for', 'with', 'near', 'around', 'on', 'in', 'the', 'a', 'an', 'that', 'this', 'who', 'which'
]);

function isValidCommaAside(token) {
  const w = String(token || '').trim().toLowerCase();
  if (!w || w.length > 24 || COMMA_ASIDE_DENY.has(w)) return false;
  return /^(?:[a-z]+(?:ing|ed|ly)|[a-z]{3,})$/i.test(w);
}

function commaAsideGroupValid(group) {
  const parts = String(group || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 && parts.every((p) => /^\s*who\b/i.test(p) || isValidCommaAside(p));
}

function nameHasRelativeSpeechClause(text, nameIndex, name) {
  const n = String(name || '');
  const after = String(text || '').slice(nameIndex + n.length, nameIndex + n.length + 56);
  return /^\s*,\s*who\b/i.test(after)
    && new RegExp(
      `^\\s*,\\s*who\\b[^.]{0,52}\\b(${ATTRIBUTION_SPEECH_VERBS})\\b`,
      'i'
    ).test(after);
}

function nameIsObjectMention(text, nameIndex, name) {
  const n = String(name || '');
  if (nameHasRelativeSpeechClause(text, nameIndex, name)) return false;
  const window = String(text || '').slice(Math.max(0, nameIndex - 16), nameIndex + n.length);
  return new RegExp(`\\b(at|for|to|with|near|around|on)\\s+${escapeRe(n)}\\b`, 'i').test(window);
}

function spanBlockedByLaterSpeaker(text, nameIndex, name, matchEnd) {
  const span = String(text || '').slice(nameIndex, matchEnd);
  const afterWhile = span.split(/\bwhile\b/i).pop() || span;
  const otherSaid = new RegExp(
    `\\b(?!${escapeRe(String(name))}\\b)[A-Z][a-z]+(?:\\s+[A-Z][a-z]+)?\\b[^.]{0,40}\\b(?:${ATTRIBUTION_SPEECH_VERBS})\\b`
  );
  const m = afterWhile.match(otherSaid);
  if (!m || m.index == null) return false;
  const nameEndInSpan = String(name || '').length;
  if (m.index < nameEndInSpan) return false;
  const beforeMatch = afterWhile.slice(0, m.index);
  if (/,\s*$/.test(beforeMatch)) return false;
  const otherLead = m[0].match(/^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
  if (otherLead) {
    const otherName = otherLead[1];
    const objWindow = afterWhile.slice(Math.max(0, m.index - 14), m.index + otherName.length);
    if (new RegExp(`\\b(at|for|to|with|near|around|on)\\s+${escapeRe(otherName)}\\b`, 'i').test(objWindow)) {
      return false;
    }
  }
  return true;
}

function attributionSpeechMatchIndex(near, name, { clause = false } = {}) {
  const text = String(near || '');
  let last = -1;
  const record = (m) => {
    if (m?.index == null) return;
    if (nameIsObjectMention(text, m.index, name)) return;
    if (m[2] != null && m[1] && !commaAsideGroupValid(m[1])) return;
    if (clause && spanBlockedByLaterSpeaker(text, m.index, name, m.index + m[0].length)) return;
    last = m.index;
  };
  const patterns = [
    new RegExp(
      `\\b${escapeRe(String(name))}\\b(?:\\s+[A-Za-z'\u2019-]+){0,2}\\s+\\b(${ATTRIBUTION_SPEECH_VERBS})\\b`,
      'gi'
    ),
    new RegExp(
      `\\b${escapeRe(String(name))}\\b((?:\\s*,\\s*(?:[A-Za-z'\u2019-]+|who\\b[^,]{0,48})))+\\s*,\\s+\\b(${ATTRIBUTION_SPEECH_VERBS})\\b`,
      'gi'
    ),
    new RegExp(
      `\\b${escapeRe(String(name))}\\b\\s*,\\s*who\\b[^.]{0,56}\\s*,\\s+\\b(${ATTRIBUTION_SPEECH_VERBS})\\b`,
      'gi'
    ),
  ];
  if (clause) {
    patterns.push(
      new RegExp(
        `\\b${escapeRe(String(name))}\\b[^.]{0,72}\\b(${ATTRIBUTION_SPEECH_VERBS})\\b`,
        'gi'
      )
    );
  }
  for (const re of patterns) {
    let m;
    while ((m = re.exec(text)) !== null) record(m);
  }
  return last;
}

function leadInAttributionText(beforeClause) {
  const parts = String(beforeClause || '').split(/\s+\b(?:while|when)\s+\b/i);
  return parts[parts.length - 1].trim() || String(beforeClause || '').trim();
}

function leadAttributesForeignSpeaker(lead, nameLabels, npcTokens) {
  const text = String(lead || '').trim();
  if (!text) return false;
  const dominant = dominantAttributionSide(text, nameLabels, npcTokens, { clause: true });
  if (dominant.side) return false;
  if (dominant.foreign) return true;
  return Boolean(findForeignSpeechAttribution(text, nameLabels, npcTokens));
}

function isKnownSpeakerName(name, nameLabels, npcTokens) {
  const lower = String(name || '').trim().toLowerCase();
  if (!lower) return false;
  if (nameLabels.some((l) => String(l).toLowerCase() === lower)) return true;
  return npcTokens.some((t) => {
    const tl = String(t).toLowerCase();
    return tl === lower || tl.startsWith(`${lower} `) || lower.startsWith(`${tl.split(/\s+/)[0]} `);
  });
}

function findForeignSpeechAttribution(near, nameLabels, npcTokens) {
  const text = String(near || '');
  const patterns = [
    new RegExp(
      `\\b([A-Z][a-z]+(?:\\s+[A-Z][a-z]+)?)\\b\\s*,\\s*who\\b[^.]{0,56}\\s*,\\s+\\b(${ATTRIBUTION_SPEECH_VERBS})\\b`,
      'g'
    ),
    new RegExp(
      `\\b([A-Z][a-z]+(?:\\s+[A-Z][a-z]+)?)\\b(?:\\s+[A-Za-z'\u2019-]+){0,2}\\s+\\b(${ATTRIBUTION_SPEECH_VERBS})\\b`,
      'g'
    ),
  ];
  let last = null;
  for (const re of patterns) {
    let m;
    while ((m = re.exec(text)) !== null) {
      const foreignName = m[1];
      if (isKnownSpeakerName(foreignName, nameLabels, npcTokens)) continue;
      if (nameIsObjectMention(text, m.index, foreignName)) continue;
      const afterName = text.slice(m.index + m[1].length, m.index + m[0].length);
      if (new RegExp(`^\\s+and\\s+\\b(?:${ATTRIBUTION_SPEECH_VERBS})\\b`, 'i').test(afterName)) continue;
      if (!last || m.index > last.pos) last = { pos: m.index, name: foreignName };
    }
  }
  return last;
}

function dominantAttributionSide(near, nameLabels, npcTokens, { clause = false } = {}) {
  let bestPos = -1;
  let bestSide = null;
  const bump = (pos, side) => {
    if (pos > bestPos) {
      bestPos = pos;
      bestSide = side;
    }
  };
  for (const label of nameLabels) bump(attributionSpeechMatchIndex(near, label, { clause }), 'player');
  for (const n of npcTokens) bump(attributionSpeechMatchIndex(near, n, { clause }), 'npc');
  const foreign = findForeignSpeechAttribution(near, nameLabels, npcTokens);
  if (foreign && foreign.pos > bestPos) return { side: null, foreign: true };
  return { side: bestSide, foreign: false };
}

function attributionSpeechByName(near, name) {
  return attributionSpeechMatchIndex(near, name) >= 0;
}

function npcAttributionTokens(npcFirst, participants) {
  const tokens = new Set();
  if (npcFirst) tokens.add(npcFirst);
  for (const p of participants || []) {
    const full = String(p).trim();
    if (full) tokens.add(full);
    const pf = full.split(/\s+/)[0];
    if (pf) tokens.add(pf);
  }
  return [...tokens];
}

function nearestAttributionSpeakerSide(near, nameLabels, npcTokens, { clause = false } = {}) {
  return dominantAttributionSide(near, nameLabels, npcTokens, { clause }).side;
}

function namedAttributionBeforePronoun(afterTag, nameLabels, npcTokens) {
  const pronounIdx = String(afterTag || '').search(/\b(he|she)\s+said\b/i);
  if (pronounIdx < 0) return null;
  let bestPos = -1;
  let bestSide = null;
  const consider = (name, side) => {
    const pos = attributionSpeechMatchIndex(afterTag, name, { clause: false });
    if (pos >= 0 && pos < pronounIdx && pos > bestPos) {
      bestPos = pos;
      bestSide = side;
    }
  };
  nameLabels.forEach((label) => consider(label, 'player'));
  npcTokens.forEach((n) => consider(n, 'npc'));
  return bestSide;
}

function quoteAttributedToForeignSpeaker(text, quoteIndex, quoteLen, nameLabels, npcTokens) {
  const { beforeClause, afterTag } = attributionRegionsForQuote(text, quoteIndex, quoteLen);
  const afterKnown = dominantAttributionSide(afterTag, nameLabels, npcTokens, { clause: false });
  if (afterKnown.side) return false;
  if (/\b(he|she)\s+said\b/i.test(afterTag)) return false;
  const lead = leadInAttributionText(beforeClause);
  if (leadAttributesForeignSpeaker(lead, nameLabels, npcTokens)) return true;
  const combined = `${afterTag} ${lead}`.trim();
  if (!combined) return false;
  const known = dominantAttributionSide(combined, nameLabels, npcTokens, { clause: true });
  if (known.side) return false;
  const foreign = findForeignSpeechAttribution(combined, nameLabels, npcTokens);
  return Boolean(foreign);
}

function attributionSpeakerSideForQuote(text, quoteIndex, quoteLen, nameLabels, npcTokens) {
  if (quoteAttributedToForeignSpeaker(text, quoteIndex, quoteLen, nameLabels, npcTokens)) return null;
  const { beforeClause, afterTag } = attributionRegionsForQuote(text, quoteIndex, quoteLen);
  const lead = leadInAttributionText(beforeClause);
  const namedBeforePronoun = namedAttributionBeforePronoun(afterTag, nameLabels, npcTokens);
  if (namedBeforePronoun) return namedBeforePronoun;
  const afterResult = dominantAttributionSide(afterTag, nameLabels, npcTokens, { clause: false });
  if (afterResult.side) return afterResult.side;
  if (/\b(he|she)\s+said\b/i.test(afterTag)) {
    return dominantAttributionSide(lead, nameLabels, npcTokens, { clause: true }).side;
  }
  return dominantAttributionSide(lead, nameLabels, npcTokens, { clause: true }).side;
}

function playerSaidInAttributionWindow(near, nameLabels) {
  return nameLabels.some((label) => attributionSpeechByName(near, label));
}

function stripQuotedRegions(s) {
  return String(s || '').replace(/["""][^"""]*["""]/g, '. ');
}

function indexInsideQuotes(text, index) {
  let inQuote = false;
  const s = String(text || '');
  for (let i = 0; i < index && i < s.length; i++) {
    const ch = s[i];
    if (ch === '"' || ch === '\u201c' || ch === '\u201d') inQuote = !inQuote;
  }
  return inQuote;
}

function matchOutsideQuotes(text, re) {
  const s = String(text || '');
  const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
  const globalRe = new RegExp(re.source, flags);
  let m;
  while ((m = globalRe.exec(s)) !== null) {
    if (m.index != null && !indexInsideQuotes(s, m.index)) return m;
    if (m.index === globalRe.lastIndex) globalRe.lastIndex++;
  }
  return null;
}

function attributionOutsideQuotes(text, quoteIndex, quoteLen) {
  const beforeRaw = text.slice(Math.max(0, quoteIndex - 140), quoteIndex);
  const before = stripQuotedRegions(beforeRaw).replace(/\s+/g, ' ').trim();
  const afterTail = text.slice(quoteIndex + quoteLen, quoteIndex + quoteLen + 40);
  return { before, afterTail, near: `${before} ${afterTail}`.trim() };
}

function clausesBeforeQuote(before) {
  const trimmed = String(before || '').trim();
  if (!trimmed) return [];
  return trimmed.split(/(?<=[.!?])\s+/).filter(Boolean);
}

const CLAUSE_SUBJECT_VERBS = '(looked|leaned|said|mutters|muttered|frowned|stared|asked|stepped|turned|watched|swallowed|glared|nodded|answered|opened|waited|sighed|sighs|whispered|whispers)';

function nameActsInClause(clause, name) {
  if (!name || !clause) return false;
  return new RegExp(`\\b${escapeRe(String(name))}\\b[^.]{0,48}\\b${CLAUSE_SUBJECT_VERBS}\\b`, 'i').test(clause);
}

function nameOnlyObjectInClause(clause, name) {
  if (!name || !clause) return false;
  if (nameActsInClause(clause, name)) return false;
  return new RegExp(`\\b(at|for|to|with|around|near)\\s+${escapeRe(String(name))}\\b`, 'i').test(clause);
}

function pronounQuoteSpeakerSide(text, quoteIndex, quoteLen, playerLabels, npcFirst, participantFull) {
  const { before, afterTail } = attributionOutsideQuotes(text, quoteIndex, quoteLen);
  if (!/\b(he|she)\s+said\b/i.test(afterTail)) return null;
  const names = playerNameLabelsOnly(playerLabels);
  const npcTokens = [participantFull, npcFirst].filter(Boolean);
  const attributed = attributionSpeakerSideForQuote(text, quoteIndex, quoteLen, names, npcTokens);
  if (attributed) return attributed;

  const { beforeClause } = attributionRegionsForQuote(text, quoteIndex, quoteLen);
  const lead = leadInAttributionText(beforeClause);
  if (leadAttributesForeignSpeaker(lead, names, npcTokens)) return null;

  const nearest = clausesBeforeQuote(before).slice(-1);
  const clause = nearest[0];
  if (!clause) return null;
  const playerActs = names.some((n) => nameActsInClause(clause, n));
  const npcActs = npcTokens.some((n) => nameActsInClause(clause, n));
  const playerObjectOnly = names.some((n) => nameOnlyObjectInClause(clause, n));
  const playerMentioned = names.some((n) => new RegExp(`\\b${escapeRe(String(n))}\\b`, 'i').test(clause));
  const npcMentioned = npcTokens.some((n) => new RegExp(`\\b${escapeRe(String(n))}\\b`, 'i').test(clause));
  if (playerActs && !npcActs) return 'player';
  if (npcActs && (!playerActs || playerObjectOnly)) return 'npc';
  if (playerActs && npcActs) return null;
  if (playerMentioned || npcMentioned) return null;
  return null;
}

function playerOwnsAttributedQuote(text, quoteIndex, quoteLen, quoteText, playerLabels, npcFirst, participantFull) {
  const names = playerNameLabelsOnly(playerLabels);
  const npcTokens = npcAttributionTokens(npcFirst, [participantFull]);
  const attributed = attributionSpeakerSideForQuote(text, quoteIndex, quoteLen, names, npcTokens);
  if (attributed === 'player') return true;
  if (attributed === 'npc') return false;
  const side = pronounQuoteSpeakerSide(text, quoteIndex, quoteLen, playerLabels, npcFirst, participantFull);
  if (side === 'player') return true;
  if (side === 'npc') return false;
  if (/^\s*(I|I'm|I am|my)\b/i.test(String(quoteText || ''))) return false;
  return false;
}

function pronounQuoteIsNpc(text, quoteIndex, quoteLen, npcFirst, playerLabels, participantFull) {
  return pronounQuoteSpeakerSide(text, quoteIndex, quoteLen, playerLabels, npcFirst, participantFull) === 'npc';
}

export function synthesizeNpcReplyFromNarrative(narrative, participants, playerLabels) {
  const text = String(narrative || '').trim();
  if (!text) return null;
  const who = participants?.[0];
  if (!who) return null;
  const first = who.split(/\s+/)[0];
  const quotes = [...text.matchAll(/["""]([^"""]{4,220})["""]/g)];
  for (let i = quotes.length - 1; i >= 0; i--) {
    const quoteText = quotes[i][1];
    const idx = quotes[i].index;
    const qLen = quotes[i][0].length;
    const names = playerNameLabelsOnly(playerLabels);
    const npcTok = npcAttributionTokens(first, participants);
    if (quoteAttributedToForeignSpeaker(text, idx, qLen, names, npcTok)) continue;
    if (playerOwnsAttributedQuote(text, idx, qLen, quoteText, playerLabels, first, who)) continue;
    if (narrativeAttributesQuoteToNpc(text, idx, qLen, first, playerLabels, participants)) {
      return { speaker: who, text: quoteText.trim() };
    }
    if (participants.length === 1 && pronounQuoteIsNpc(text, idx, qLen, first, playerLabels, who)) {
      return { speaker: who, text: quoteText.trim() };
    }
  }
  return null;
}

export function conversationSuggestionsFromGm(gmResponse) {
  const c = gmResponse?.conversation;
  return (c?.suggestions || gmResponse?.suggestions || []).map(s => String(s).trim()).filter(Boolean);
}

/** Keep economy / quest / NPC updates from the first GM answer when repair only fixes dialogue. */
export function mergeGmRepairResponse(original, repaired) {
  if (!repaired || typeof repaired !== 'object') return original;
  return {
    ...original,
    narrative: repaired.narrative || original.narrative,
    conversation: repaired.conversation || original.conversation,
    image_prompt: repaired.image_prompt || original.image_prompt,
    suggestions: repaired.suggestions || original.suggestions
  };
}

/**
 * Full merge path for tests: GM echoes an old NPC line does not satisfy the player.
 */
export function resolveConversationLines(prevLines, incoming, playerLabels, participants, narrative = '') {
  let merged = mergeConversationLines(prevLines, incoming, { playerLabels, participants });
  const hadNewNpc = incomingAddsNewNpcReply(incoming, prevLines, playerLabels, participants);
  let needsNpcReply = conversationNeedsNpcReply(merged, playerLabels);
  if (needsNpcReply && !hadNewNpc && narrative) {
    const synth = synthesizeNpcReplyFromNarrative(narrative, participants, playerLabels);
    if (synth) {
      merged = mergeConversationLines(merged, [synth], { playerLabels, participants });
      needsNpcReply = conversationNeedsNpcReply(merged, playerLabels);
    }
  }
  return { merged, needsNpcReply, hadNewNpc };
}