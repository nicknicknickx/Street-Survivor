import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeConversationLines,
  conversationNeedsNpcReply,
  filterPlayerSuggestions,
  isNarrationSuggestion,
  compactGmHistoryText,
  gmConversationHasNpcReply,
  incomingAddsNewNpcReply,
  getPlayerNameLabels,
  synthesizeNpcReplyFromNarrative,
  resolveConversationLines,
  mergeGmRepairResponse,
  isConversationEndCommand,
  isConversationReplyTurn,
  buildConversationContextPayload,
  conversationStillActive,
  gmExplicitlyEndedConversation,
  shouldRunConversationRepair,
  conversationSuggestionsFromGm
} from './conversation.js';

const grantLabels = getPlayerNameLabels({ firstName: 'Grant' });
const participants = ['Elias Thorn'];

test('mergeConversationLines skips duplicate NPC loop lines', () => {
  const prev = [
    { speaker: 'Elias Thorn', text: 'I was lost in the woods after the storm.' },
    { speaker: 'Grant', text: 'Who are you?' },
    { speaker: 'Elias Thorn', text: 'I was lost in the woods after the storm.' }
  ];
  const incoming = [
    { speaker: 'Elias Thorn', text: 'I was lost in the woods after the storm.' }
  ];
  const merged = mergeConversationLines(prev, incoming, {
    playerLabels: grantLabels,
    participants
  });
  assert.equal(merged.length, 3);
});

test('Elias loop: echoed opening is not a valid NPC reply', () => {
  const opening = 'I was lost in the woods. A branch fell on me and I bled all night.';
  const prev = [
    { speaker: 'Elias Thorn', text: opening },
    { speaker: 'Grant', text: 'That story does not add up.' }
  ];
  const incoming = [{ speaker: 'Elias Thorn', text: opening }];
  assert.equal(incomingAddsNewNpcReply(incoming, prev, grantLabels, participants), false);
  assert.equal(
    gmConversationHasNpcReply({ conversation: { lines: incoming } }, grantLabels, participants, prev),
    false
  );
  const { merged, needsNpcReply } = resolveConversationLines(prev, incoming, grantLabels, participants, '');
  assert.equal(merged[merged.length - 1].speaker, 'Grant');
  assert.equal(needsNpcReply, true);
});

test('mergeConversationLines appends new NPC reply', () => {
  const prev = [
    { speaker: 'Elias Thorn', text: 'Branch fell on me.' },
    { speaker: 'Grant', text: 'That story does not add up.' }
  ];
  const incoming = [{ speaker: 'Elias Thorn', text: 'I know it sounds thin, but the blood was real.' }];
  const merged = mergeConversationLines(prev, incoming, {
    playerLabels: grantLabels,
    participants
  });
  assert.equal(merged.length, 3);
  assert.equal(merged[2].text.includes('blood'), true);
});

test('conversationNeedsNpcReply when player spoke last', () => {
  const lines = [
    { speaker: 'Elias', text: 'Hi.' },
    { speaker: 'Grant', text: 'Explain yourself.' }
  ];
  assert.equal(conversationNeedsNpcReply(lines, grantLabels), true);
});

test('first-name NPC speaker counts as participant reply', () => {
  const prev = [{ speaker: 'Grant', text: 'Hello?' }];
  const incoming = [{ speaker: 'Elias', text: 'I heard you — give me a second.' }];
  assert.equal(
    incomingAddsNewNpcReply(incoming, prev, grantLabels, participants),
    true
  );
});

test('player wound questions stay as valid suggestions', () => {
  const ok = 'Can you show me the wound and tell me how it happened?';
  assert.equal(isNarrationSuggestion(ok, participants, 'Grant'), false);
  assert.ok(filterPlayerSuggestions([ok, 'You examine the wound carefully'], { playerFirst: 'Grant', participants }).includes(ok));
});

test('mergeGmRepairResponse keeps stats from original', () => {
  const orig = { narrative: 'a', stats_update: { money: 5 }, quest_updates: [{ id: 'q' }] };
  const repaired = { narrative: 'b', conversation: { active: true, lines: [] } };
  const m = mergeGmRepairResponse(orig, repaired);
  assert.equal(m.stats_update.money, 5);
  assert.equal(m.quest_updates.length, 1);
  assert.equal(m.narrative, 'b');
});

