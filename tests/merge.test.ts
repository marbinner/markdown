import { test } from 'node:test'
import assert from 'node:assert/strict'
import { merge } from '../src/notebook/merge.ts'

const note = '# Lemma\n\nFirst paragraph.\n\nSecond paragraph.\n'

test('edits in different places are combined', () => {
  const mine = note.replace('# Lemma', '# Lemma of Zorn')
  const theirs = note + '\nAdded on the phone.\n'
  assert.equal(merge(note, mine, theirs), mine + '\nAdded on the phone.\n')
  assert.equal(merge(note, theirs, mine), mine + '\nAdded on the phone.\n')
  assert.equal(
    merge(note, note.replace('First paragraph.\n\n', ''), theirs),
    '# Lemma\n\nSecond paragraph.\n\nAdded on the phone.\n',
  )
})

test('edits to the same line, neighbouring lines or the same spot are left to a person', () => {
  const edit = (from: string, to: string) => note.replace(from, to)
  assert.equal(merge(note, edit('First', 'Final'), edit('paragraph', 'section')), undefined)
  assert.equal(merge('a\nb\nc', 'A\nb\nc', 'a\nB\nc'), undefined)
  assert.equal(merge('a\nb\nc', 'A\nb\nc', 'a\nb\nC'), 'A\nb\nC')
  assert.equal(merge(note, note + 'mine', note + 'theirs'), undefined)
  assert.equal(merge(note, '', note + 'more'), undefined)
  // Growing one text into another must not repeat it.
  assert.equal(merge('', 'one', 'one two'), undefined)
})

test('the same edit on both sides is kept once', () => {
  const both = note.replace('First', 'Third')
  assert.equal(merge(note, both, both), both)
  assert.equal(merge(note, both, both + 'More'), both + 'More')
  assert.equal(merge('a\nb\nb\nc', 'a\nb\nc', 'a\nb\nc\nd'), 'a\nb\nc\nd')
})

test('Windows line endings do not count as edits', () => {
  assert.equal(merge('a\r\nb\r\nc\r\n', 'A\nb\nc\n', 'a\r\nb\r\nc\r\nd\r\n'), 'A\nb\nc\nd\n')
})

test('notes with a huge number of different lines are not combined', () => {
  const lines = Array.from({ length: 60000 }, (_, i) => 'Line ' + i)
  assert.equal(merge(lines.join('\n'), 'New\n' + lines.join('\n'), lines.slice(1).join('\n')), undefined)
  const large = lines.slice(0, 50000)
  assert.equal(
    merge(large.join('\n'), ['New', ...large].join('\n'), [...large, 'End'].join('\n')),
    ['New', ...large, 'End'].join('\n'),
  )
})

// A small repeatable random generator, so that a failure can be run again.
function random(seed: number) {
  return (limit: number) => {
    seed = (seed * 48271) % 2147483647
    return seed % limit
  }
}

type Range = { from: number; to: number; lines: string[] }
// Replace a few separate ranges of lines. Each new line is unique.
function edited(base: string[], label: string, pick: (limit: number) => number) {
  const ranges: Range[] = []
  for (let at = pick(4); at <= base.length && ranges.length < 4;) {
    const to = Math.min(base.length, at + pick(3))
    const added = pick(3) + (to === at ? 1 : 0)
    const lines = Array.from({ length: added }, (_, i) => `${label} ${ranges.length}.${i}`)
    ranges.push({ from: at, to, lines })
    at = to + 1 + pick(8)
  }
  const text = [...base]
  for (const { from, to, lines } of ranges.toReversed()) text.splice(from, to - from, ...lines)
  return { ranges, text }
}

test('random edits are either all present once or reported as a conflict', () => {
  let combined = 0
  let needless = 0
  for (let seed = 1; seed <= 5000; seed++) {
    const pick = random(seed)
    const base = Array.from({ length: pick(24) }, (_, i) => 'base ' + i)
    const mine = edited(base, 'mine', pick)
    const theirs = edited(base, 'theirs', pick)
    const result = merge(base.join('\n'), mine.text.join('\n'), theirs.text.join('\n'))
    const clash = mine.ranges.some((a) => theirs.ranges.some((b) => a.from <= b.to && b.from <= a.to))
    // An empty text still has one empty line, so there the edits always meet.
    if (!base.length) continue
    if (result === undefined) {
      const identical = mine.text.join('\n') === theirs.text.join('\n')
      assert.ok(!identical, 'seed ' + seed)
      if (!clash) needless++
      continue
    }
    combined++
    const lines = result.split('\n').filter((line) => line)
    assert.equal(new Set(lines).size, lines.length, 'a line appears twice for seed ' + seed)
    const kept = new Set(lines)
    for (const [own, other] of [
      [mine.text, theirs.text],
      [theirs.text, mine.text],
    ]) {
      // Each version reappears in its own order, apart from what the other deleted.
      const deleted = new Set(base.filter((line) => !other.includes(line)))
      assert.deepEqual(
        lines.filter((line) => own.includes(line)),
        own.filter((line) => !deleted.has(line)),
        'seed ' + seed,
      )
      for (const line of deleted) assert.ok(!kept.has(line), 'a deleted line came back for seed ' + seed)
    }
  }
  assert.ok(combined > 500, 'only ' + combined + ' of the random edits could be combined')
  // The diff is sometimes a little coarser than the edits, which is safe.
  assert.ok(needless < 10, needless + ' needless conflicts')
})

test('texts full of repeated lines keep every new line and stay symmetric', () => {
  const words = ['', '', '- [ ] todo', '$$', '---']
  let combined = 0
  for (let seed = 1; seed <= 5000; seed++) {
    const pick = random(seed)
    const base = Array.from({ length: 1 + pick(24) }, () => words[pick(words.length)])
    const mine = edited(base, 'mine', pick)
    const theirs = edited(base, 'theirs', pick)
    const texts = [mine, theirs].map(({ text }) => text.join('\n'))
    const result = merge(base.join('\n'), texts[0], texts[1])
    assert.equal(result, merge(base.join('\n'), texts[1], texts[0]), 'seed ' + seed)
    if (result === undefined) continue
    combined++
    const lines = result.split('\n')
    const added = [...mine.ranges, ...theirs.ranges].flatMap((range) => range.lines)
    for (const line of added)
      assert.equal(lines.filter((other) => other === line).length, 1, line + ', seed ' + seed)
  }
  assert.ok(combined > 500, 'only ' + combined + ' of the random edits could be combined')
})
