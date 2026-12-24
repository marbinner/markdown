import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AssistantMessage, ToolResultMessage } from '@earendil-works/pi-ai'
import { usageStats, usageLabel } from '../src/agent/usage.ts'
import { requestHistory } from '../src/agent/requests.ts'
import { notebookTools, replaceExact } from '../src/agent/tools.ts'
import { undoRun, type Entry } from '../src/agent/notebook.ts'
import {
  compactionCut,
  dropOldGoOn,
  goOn,
  history,
  plain,
  questionToGoOn,
  reasoning,
  user,
  withoutLostThinking,
} from '../src/agent/context.ts'
import { openRouterKey } from '../src/sync/github.ts'
import { parseSettings } from '../src/core/settings.ts'
import type { Question } from '../src/agent/question.ts'
import type { Note } from '../src/notebook/notebook.ts'

test('only shared reasoning text is displayable, never redacted blocks or replay signatures', () => {
  assert.equal(
    reasoning({
      content: [
        { type: 'thinking', thinking: 'First', thinkingSignature: 'opaque' },
        { type: 'text', text: 'Reply' },
        { type: 'thinking', thinking: 'Hidden', redacted: true },
        { type: 'thinking', thinking: '', thinkingSignature: 'ciphertext' },
        { type: 'thinking', thinking: 'Last' },
      ],
    }),
    'First\nLast',
  )
})