test('filterPlayerSuggestions rejects scene narration chips including You examine', () => {
  const bad = [
    'Grant demands Elias to uncover the wound',
    'Elias slowly removes the cloth revealing the injury',
    'You examine the wound carefully'
  ];
  const good = [
    'I do not believe you — show me the injury.',
    'What happened after the branch hit you?',
    'Why were you out here alone?'
  ];
  const filtered = filterPlayerSuggestions([...bad, ...good], {
    playerFirst: 'Grant',
    participants
  });
  assert.ok(!filtered.some(s => s.includes('Elias slowly')));
  assert.ok(!filtered.some(s => s.includes('Grant demands')));
  assert.ok(!filtered.some(s => /You examine the wound/i.test(s)));
  assert.ok(filtered.some(s => s.startsWith('I do not')));
  assert.equal(isNarrationSuggestion('You examine the wound carefully', participants, 'Grant'), true);
});

test('compactGmHistoryText retains conversation tail', () => {
  const s = compactGmHistoryText({
    narrative: 'x',
    conversation: {
      active: true,
      participants: ['A'],
      lines: [{ speaker: 'A', text: 'one' }, { speaker: 'B', text: 'two' }]
    }
  });
  assert.ok(s.includes('conversation'));
  assert.ok(s.includes('one'));
});

test('buildConversationContextPayload last_player is player line only', () => {
  const payload = buildConversationContextPayload({
    active: true,
    participants: ['Elias Thorn'],
    lines: [
      { speaker: 'Grant', text: 'What happened?' },
      { speaker: 'Elias Thorn', text: 'Storm hit.' }
    ]
  }, { playerLabels: grantLabels });
  assert.equal(payload.last_player, 'What happened?');
});

test('conversation end is not a reply turn', () => {
  assert.equal(isConversationEndCommand('[CONVERSATION END] Player ends the conversation.'), true);
  assert.equal(isConversationReplyTurn('[CONVERSATION END] Player ends the conversation.'), false);
  assert.equal(isConversationReplyTurn('[CONVERSATION] Player says: "hi"'), true);
});

test('synthesizeNpcReplyFromNarrative requires attributed speech', () => {
  const line = synthesizeNpcReplyFromNarrative(
    'Elias Thorn swallowed. "The storm washed the path away," he said.',
    participants,
    grantLabels
  );
  assert.ok(line);
  assert.equal(line.speaker, 'Elias Thorn');
  assert.equal(
    synthesizeNpcReplyFromNarrative('The wind was cold and the trees creaked.', participants, grantLabels),
    null
  );
});

test('omitted conversation is not treated as ended', () => {
  assert.equal(gmExplicitlyEndedConversation({ narrative: 'x' }), false);
  assert.equal(conversationStillActive({ narrative: 'x' }), true);
  assert.equal(
    shouldRunConversationRepair({ narrative: 'x' }, '[CONVERSATION] Player says: "hi"', true),
    true
  );
  assert.equal(
    shouldRunConversationRepair({ conversation: { end: true } }, '[CONVERSATION] Player says: "hi"', true),
    false
  );
});

test('conversationSuggestionsFromGm prefers repaired conversation object', () => {
  const gm = {
    conversation: { suggestions: ['old chip'] },
    suggestions: ['should not win']
  };
  const repaired = {
    conversation: { suggestions: ['Fresh reply A', 'Fresh reply B'] }
  };
  const merged = mergeGmRepairResponse(gm, repaired);
  const chips = conversationSuggestionsFromGm(merged);
  assert.deepEqual(chips, ['Fresh reply A', 'Fresh reply B']);
});

test('NPC first-person quote with he said is synthesized', () => {
  const line = synthesizeNpcReplyFromNarrative(
    'Elias Thorn looked away. "I was never there that night," he said.',
    participants,
    grantLabels
  );
  assert.ok(line);
  assert.equal(line.speaker, 'Elias Thorn');
  assert.match(line.text, /never there/i);
});

test('player pronoun narration does not become NPC reply', () => {
  const narr = 'Grant stared hard. "I already told you the truth," he said.';
  const line = synthesizeNpcReplyFromNarrative(narr, participants, grantLabels);
  assert.equal(line, null);
});

