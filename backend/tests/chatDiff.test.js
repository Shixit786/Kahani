import test from 'node:test';
import assert from 'node:assert/strict';
import { wordLevelDiff, computeChatDiff } from '../src/lib/chatDiff.js';

test('LCS diff preserves trailing equal words on insertion at start', () => {
  const parts = wordLevelDiff(
    'Kal subah court me milte hain',
    'Please Kal subah court me milte hain'
  );
  assert.deepEqual(parts, [
    { type: 'added', value: 'Please ' },
    { type: 'same', value: 'Kal subah court me milte hain' },
  ]);
});

test('LCS diff handles middle insertion, deletion, and replacement cleanly', () => {
  assert.deepEqual(
    wordLevelDiff('Main complaint wapas nahi lungi', 'Main apni complaint wapas nahi lungi'),
    [
      { type: 'same', value: 'Main ' },
      { type: 'added', value: 'apni ' },
      { type: 'same', value: 'complaint wapas nahi lungi' },
    ]
  );

  assert.deepEqual(
    wordLevelDiff('Agar tune police complaint wapas nahi li', 'Agar tune complaint wapas nahi li'),
    [
      { type: 'same', value: 'Agar tune ' },
      { type: 'removed', value: 'police ' },
      { type: 'same', value: 'complaint wapas nahi li' },
    ]
  );

  assert.deepEqual(wordLevelDiff('Shaam 5 baje milna hai', 'Shaam 6 baje milna hai'), [
    { type: 'same', value: 'Shaam ' },
    { type: 'removed', value: '5' },
    { type: 'added', value: '6' },
    { type: 'same', value: ' baje milna hai' },
  ]);
});

test('computeChatDiff matches same-timestamp messages by sender without cross-matching', () => {
  const orig = [
    { date: '24/10/2026', time: '09:15\u202Fam', sender: 'Rahul', text: 'From Rahul', lineHash: 'h1' },
    { date: '24/10/2026', time: '09:15 am', sender: 'Meena', text: 'From Meena', lineHash: 'h2' },
  ];
  const cp = [
    { date: '24/10/2026', time: '09:15 am', sender: 'Meena', text: 'From Meena edited', lineHash: 'h3' },
    { date: '24/10/2026', time: '09:15 am', sender: 'Rahul', text: 'From Rahul', lineHash: 'h1' },
  ];

  const res = computeChatDiff(orig, cp);
  assert.equal(res.summary.unchanged, 1);
  assert.equal(res.summary.modified, 1);
  assert.equal(res.summary.removed, 0);
  assert.equal(res.summary.added, 0);
  assert.equal(res.aligned[0].original.sender, 'Rahul');
  assert.equal(res.aligned[0].counterpart.sender, 'Rahul');
  assert.equal(res.aligned[1].original.sender, 'Meena');
  assert.equal(res.aligned[1].counterpart.sender, 'Meena');
});

test('large message fallback guard avoids hanging or blowing memory', () => {
  const bigOld = Array.from({ length: 260 }, (_, i) => `old${i}`).join(' ');
  const bigNew = Array.from({ length: 260 }, (_, i) => `new${i}`).join(' ');
  const parts = wordLevelDiff(bigOld, bigNew);
  assert.equal(parts.length, 2);
  assert.equal(parts[0].type, 'removed');
  assert.equal(parts[1].type, 'added');
});
