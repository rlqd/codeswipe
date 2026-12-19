import assert from 'node:assert/strict'
import test from 'node:test'
import { loadSession, serializeSession, exportMarkdown } from './src/lib/metadata.ts'
import { cardStatus, isReviewed, progress, reducer } from './src/lib/review.ts'
import { parseDiff, splitDiff } from './src/lib/diff.ts'
import { cardFiles } from './src/lib/deck.ts'

test('viewed files complete split cards and survive a save without overwriting reviews', () => {
  const diff = ['--- a/a', '+++ b/a', '@@ -0,0 +1,80 @@', ...Array(80).fill('+line')].join('\n')
  const session = loadSession(diff, 'test.diff')
  const cards = session.deck
  assert.ok(cards.length >= 3)
  const comment = { card: cards[0].id, id: 'c', severity: 'question', text: 'Why?', lines: [4, 4], createdAt: new Date().toISOString() }
  let state = reducer(session.review, { type: 'saveComment', comment })
  state = reducer(state, { type: 'accept', card: cards[1].id })
  state = reducer(state, { type: 'setViewed', file: 'a', cards, viewed: true })
  const restored = loadSession(serializeSession(session, state), 'test.codeswipe.json').review
  assert.equal(progress(cards, restored), 1)
  assert.equal(cardStatus(restored, cards[0].id), 'question')
  assert.match(exportMarkdown(session, restored), /a:1/)
  state = reducer(restored, { type: 'setViewed', file: 'a', cards, viewed: false })
  assert.equal(isReviewed(state, cards[0].id), true)
  assert.equal(isReviewed(state, cards[1].id), true)
  assert.equal(isReviewed(state, cards[2].id), false)
})

test('a shared card stays complete while either file is viewed', () => {
  const diff = '--- a/a\n+++ b/a\n@@ -0,0 +1 @@\n+one\n--- a/b\n+++ b/b\n@@ -0,0 +1 @@\n+two'
  const { deck, review } = loadSession(JSON.stringify({ diff, cards: [{ id: 'both', lines: [4, 8] }] }), 'test.codeswipe.json')
  assert.deepEqual(cardFiles(deck[0]), ['a', 'b'])
  const toggle = (state, file, viewed) => reducer(state, { type: 'setViewed', file, cards: deck, viewed })
  const both = toggle(toggle(review, 'a', true), 'b', true)
  const one = toggle(both, 'a', false)
  assert.equal(isReviewed(one, 'both'), true)
  assert.equal(isReviewed(toggle(one, 'b', false), 'both'), false)
})

test('split diff aligns replacements and context without pairing across hunks', () => {
  const rows = parseDiff([
    '--- a/file', '+++ b/file',
    '@@ -1,4 +1,2 @@', '-a', '-b', '+c', ' context', '-d',
    '@@ -10,0 +10,2 @@', '+e', '+f',
  ].join('\n'))
  const pairs = splitDiff(rows)
  assert.deepEqual(pairs.map(({ old, next }) => [old?.text, next?.text]), [
    ['a', 'c'], ['b', undefined], ['context', 'context'],
    ['d', undefined], [undefined, 'e'], [undefined, 'f'],
  ])
  assert.equal(pairs[0].next.idx, rows[2].idx)
  assert.equal(pairs[2].old, pairs[2].next)
})