test('NPC reply survives when player is addressed in lead-in', () => {
  const narr = 'Elias Thorn looked at Grant. "Grant, I was never there that night," he said.';
  const line = synthesizeNpcReplyFromNarrative(narr, participants, grantLabels);
  assert.ok(line);
  assert.equal(line.speaker, 'Elias Thorn');
  assert.match(line.text, /never there/i);
});

test('player quote after earlier NPC mention is not stolen', () => {
  const narr = 'Elias Thorn frowned. Grant stepped closer. "I need answers right now," he said.';
  const line = synthesizeNpcReplyFromNarrative(narr, participants, grantLabels);
  assert.equal(line, null);
});

test('quoted dialogue does not decide pronoun speaker', () => {
  const npcLine = synthesizeNpcReplyFromNarrative(
    'Elias looked away. "Grant said he would wait," he said.',
    participants,
    grantLabels
  );
  assert.ok(npcLine);
  assert.equal(npcLine.speaker, 'Elias Thorn');
  const stolen = synthesizeNpcReplyFromNarrative(
    'Grant stepped closer. "Elias said the path was gone," he said.',
    participants,
    grantLabels
  );
  assert.equal(stolen, null);
});

test('unclear pronoun speaker is not guessed as NPC', () => {
  assert.equal(
    synthesizeNpcReplyFromNarrative('The door opened for Grant. "I need answers," he said.', participants, grantLabels),
    null
  );
  assert.equal(
    synthesizeNpcReplyFromNarrative('Grant watched Elias frown. "I need answers," he said.', participants, grantLabels),
    null
  );
  assert.equal(
    synthesizeNpcReplyFromNarrative(
      'Grant stepped closer. Then the room went quiet. "I need answers," he said.',
      participants,
      grantLabels
    ),
    null
  );
});

test('stripQuotedRegions preserves sentence boundaries in narration', () => {
  const line = synthesizeNpcReplyFromNarrative(
    'Elias said, "Wait." Grant stepped closer. "I need answers," he said.',
    participants,
    grantLabels
  );
  assert.ok(!line || !/I need answers/i.test(line.text));
});

test('nearest clause named speaker without listed verb is unclear', () => {
  const line = synthesizeNpcReplyFromNarrative(
    'Elias stepped closer. Grant sighed. "I need answers," he said.',
    participants,
    grantLabels
  );
  assert.equal(line, null);
});

test('player whispered line is not synthesized as NPC reply', () => {
  assert.equal(
    synthesizeNpcReplyFromNarrative(
      'Elias waited while Grant whispered, "I need answers right now."',
      participants,
      grantLabels
    ),
    null
  );
  assert.equal(
    synthesizeNpcReplyFromNarrative(
      'Elias said nothing. Grant whispered, "Stay back from the door."',
      participants,
      grantLabels
    ),
    null
  );
});

test('matchOutsideQuotes skips in-quote matches for later narration', () => {
  const line = synthesizeNpcReplyFromNarrative(
    'Grant stared. "Elias said the path was gone," he said. Elias Thorn whispered, "The path is still here."',
    participants,
    grantLabels
  );
  assert.ok(line);
  assert.equal(line.speaker, 'Elias Thorn');
  assert.match(line.text, /still here/i);
});

test('NPC lead-in address case still synthesizes', () => {
  const line = synthesizeNpcReplyFromNarrative(
    'Elias Thorn looked at Grant. "Grant, I was never there," he said.',
    participants,
    grantLabels
  );
  assert.ok(line);
  assert.equal(line.speaker, 'Elias Thorn');
});

test('later sentence speech tag does not override quote speaker', () => {
  assert.equal(
    synthesizeNpcReplyFromNarrative(
      'Grant stepped closer. "I need answers right now," he said. Then Elias said nothing else.',
      participants,
      grantLabels
    ),
    null
  );
  const eliasLine = synthesizeNpcReplyFromNarrative(
    'Elias looked away. "I was never there," Elias said. Grant said, "I do not believe you."',
    participants,
    grantLabels
  );
  assert.ok(eliasLine);
  assert.equal(eliasLine.speaker, 'Elias Thorn');
  assert.match(eliasLine.text, /never there/i);
});

