import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeConversationLines,
  conversationNeedsNpcReply,
  filterPlayerSuggestions,
  isNarrationSuggestion,
  compactGmHistoryText,
  gmConversationHasNpcReply,
  getPlayerNameLabels,
  synthesizeNpcReplyFromNarrative
} from './conversation.js';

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
    playerLabels: getPlayerNameLabels({ firstName: 'Grant' }),
    participants: ['Elias Thorn']
  });
  assert.equal(merged.length, 3);
});

test('mergeConversationLines appends new NPC reply', () => {
  const prev = [
    { speaker: 'Elias Thorn', text: 'Branch fell on me.' },
    { speaker: 'Grant', text: 'That story does not add up.' }
  ];
  const incoming = [{ speaker: 'Elias Thorn', text: 'I know it sounds thin, but the blood was real.' }];
  const merged = mergeConversationLines(prev, incoming, {
    playerLabels: getPlayerNameLabels({ firstName: 'Grant' }),
    participants: ['Elias Thorn']
  });
  assert.equal(merged.length, 3);
  assert.equal(merged[2].text.includes('blood'), true);
});

test('conversationNeedsNpcReply when player spoke last', () => {
  const lines = [
    { speaker: 'Elias', text: 'Hi.' },
    { speaker: 'Grant', text: 'Explain yourself.' }
  ];
  assert.equal(conversationNeedsNpcReply(lines, getPlayerNameLabels({ firstName: 'Grant' })), true);
});

test('filterPlayerSuggestions rejects scene narration chips', () => {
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
    participants: ['Elias Thorn']
  });
  assert.ok(!filtered.some(s => s.includes('Elias slowly')));
  assert.ok(!filtered.some(s => s.includes('Grant demands')));
  assert.ok(filtered.some(s => s.startsWith('I do not')));
});

test('isNarrationSuggestion detects third-person beats', () => {
  assert.equal(isNarrationSuggestion('Mara opens the door slowly', ['Mara'], 'Alex'), true);
  assert.equal(isNarrationSuggestion('Can we talk about the money?', ['Mara'], 'Alex'), false);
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

test('gmConversationHasNpcReply detects NPC line', () => {
  const labels = getPlayerNameLabels({ firstName: 'Grant' });
  assert.equal(
    gmConversationHasNpcReply(
      { conversation: { lines: [{ speaker: 'Grant', text: 'hi' }, { speaker: 'Elias Thorn', text: 'hey' }] } },
      labels,
      ['Elias Thorn']
    ),
    true
  );
});

test('synthesizeNpcReplyFromNarrative pulls quoted speech', () => {
  const line = synthesizeNpcReplyFromNarrative(
    'Elias Thorn swallowed. "The storm washed the path away," he said.',
    ['Elias Thorn'],
    getPlayerNameLabels({ firstName: 'Grant' })
  );
  assert.ok(line);
  assert.equal(line.speaker, 'Elias Thorn');
  assert.ok(line.text.includes('storm'));
});