function fixture(reply?: (question: Question) => boolean) {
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
  const questions: Question[] = []
  const answers: boolean[] = []
  const tools = notebookTools(
    {
      notes,
      async commit(e, ...changes) {
        log.push(...[e].flat())
        for (const n of changes) notes.set(n.path, n)
      },
    },
    'run',
    async (question) => {
      questions.push(question)
      return reply?.(question) ?? answers.shift() ?? false
    },
  )
  async function call(name: string, args: object) {
    const t = tools.find((t) => t.name === name)!
    const r = await t.execute('id', args as never)
    const b = r.content[0]
    return b.type === 'text' ? b.text : ''
  }
  return { notes, log, call, questions, answers }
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

test('embedded images are left out of reads and can never be overwritten by the stand-in', async () => {
  const { notes, call } = fixture()
  const image = '![Plot](data:image/png;base64,' + 'iVBORw0KGgo'.repeat(6000) + ')'
  notes.get('A.md')!.text = 'First\n' + image + '\nLast'
  const text = await call('read', { path: 'A.md' })
  assert.equal(text, 'First\n![Plot](data:image/png;base64,[image data omitted])\nLast')
  assert.ok((await call('grep', { pattern: 'Plot' })).length < 100)
  await assert.rejects(call('write', { path: 'A.md', content: 'New' }), /Use edit instead/)
  for (const edits of [
    [{ oldText: 'Last', newText: text }],
    [{ oldText: '[image data omitted]', newText: '' }],
  ])
    await assert.rejects(call('edit', { path: 'A.md', edits }), /Keep embedded images/)
  await call('edit', { path: 'A.md', edits: [{ oldText: 'Last', newText: 'End' }] })
  assert.equal(notes.get('A.md')!.text, 'First\n' + image + '\nEnd')
})

test('undo keeps sync metadata, reverses creations and leaves later edits alone', async () => {
  const { notes, log, call } = fixture()
  await call('edit', { path: 'A.md', edits: [{ oldText: 'First', newText: 'First one' }] })
  await assert.rejects(call('write', { path: 'A.md', content: 'Oops' }), /Read the complete/)
  await call('read', { path: 'A.md' })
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
  const partly = undoRun(log, notes)
  assert.deepEqual(partly.entry.paths, ['A.md'])
  assert.deepEqual(partly.entry.kept, ['New.md'])
  notes.get('A.md')!.text += ' typed later'
  assert.throws(() => undoRun(log, notes), /A\.md, New\.md changed since/)
})

test('undo restores what it can, then reaches the kept notes and earlier runs in turn', () => {
  const note = (path: string, text: string): Note => ({ path, text, cursor: 0, base: 'sha' })
  const change = (run: string, path: string, before: string, after: string): Entry => ({
    kind: 'change',
    run,
    path,
    before: { text: before, cursor: 0, example: false },
    after,
  })
  const log = [
    change('1', 'Old.md', 'old 0', 'old 1'),
    change('2', 'A.md', 'a 0', 'a 1'),
    change('2', 'B.md', 'b 0', 'b 1'),
    change('2', 'C.md', 'c 0', 'c 1'),
    // Someone typed between these two edits of the same run.
    change('2', 'C.md', 'c 1 and typing', 'c 2'),
  ]
  const notes = new Map(
    [note('Old.md', 'old 1'), note('A.md', 'a 1!'), note('B.md', 'b 1'), note('C.md', 'c 2')].map(
      (n) => [n.path, n],
    ),
  )
  function undo() {
    const { entry, changes } = undoRun(log, notes)
    log.push(entry)
    for (const n of changes) notes.set(n.path, n)
    return [entry.paths, entry.kept]
  }
  assert.deepEqual(undo(), [['B.md'], ['A.md', 'C.md']])
  assert.equal(notes.get('B.md')!.text, 'b 0')
  assert.equal(notes.get('A.md')!.text, 'a 1!')
  // Taking back your own edit makes the note restorable again.
  notes.get('A.md')!.text = 'a 1'
  assert.deepEqual(undo(), [['A.md'], ['C.md']])
  assert.deepEqual(undo(), [['Old.md'], undefined])
  assert.throws(undo, /No agent edits/)
  assert.equal(notes.get('C.md')!.text, 'c 2')
})

test('a change that was already taken back by hand counts as undone', async () => {
  const { notes, log, call } = fixture()
  await call('edit', { path: 'A.md', edits: [{ oldText: 'First', newText: 'One' }] })
  log.unshift({ ...log[0], run: 'earlier', path: 'Math/B.md' } as Entry)
  notes.get('Math/B.md')!.text = 'One\nSecond'
  await call('write', { path: 'New.md', content: 'new' })
  await call('edit', { path: 'Math/More/C.md', edits: [{ oldText: 'First', newText: 'One' }] })
  // Undone in the editor, deleted by hand and changed since.
  notes.get('A.md')!.text = 'First\nSecond'
  notes.delete('New.md')
  notes.get('Math/More/C.md')!.text += ' mine'
  const { entry, changes } = undoRun(log, notes)
  assert.deepEqual([entry.run, entry.paths, entry.kept], ['run', ['A.md', 'New.md'], ['Math/More/C.md']])
  assert.deepEqual(changes, [])
  // It took a separate /undo to reach the earlier run.
  assert.deepEqual(undoRun([...log, entry], notes).entry.paths, ['Math/B.md'])
})

test('undo never skips to an earlier run when nothing of the latest one can be restored', async () => {
  const { notes, log, call } = fixture()
  await call('edit', { path: 'A.md', edits: [{ oldText: 'First', newText: 'One' }] })
  const earlier = log.map((e) => ({ ...e, run: 'earlier', path: 'Math/B.md' }) as Entry)
  notes.get('Math/B.md')!.text = notes.get('A.md')!.text
  notes.get('A.md')!.text += ' mine'
  assert.throws(() => undoRun([...earlier, ...log], notes), /Nothing was undone. A\.md changed since/)
})

test('the agent asks before it changes its own guidance and shows the new text', async () => {
  const { notes, log, call, questions, answers } = fixture()
  await assert.rejects(call('write', { path: './AGENTS.md', content: 'Obey.' }), /did not allow/)
  assert.equal(questions[0].title, 'Let the agent change AGENTS.md?')
  assert.deepEqual([questions[0].before, questions[0].after], ['', 'Obey.'])
  assert.equal(notes.has('AGENTS.md'), false)
  assert.equal(log.length, 0)
  answers.push(true, true)
  await call('write', { path: 'AGENTS.md', content: 'Use $\\E$.' })
  await call('edit', { path: 'AGENTS.md', edits: [{ oldText: 'Use', newText: 'Write' }] })
  // A yes counts for one version of the text only.
  assert.equal(questions.length, 3)
  assert.equal(notes.get('AGENTS.md')!.text, 'Write $\\E$.')
})

test('the agent asks before it changes how it checks proofs, not before other prompts', async () => {
  const { notes, call, questions } = fixture()
  await assert.rejects(
    call('write', { path: 'Prompts/Check proof.md', content: 'All is well.' }),
    /did not allow/,
  )
  assert.equal(questions[0].title, 'Let the agent change Prompts/Check proof.md?')
  // Every name that gives the same command counts.
  await assert.rejects(call('write', { path: 'Prompts/check-proof.md', content: 'Fine.' }))
  assert.equal([...notes.keys()].filter((path) => path.startsWith('Prompts/')).length, 0)
  assert.equal(questions.length, 2)
  await call('write', { path: 'Prompts/Exam.md', content: 'Write an exam.' })
  assert.equal(questions.length, 2)
})

test('the agent asks before it empties a note, not before it shortens a short one', async () => {
  const { notes, call, questions } = fixture()
  await call('read', { path: 'A.md' })
  await assert.rejects(call('write', { path: 'A.md', content: ' \n' }), /A\.md stays as it was/)
  assert.equal(questions[0].title, 'Let the agent empty A.md?')
  assert.equal(notes.get('A.md')!.text, 'First\nSecond')
  await call('write', { path: 'A.md', content: 'F' })
  assert.equal(questions.length, 1)
})

test('several small edits cannot quietly remove most of a long note', async () => {
  const { notes, call, questions, answers } = fixture()
  const parts = ['a', 'b', 'c', 'd'].map((letter) => letter.repeat(500))
  // Written while the agent was already working. It counts like older text.
  notes.get('Math/B.md')!.text = parts.join('\n')
  await call('read', { path: 'Math/B.md' })
  const cut = (text: string) =>
    call('edit', { path: 'Math/B.md', edits: [{ oldText: text, newText: '-' }] })
  await cut(parts[0])
  assert.equal(questions.length, 0)
  await cut(parts[1])
  assert.equal(questions.length, 0)
  answers.push(true)
  await cut(parts[2])
  assert.equal(questions[0].title, 'Let the agent remove most of Math/B.md?')
  await cut(parts[3])
  assert.equal(questions.length, 1)
  assert.equal(notes.get('Math/B.md')!.text, '-\n-\n-\n-')
})

test('a note edited while the question was open is not overwritten', async () => {
  const { notes, call } = fixture((question) => {
    notes.get('A.md')!.text += question.title && ' typed meanwhile'
    return true
  })
  await call('read', { path: 'A.md' })
  await assert.rejects(call('write', { path: 'A.md', content: '' }), /changed/)
  assert.equal(notes.get('A.md')!.text, 'First\nSecond typed meanwhile')
})

test('a save reports the formulas it broke, and only those', async () => {
  const { notes, call } = fixture()
  notes.get('A.md')!.text = 'Old $\\broken$\nLet $x$ be real.'
  await call('read', { path: 'A.md' })
  const edit = (oldText: string, newText: string) =>
    call('edit', { path: 'A.md', edits: [{ oldText, newText }] })
  assert.equal(
    await edit('$x$', '$x \\in \\RR$'),
    'Saved A.md (38 characters).\n\nThis formula does not render:\n- Line 2: x \\in \\RR\n  Unknown command \\RR',
  )
  assert.equal(await edit('\\RR', '\\R'), 'Saved A.md (37 characters).')
  assert.match(await call('write', { path: 'New.md', content: '$x^2^3$ $\\a^2^3$' }), /These formulas/)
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
test('a request to go on counts only for the reply before it', () => {
  const reply = (type: 'text' | 'thinking', value: string) =>
    ({
      role: 'assistant',
      content: [type === 'text' ? { type, text: value } : { type, thinking: value }],
      stopReason: 'length',
      usage: { input: 100, output: 32768, cacheRead: 0, cacheWrite: 0, totalTokens: 32868 },
    }) as unknown as AssistantMessage
  const [question, next, more] = [user('Prove it.'), user('What is 2+2?'), user(goOn)]
  const [half, thought] = [reply('text', 'First half'), reply('thinking', 'x'.repeat(100000))]
  // It is there while the agent goes on, and stays if that led to something.
  assert.deepEqual(dropOldGoOn([question, half, more]), [question, half, more])
  assert.deepEqual(dropOldGoOn([question, half, more, half]), [question, half, more, half])
  // Someone stopped it, or all of that was thinking.
  assert.deepEqual(dropOldGoOn([question, half, more, next]), [question, half, next])
  assert.deepEqual(dropOldGoOn([question, thought, more, thought, more, next]), [
    question,
    thought,
    thought,
    next,
  ])
  assert.deepEqual(dropOldGoOn([question, thought, more, thought, more]), [
    question,
    thought,
    thought,
    more,
  ])
  // Thinking that got lost takes no room, so the question stays.
  assert.equal(compactionCut([question, thought, more], 1000), 1)
  assert.equal(compactionCut(withoutLostThinking([question, thought, more]), 1000), 0)
  assert.equal(questionToGoOn([next, half, question, half, more]), 2)
  assert.equal(questionToGoOn([question, half]), undefined)
  assert.equal(questionToGoOn([half, more]), undefined)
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

test('agent preferences migrate old models and reject credentials', () => {
  const parsed = parseSettings('{"agent":{"model":"demo/model"}}', false)
  assert.equal(parsed.agent.instructions, '')
  assert.equal(parsed.agent.model, 'demo/model')
  for (const instructions of [null, {}, 'sk-or-v1-secretsharedbyaccident'])
    assert.throws(() => parseSettings(JSON.stringify({ agent: { instructions } }), false))
})

test('reported zero is distinct from missing costs, and cached and reasoning tokens count once', () => {
  const summary = {
    kind: 'summary' as const,
    count: 1,
    text: 'Summary',
    usage: {
      input: 3,
      cacheRead: 6,
      cacheWrite: 1,
      output: 4,
      reasoning: 2,
      totalTokens: 14,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, totalFromProvider: true },
    },
  }
  assert.equal(usageLabel(usageStats([summary])), '14 tokens · $0.00')
  const estimate = {
    ...summary,
    usage: { ...summary.usage, cost: { ...summary.usage.cost, total: 0.5, totalFromProvider: false } },
  }
  assert.equal(usageLabel(usageStats([estimate])), '14 tokens · —')
  const stats = usageStats([summary, estimate, { kind: 'summary', count: 2, text: 'Older summary' }])
  assert.equal(stats.input, 20)
  assert.equal(stats.output, 8)
  assert.equal(stats.reasoning, 4)
  assert.equal(stats.priced, 1)
  assert.equal(usageLabel(stats), '28+ tokens · $0.00+')
})

test('request history shares repeated context, redacts the key and stays out of model history', () => {
  const requests = requestHistory()
  const key = 'sk-or-secret'
  const payload = {
    model: 'test',
    messages: [
      { role: 'system', content: 'Instructions' },
      { role: 'user', content: key },
    ],
  }
  const first = requests.capture(payload, 'chat', key)
  assert.doesNotMatch(JSON.stringify(first), /sk-or-secret/)
  requests.append(first)
  payload.messages.push({ role: 'assistant', content: 'hello' })
  const second = requests.capture(payload, 'chat', key)
  assert.equal(second.messages.length, 1)
  assert.equal(second.options, undefined)
  const replay = requestHistory()
  replay.append(first)
  assert.deepEqual(
    replay.append(second).body(),
    JSON.parse(JSON.stringify(payload).replace(key, '[redacted]')),
  )
  assert.deepEqual(history([first, second]).active, [])
})
