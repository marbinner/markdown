import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindings, commandIds, commandSearch, exNames, registerPlugins } from '../src/core/commands.ts'
import { plugins } from '../src/plugins/index.ts'

registerPlugins(plugins)
const search = commandSearch(bindings)

test('the palette ranks natural descriptions, reordered terms and partial words', () => {
  const examples: [string, string][] = [
    ['How do I make my text bigger?', 'larger'],
    ['font size down', 'smaller'],
    ['change the font', 'font'],
    ['latex font', 'font latex'],
    ['source serif', 'font serif'],
    ['plex', 'font ibm'],
    ['jetbrains', 'font jetbrains'],
    ['make the writing column wider', 'wider'],
    ['switch to night mode', 'theme'],
    ['table of contents', 'outline'],
    ['open the file explorer', 'notes'],
    ['turn off vim keybindings', 'togglevim'],
    ['wordwrap', 'togglewrap'],
    ['show raw Markdown', 'source'],
    ['preview math', 'live'],
    ['turn on equation numbers', 'numbered'],
    ['num equat', 'numbered'],
    ['show relative line numbers', 'numbers'],
    ['ask AI', 'agent'],
    ['how much did I spend?', 'usage'],
    ['agent rules', 'instructions'],
    ['draw a flowchart', 'diagram'],
    ['ZIP all my notes', 'export zip'],
    ['save as a PDF', 'export pdf'],
    ['what are the keyboard shortcuts?', 'commands'],
    ['equation numbres', 'numbered'],
    ['keybord shortcuts', 'commands'],
    ['preferenses', 'config'],
    ['tglwrp', 'togglewrap'],
    ['view comments', 'comment'],
    ['comments', 'comment hide'],
    ['review my note', 'feedback'],
    ['comment on my note', 'feedback'],
  ]
  for (const [query, id] of examples) assert.equal(search(query)[0]?.action.execute, id, query)
})

test('the palette distinguishes search scopes, file actions and export formats', () => {
  const examples: [string, string][] = [
    ['find a file', 'open'],
    ['open files', 'open'],
    ['find in this file', 'findtext'],
    ['vim search', 'findtext'],
    ['replace all', 'search'],
    ['find in files', 'grepnotes'],
    ['search in all notes', 'grepnotes'],
    ['find in all files', 'grepnotes'],
    ['delete this note', 'remove'],
    ['restore a deleted note', 'recover'],
    ['save this note', 'write'],
    ['download the current note', 'export md'],
    ['download all my notes', 'export zip'],
  ]
  for (const [query, id] of examples) assert.equal(search(query)[0]?.action.execute, id, query)
})

test('without Vim the palette lists only keys that work and rows that run', () => {
  const plain = commandSearch(bindings, {}, false)
  const rows = plain('')
  assert.ok(rows.length > 40)
  for (const { action } of rows) {
    assert.ok(action.execute, action.label)
    for (const key of action.keys) assert.match(key, /^(Ctrl|Alt) /, action.label)
  }
  assert.equal(plain('find a file')[0].action.execute, 'open')
  assert.deepEqual(plain('find a file')[0].action.keys, ['Ctrl O'])
  assert.deepEqual(plain('new note')[0].action.keys, [])
  for (const [query, id] of [
    ['undo', 'undo'],
    ['Ctrl Z', 'undo'],
    ['redo', 'redo'],
    ['bottom of page', 'end'],
    ['delete line', 'deleteline'],
    ['turn on vim', 'togglevim'],
  ])
    assert.equal(plain(query)[0].action.execute, id, query)
})

test('the palette runs undo, redo and other simple edits with Vim, too', () => {
  for (const [query, id, key] of [
    ['undo', 'undo', 'u'],
    ['redo', 'redo', 'Ctrl R'],
    ['delete line', 'deleteline', 'dd'],
    ['jump to start', 'start', 'gg'],
    ['bottom of page', 'end', 'G'],
  ]) {
    const [{ action }] = search(query)
    assert.equal(action.execute, id, query)
    assert.deepEqual(action.keys, [key])
  }
})

test('search phrases preserve original shortcuts, reference rows and label offsets', () => {
  assert.equal(search('')[0].action.execute, 'agent')
  for (const id of commandIds()) assert.equal(search(id)[0]?.action.execute, id, id)
  assert.equal(search(':settings')[0].action.execute, 'config')
  assert.equal(search('Control-Shift-F')[0].action.execute, 'grepnotes')
  assert.equal(search('Ctrl F')[0].action.execute, 'findtext')
  assert.equal(search('scroll chat up')[0].action.keys[0], 'Ctrl U')
  assert.equal(search('scroll chat down')[0].action.keys[0], 'Ctrl D')
  assert.equal(search('command p')[0].action.execute, 'commands')
  assert.equal(search('go to next heading')[0].action.execute, undefined)
  assert.equal(search('go to next heading')[0].action.keys[0], 'Alt ↑ / ↓')
  assert.equal(exNames.has('night mode'), false)
  const custom = commandSearch({ ...bindings, theme: 'zz' })
  assert.equal(custom('night mode')[0].action.keys[0], 'Space zz')
  assert.equal(custom('Space zz')[0].action.execute, 'theme')
  const [match] = search('bigger text')
  assert.equal(match.positions.map((pos) => match.label[pos]).join(''), 'text')
  assert.deepEqual(search('zzzzzzzz unrelated'), [])
})