test('named tag before pronoun in same after segment attributes NPC', () => {
  const line = synthesizeNpcReplyFromNarrative(
    '"I was never there that night," Elias said, though he said it quietly.',
    participants,
    grantLabels
  );
  assert.ok(line);
  assert.equal(line.speaker, 'Elias Thorn');
  assert.match(line.text, /never there/i);
});

test('comma then said after addressed NPC does not steal player quote', () => {
  assert.equal(
    synthesizeNpcReplyFromNarrative(
      'Grant looked at Elias, then said, "I need answers."',
      participants,
      grantLabels
    ),
    null
  );
});

test('comma aside before said still attributes NPC quote', () => {
  const line = synthesizeNpcReplyFromNarrative(
    'Elias, frowning, said, "I was never there that night."',
    participants,
    grantLabels
  );
  assert.ok(line);
  assert.equal(line.speaker, 'Elias Thorn');
  assert.match(line.text, /never there/i);
});

test('relative who said after preposition still credits player', () => {
  assert.equal(
    synthesizeNpcReplyFromNarrative(
      'Elias turned to Grant, who said, "I need answers."',
      participants,
      grantLabels
    ),
    null
  );
});

test('after-quote who aside still attributes NPC', () => {
  const line = synthesizeNpcReplyFromNarrative(
    '"I was never there that night," Elias, who was shaking, said.',
    participants,
    grantLabels
  );
  assert.ok(line);
  assert.equal(line.speaker, 'Elias Thorn');
  assert.match(line.text, /never there/i);
});

test('third-party while clause does not steal quote for participant NPC', () => {
  assert.equal(
    synthesizeNpcReplyFromNarrative(
      'Elias watched the door while Mira said, "Stay back."',
      participants,
      grantLabels
    ),
    null
  );
  assert.equal(
    synthesizeNpcReplyFromNarrative(
      'Elias waited, Mira said, "Stay back."',
      participants,
      grantLabels
    ),
    null
  );
});

test('player addressed in lead-in does not block NPC said synthesis', () => {
  const line = synthesizeNpcReplyFromNarrative(
    'Elias looked at Grant and said, "Not tonight."',
    participants,
    grantLabels
  );
  assert.ok(line);
  assert.equal(line.speaker, 'Elias Thorn');
  assert.match(line.text, /Not tonight/i);
});

test('as lead-in still attributes NPC quote', () => {
  const frowned = synthesizeNpcReplyFromNarrative(
    'Elias frowned as he said, "Not tonight."',
    participants,
    grantLabels
  );
  assert.ok(frowned);
  assert.equal(frowned.speaker, 'Elias Thorn');
  const nodded = synthesizeNpcReplyFromNarrative(
    'Elias nodded as well and said, "Not tonight."',
    participants,
    grantLabels
  );
  assert.ok(nodded);
  assert.equal(nodded.speaker, 'Elias Thorn');
});

test('foreign while speaker plus pronoun tag does not credit scene NPC', () => {
  assert.equal(
    synthesizeNpcReplyFromNarrative(
      'Elias watched the door while Mira said, "Stay back," she said.',
      participants,
      grantLabels
    ),
    null
  );
});

test('explicit after-quote tag wins over earlier foreign speech', () => {
  const line = synthesizeNpcReplyFromNarrative(
    'Mira said the door was locked. "Not tonight," Elias said.',
    participants,
    grantLabels
  );
  assert.ok(line);
  assert.equal(line.speaker, 'Elias Thorn');
  assert.match(line.text, /Not tonight/i);
});

test('unquoted said narration is not synthesized as dialogue', () => {
  assert.equal(
    synthesizeNpcReplyFromNarrative(
      'Elias said the storm had washed the path away and he was still bleeding.',
      participants,
      grantLabels
    ),
    null
  );
  assert.equal(
    synthesizeNpcReplyFromNarrative(
      'Elias said the path was gone. Grant answered, "Show me the wound."',
      participants,
      grantLabels
    ),
    null
  );
});

test('said fallback runs when quote is not clearly NPC speech', () => {
  const narr = 'Grant stared. "I already told you the truth," he said. Elias Thorn muttered, "Fine — your call."';
  const line = synthesizeNpcReplyFromNarrative(narr, participants, grantLabels);
  assert.ok(line);
  assert.equal(line.speaker, 'Elias Thorn');
  assert.match(line.text, /Fine/i);
});