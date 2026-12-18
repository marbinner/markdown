import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaults, migrate, parseSettings } from '../src/settings.ts'
import { findFiles, grep } from '../src/search.ts'

test('existing preferences migrate without including credentials or app state', () => {
  const storage: Record<string, string> = {
    vim: 'off',
    relative: 'on',
    scrollSync: 'off',
    theme: 'dark',
    layout: 'split',
    size: '17',
    split: '56.48',
    macros: '\\C = \\mathbb{C}',
    wrap: 'off',
    lastNote: 'x.md',
    token: 'never include this',
  }
  const config = migrate({ getItem: (key) => storage[key] ?? null }, false)
  assert.deepEqual(config, {
    ...defaults(false),
    vim: false,
    lineNumbers: 'relative',
    theme: 'dark',
    layout: 'live',
    fontSize: 17,
    wrap: false,
    macros: [storage.macros],
  })
  assert.deepEqual(parseSettings(JSON.stringify(config), false), config)
})

test('the config accepts partial settings and rejects unknown or unsafe inputs', () => {
  assert.equal(parseSettings('{}', true).vim, false)
  assert.equal(parseSettings('{"keys":{"notes":"l"}}', false).keys.open, 'o')
  for (const value of [
    { token: 'x' },
    { keys: { new: 'f' } },
    { keys: { new: 'fg' } },
    { lineNumbers: 'invalid' },
    { keys: { notes: '<CR>' } },
    { keys: { typo: 'u' } },
    { fontSize: 4 },
    { layout: 'wrong' },
    { macros: ['bad'] },
    { wrap: 'false' },
    { alignment: 'middle' },
    { editorWidth: 50000 },
    { keys: null },
  ])
    assert.throws(() => parseSettings(JSON.stringify(value), false))
  assert.throws(() => parseSettings('{"__proto__":{"vim":true}}', false))
})

test('file search ranks basenames and grep keeps individual line matches', () => {
  const notes = ['Plans/Math notes.md', 'Math/notes.md', 'Math.md'].map((path) => ({
    path,
    text: 'first\r\nNext Proof\nproof',
    cursor: 0,
  }))
  assert.equal(findFiles(notes, 'math')[0].path, 'Math.md')
  assert.equal(findFiles(notes, 'plsmth')[0].path, notes[0].path)
  assert.deepEqual(
    grep(notes, 'proof', 2).map((h) => [h.line, h.column]),
    [
      [2, 5],
      [3, 0],
    ],
  )
  assert.equal(grep(notes, '').length, 0)
})

test('existing layouts and custom bindings survive new live and picker defaults', () => {
  const initial = defaults(false)
  assert.equal(initial.layout, 'live')
  assert.equal(initial.keys.open, 'o')
  assert.equal(initial.keys.live, 'vl')
  const saved = parseSettings(
    JSON.stringify({ layout: 'editor', keys: { notes: 'o', new: 'vlm' } }),
    false,
  )
  assert.equal(saved.layout, 'editor')
  assert.equal(saved.keys.notes, 'o')
  assert.equal(saved.keys.new, 'vlm')
  assert.equal(saved.keys.open, '')
  assert.equal(saved.keys.live, '')
})

test('old preview configurations migrate without losing other settings or custom bindings', () => {
  for (const layout of [
    { layout: 'split' },
    { layout: 'editor', preview: true },
    { layout: 'stack', stackPercent: 58, scrollSync: false },
  ]) {
    const parsed = parseSettings(
      JSON.stringify({
        ...layout,
        previewSide: 'left',
        splitPercent: 52,
        editorWidth: 1040,
        fontSize: 20,
        keys: {
          stack: 'vb',
          zen: 'z',
          preview: 'p',
          split: 'vs',
          flip: 'vf',
          notes: '0',
          findnote: 'f1',
        },
      }),
      false,
    )
    assert.deepEqual(parsed, {
      ...defaults(false),
      layout: 'live',
      editorWidth: 1040,
      fontSize: 20,
      keys: { ...defaults(false).keys, notes: '0', open: 'f1', resetsize: '' },
    })
  }
  assert.equal(
    parseSettings('{"layout":"editor","scrollSync":true,"stackPercent":54}', false).layout,
    'editor',
  )
})

test('old picker shortcuts merge into a single binding and line number preferences survive', () => {
  const saved = parseSettings(
    JSON.stringify({
      keys: { open: 'o', findnote: 'ff', commands: 'a', shortcuts: '?' },
      lineNumbers: true,
      relativeNumbers: false,
    }),
    false,
  )
  assert.deepEqual(saved, defaults(false))
  const custom = parseSettings(
    JSON.stringify({
      keys: { open: 'o', findnote: 'fc', commands: 'a', shortcuts: 'xk', export: 'm' },
      lineNumbers: true,
      relativeNumbers: true,
    }),
    false,
  )
  assert.equal(custom.keys.open, 'fc')
  assert.equal(custom.keys.commands, 'xk')
  assert.equal(custom.lineNumbers, 'relative')
  assert.equal(parseSettings('{"lineNumbers":false,"relativeNumbers":true}', false).lineNumbers, 'off')
  assert.deepEqual(parseSettings(JSON.stringify(custom), false), custom)
})
