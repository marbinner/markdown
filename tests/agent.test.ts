import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AssistantMessage, ToolResultMessage } from '@earendil-works/pi-ai'
import { notebookTools, replaceExact } from '../src/agent/tools.ts'
import { undoRun, type Entry } from '../src/agent/notebook.ts'
import { compactionCut, history, plain, user } from '../src/agent/context.ts'
import { openRouterKey } from '../src/github.ts'
import { parseSettings } from '../src/settings.ts'
import type { Note } from '../src/notebook.ts'

function fixture() {
  const notes = new Map<string, Note>()
  for (const path of ['A.md', 'Math/B.md', 'Math/More/C.md', 'removed.md'])
    notes.set(path, {
      path,
      cursor: 0,
      text: 'First\nSecond',
      deleted: path === 'removed.md',
      base: 'old-base',
    })
  const log: Entry[] = []
  const tools = notebookTools(
    {
      notes,
      async commit(e, ...changes) {
        log.push(e)
        for (const n of changes) notes.set(n.path, n)
      },
    },
    'run',
  )
  async function call(name: string, args: object) {
    const t = tools.find((t) => t.name === name)!
    const r = await t.execute('id', args as never)
    const b = r.content[0]
    return b.type === 'text' ? b.text : ''
  }
  return { notes, log, call }
}

test('read, ls, find and grep see only local live notebook contents', async () => {
  const { call } = fixture()
  assert.equal(await call('ls', {}), 'A.md\nMath/')
  assert.equal(await call('ls', { path: 'Math' }), 'B.md\nMore/')
  assert.equal(await call('find', { pattern: '**/*.md' }), 'A.md\nMath/B.md\nMath/More/C.md')
  assert.equal(await call('find', { path: 'Math', pattern: '?.md' }), 'B.md\nMore/C.md')
  assert.equal(
    await call('grep', { path: 'Math', glob: 'B.md', pattern: '^se.ond$', ignoreCase: true }),
    'Math/B.md:2: Second',
  )
  assert.equal(await call('grep', { pattern: '.*', literal: true }), 'No matches.')
  assert.equal(await call('read', { path: './A.md', offset: 2 }), 'Second')
  for (const path of ['../secrets.md', '/A.md', 'a/.git/config.md', 'x.ts', 'removed.md', 'x\\a.md']) {
    await assert.rejects(call('read', { path }))
    await assert.rejects(call('write', { path, content: 'outside' }))
  }
})

test('edits match once, apply together and cannot overwrite a concurrent change', async () => {
  const { notes, call } = fixture()
  const edits = [
    { oldText: 'First', newText: 'Second' },
    { oldText: 'Second', newText: 'Third' },
  ]
  assert.equal(replaceExact('First\nSecond', edits), 'Second\nThird')
  assert.throws(() => replaceExact('First First', [edits[0]]))
  assert.throws(() => replaceExact('First', [edits[0], { oldText: 'rst', newText: '!' }]))
  await assert.rejects(call('write', { path: 'A.md', content: 'Oops' }), /Read/)
  await call('read', { path: 'A.md' })
  notes.get('A.md')!.text += '\nUser typing'
  await assert.rejects(call('edit', { path: 'A.md', edits }), /changed/)
  await assert.rejects(call('write', { path: 'A.md', content: 'Oops' }), /changed/)
  await call('read', { path: 'A.md' })
  await call('edit', { path: 'A.md', edits })
  assert.equal(notes.get('A.md')!.text, 'Second\nThird\nUser typing')
})

test('undo keeps sync metadata, reverses creations and refuses to overwrite later edits', async () => {
  const { notes, log, call } = fixture()
  await call('edit', { path: 'A.md', edits: [{ oldText: 'First', newText: 'First one' }] })
  await call('write', { path: 'A.md', content: 'First two' })
  await call('write', { path: 'New.md', content: 'new' })
  notes.get('A.md')!.base = 'new-base'
  notes.get('New.md')!.base = 'synced'
  const { entry, changes } = undoRun(log, notes)
  assert.equal(changes[0].base, 'new-base')
  assert.equal(changes[0].text, 'First\nSecond')
  assert.equal(changes[1].deleted, true)
  assert.equal(changes[1].dirty, true)
  assert.throws(() => undoRun([...log, entry], notes), /No agent edits/)
  notes.get('New.md')!.text += ' typed later'
  assert.throws(() => undoRun(log, notes), /outside/)
})

test('compaction retains tool pairs and replay handles interrupted calls', () => {
  const assistant = {
    role: 'assistant',
    content: [{ type: 'toolCall', id: 'test', name: 'ls', arguments: {} }],
  } as AssistantMessage
  const result = {
    role: 'toolResult',
    toolCallId: 'test',
    toolName: 'ls',
    content: [{ type: 'text', text: 'file' }],
  } as ToolResultMessage
  const messages = [user('past'), assistant, result, user('new')]
  assert.equal(compactionCut(messages, 2), 1)
  const log: Entry[] = [
    { kind: 'message', message: messages[0] },
    { kind: 'summary', count: 1, text: 'past summary' },
    { kind: 'message', message: assistant },
  ]
  assert.match(plain(history(log).active[0]), /Interrupted ls/)
  const complete = history([...log, { kind: 'message', message: result }])
  assert.deepEqual(complete.active, [assistant, result])
  assert.equal(complete.summary?.text, 'past summary')
})
test('settings migrate Space a conflicts without clobbering shortcuts or accepting secrets', () => {
  const config = parseSettings('{"keys":{"copy":"a"}}', false)
  assert.equal(config.keys.copy, 'a')
  assert.equal(config.keys.agent, '')
  assert.throws(() => parseSettings('{"agent":{"model":"x/y","key":"oops"}}', false))
})

test('only explicit OpenRouter keys in .env are used, without shell expansion', () => {
  const value = 'sk-or-v1-test'
  for (const text of [
    'OPENROUTER_API_KEY=' + value,
    'export OPENROUTER_API_KEY = "' + value + '" # ok',
    "OPENROUTER_API_KEY='" + value + "'",
  ]) {
    assert.equal(openRouterKey('OTHER=secret\r\n' + text + '\r\n'), value)
  }
  for (const text of [
    '# OPENROUTER_API_KEY=' + value,
    'OTHER_OPENROUTER_API_KEY=' + value,
    'OPENROUTER_API_KEY=$SECRET',
    'OPENROUTER_API_KEY=$(run)',
    'OPENROUTER_API_KEY=github_pat_abc',
    'OPENROUTER_API_KEY=' + value + ' && next',
  ]) {
    assert.equal(openRouterKey(text), undefined)
  }
})
