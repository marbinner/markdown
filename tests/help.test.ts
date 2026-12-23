import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { bindings, commandIds, commandSearch, registerPlugins } from '../src/core/commands.ts'
import { plugins } from '../src/plugins/index.ts'

registerPlugins(plugins)

test('the palette knows where a beginner finds help', () => {
  const search = commandSearch(bindings, {}, false)
  const words: [string, string[]][] = [
    ['guide', ['bold', 'italic', 'insert table', 'insert link', 'how do I write a list']],
    ['guide', ['insert equation', 'commutative diagram', 'markdown cheat sheet']],
    ['agent', ['api key', 'change my OpenRouter key', 'clear chat', 'new chat']],
    ['plugins', ['word count', 'spell check', 'spelling']],
    ['account', ['where are my notes stored', 'where are my notes saved']],
  ]
  for (const [id, queries] of words)
    for (const query of queries) assert.equal(search(query)[0]?.action.execute, id, query)
  // The new words take nothing away from the commands that had them before.
  for (const [query, id] of [
    ['link', 'follow'],
    ['list all notes', 'notes'],
    ['diagram', 'diagram'],
    ['insert image', 'image'],
  ])
    assert.equal(search(query)[0].action.execute, id, query)
})

test('without Vim, the commands of the guide work in the command list', () => {
  const guide = readFileSync(new URL('../docs/guide.md', import.meta.url), 'utf8')
  const search = commandSearch(bindings, {}, false)
  const known = new Set(commandIds())
  const names = [...guide.matchAll(/`:([a-z]+(?: [a-z]+)?)`/g)].map(([, name]) => name)
  assert.ok(names.length > 30)
  for (const name of new Set(names)) {
    const [row] = search(':' + name)
    assert.ok(row?.action.execute, name)
    if (known.has(name)) assert.equal(row.action.execute, name)
  }
})
