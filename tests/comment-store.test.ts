import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ChangeSet, Text } from '@codemirror/state'
import { editorEvents } from '../src/core/events.ts'
import { newComment } from '../src/notebook/comments.ts'
import type { Note } from '../src/notebook/notebook.ts'

// Windows hear each other, but not themselves. That is all the store needs.
const channels = new Set<FakeChannel>()
class FakeChannel extends EventTarget {
  constructor() {
    super()
    channels.add(this)
  }
  postMessage(data: unknown) {
    for (const other of channels)
      if (other !== this)
        queueMicrotask(() => other.dispatchEvent(new MessageEvent('message', { data })))
  }
}
Object.assign(globalThis, { BroadcastChannel: FakeChannel, IDBKeyRange: { bound() {} } })
const { commentStore } = await import('../src/notebook/commentStore.ts')

const path = 'Limits.md'
const text = 'Let $f$ be continuous. Then $f$ is bounded, since every sequence converges.\n'
const line = 'A new first line.\n'
const quote = 'since every sequence converges'
const settled = () => new Promise((resolve) => setTimeout(resolve))

/** Two windows on the same saved comments, each with its own text of the note. */
function browser() {
  channels.clear()
  const saved = new Map<string, unknown>()
  const store = {
    get: async (key: string) => structuredClone(saved.get(key)),
    put: async (value: unknown, key: string) => void saved.set(key, structuredClone(value)),
    delete: async (key: string) => void saved.delete(key),
  }
  let cut = false
  let stuck = false
  const db = {
    name: 'test',
    get: (_name: string, key: string) => store.get(key),
    getAllKeys: async () => [...saved.keys()],
    transaction() {
      if (cut) throw new DOMException('The database connection is closing', 'InvalidStateError')
      const get = () => new Promise<never>(() => {})
      return { store: stuck ? { ...store, get } : store, done: Promise.resolve() }
    },
    async sure(run: () => Promise<unknown>) {
      await run().catch(() => {
        cut = false
        return run()
      })
    },
  }
  async function open(text: string, deleted = false) {
    stuck = false
    const notes = new Map<string, Note>([[path, { path, text, cursor: 0, deleted }]])
    return { notes, comments: await commentStore(db as never, notes) }
  }
  // What a page does before it closes may never get to the database.
  return { saved, open, cutOff: () => void (cut = true), stall: () => void (stuck = true) }
}
const remark = (text: string) => {
  const from = text.indexOf(quote)
  return newComment(text, { from, to: from + quote.length }, { kind: 'problem', text: 'Why?' })
}

test('a comment from another window is on its passage before the text arrives', async () => {
  const { open } = browser()
  const [here, there] = [await open(line + text), await open(text)]
  await here.comments.add(path, remark(line + text))
  await settled()
  const [comment] = there.comments.of(path)
  assert.equal(comment.from, text.indexOf(quote))
  // The new line comes a moment later.
  const changes = ChangeSet.of({ from: 0, insert: line }, text.length)
  there.comments.follow(path, changes, changes.apply(Text.of(text.split('\n'))))
  assert.equal(there.comments.of(path)[0].from, line.length + text.indexOf(quote))
})

test('comments are saved with the note, move with it and end with it', async () => {
  const { open, saved } = browser()
  const { comments, notes } = await open(text)
  await comments.add(path, remark(text))
  const changes = ChangeSet.of({ from: 0, insert: line }, text.length)
  comments.follow(path, changes, changes.apply(Text.of(text.split('\n'))))
  editorEvents.publish({ type: 'note.persisted', path, deleted: false, dirty: true })
  await settled()
  const [comment] = saved.get('comments:' + path) as { from: number }[]
  assert.equal(comment.from, line.length + text.indexOf(quote))

  notes.set('New.md', { ...notes.get(path)!, path: 'New.md', text: line + text })
  notes.delete(path)
  await comments.move(new Map([[path, 'New.md']]))
  assert.deepEqual([...saved.keys()], ['comments:New.md'])
  assert.deepEqual([comments.of(path).length, comments.of('New.md').length], [0, 1])
  // The next visit has no note with this name.
  const next = await open(text)
  await settled()
  assert.equal(next.comments.of('New.md').length, 0)
  assert.equal(saved.size, 0)
})

test('windows agree where a passage is, even if only one has the note open', async () => {
  const { open } = browser()
  const [here, there] = [await open(text), await open(text)]
  await here.comments.add(path, remark(text))
  await settled()
  const changes = ChangeSet.of({ from: 0, insert: line }, text.length)
  for (const { notes } of [here, there]) notes.set(path, { path, text: line + text, cursor: 0 })
  here.comments.follow(path, changes, changes.apply(Text.of(text.split('\n'))))
  editorEvents.publish({ type: 'note.persisted', path, deleted: false, dirty: true })
  await settled()
  assert.deepEqual(there.comments.everything(), here.comments.everything())
  const [comment] = there.comments.of(path)
  assert.equal(comment.from, line.length + text.indexOf(quote))
})

test('what the agent has changed stays, also while someone writes in another window', async () => {
  const { open, saved } = browser()
  const [here, there] = [await open(text), await open(text)]
  const [first, second] = [remark(text), remark(text)]
  await here.comments.add(path, first, second)
  await settled()
  const changes = ChangeSet.of({ from: 0, insert: line }, text.length)
  there.notes.set(path, { path, text: line + text, cursor: 0 })
  there.comments.follow(path, changes, changes.apply(Text.of(text.split('\n'))))
  await here.comments.add(path, { ...first, text: 'Name the theorem.' })
  await here.comments.dismiss(second.id)
  await settled()
  editorEvents.publish({ type: 'note.persisted', path, deleted: false, dirty: true })
  await settled()
  for (const { comments } of [there, await open(line + text)]) {
    const [comment, ...more] = comments.of(path)
    assert.deepEqual([comment.text, more.length], ['Name the theorem.', 0])
    assert.equal(comment.from, line.length + text.indexOf(quote))
    assert.equal(comments.dismissed(path)[0].id, second.id)
  }
  assert.equal(saved.size, 1)
})

test('an earlier version of a comment comes back where its passage is now', async () => {
  const { comments, notes } = await browser().open(text)
  const at = text.indexOf('bounded')
  const range = { from: at, to: at + 7 }
  const old = newComment(text, range, { kind: 'question', text: 'Why?' })
  await comments.add(path, { ...old, text: 'By which theorem?' })
  // Nothing around this short passage is the same any more.
  const next = 'Hence the function must be bounded by Weierstrass.\n'
  const edit = ChangeSet.of(
    [
      { from: 0, to: at, insert: next.slice(0, next.indexOf('bounded')) },
      { from: at + 7, to: text.length, insert: next.slice(next.indexOf('bounded') + 7) },
    ],
    text.length,
  )
  notes.set(path, { path, text: next, cursor: 0 })
  comments.follow(path, edit, edit.apply(Text.of(text.split('\n'))))
  await comments.add(path, old)
  const [comment] = comments.of(path)
  assert.deepEqual([comment.text, comment.from], ['Why?', next.indexOf('bounded')])
})

test('dismissed comments stay known, also without their passage, up to the latest 40', async () => {
  const { open } = browser()
  const { comments } = await open(text)
  const first = remark(text)
  await comments.add(path, first)
  for (let i = 0; i < 41; i++) {
    const comment = remark(text)
    await comments.add(path, comment)
    await comments.dismiss(comment.id)
    // Each one gets a time of its own.
    if (i % 10 === 0) await new Promise((resolve) => setTimeout(resolve, 2))
  }
  assert.equal(comments.dismissed(path).length, 40)
  await new Promise((resolve) => setTimeout(resolve, 2))
  await comments.dismiss(first.id)
  assert.equal(comments.dismissed(path)[0].id, first.id)
  assert.equal(comments.dismissed(path).length, 40)
  assert.deepEqual(comments.of(path), [])

  // Someone has rewritten the sentence and comes back another day.
  const later = await open('Something else entirely.\n')
  assert.equal(later.comments.dismissed(path)[0].id, first.id)
  assert.equal(later.comments.dismissed(path)[0].lost, true)
  // Older versions of the app show every kind of comment that they know.
  const everything = later.comments.everything() as Record<string, { kind: string }>
  assert.equal(everything[first.id].kind, 'dismissed ' + first.kind)
  const other = await browser().open(text)
  await other.comments.take(everything)
  assert.equal(other.comments.dismissed(path).length, 40)
  assert.equal(other.comments.dismissed(path)[0].kind, first.kind)
  assert.deepEqual(other.comments.everything(), await open(text).then((o) => o.comments.everything()))
})

test('a comment goes where someone puts it, also to the same words elsewhere', async () => {
  const twice = 'The sequence is bounded.\n\nThe function is bounded.\n'
  const { comments } = await browser().open(twice)
  const on = (from: number) => ({ from, to: from + 'bounded'.length })
  const about = { kind: 'question', text: 'Why?' } as const
  const old = newComment(twice, on(twice.indexOf('bounded')), about)
  await comments.add(path, old)
  await comments.add(path, newComment(twice, on(twice.lastIndexOf('bounded')), about, old.id))
  assert.equal(comments.of(path)[0].from, twice.lastIndexOf('bounded'))
  await comments.add(path, old)
  assert.equal(comments.of(path)[0].from, twice.indexOf('bounded'))
})

test('comments end with their note, also those that someone dismissed', async () => {
  const { open, saved } = browser()
  const { comments } = await open(text)
  const [one, other] = [remark(text), remark(text)]
  await comments.add(path, one, other)
  await comments.dismiss(one.id)
  const later = await open(text, true)
  assert.equal(later.comments.dismissed(path).length, 0)
  await settled()
  assert.equal(saved.size, 0)
})

test('the open one of several comments at a place is the one that counts', async () => {
  const { comments } = await browser().open(text)
  const from = text.indexOf(quote)
  const about = (words: string) =>
    newComment(text, { from, to: from + words.length }, { kind: 'question', text: words })
  const [long, short] = [about(quote), about('since every')]
  await comments.add(path, long, short)
  assert.equal(comments.at(path, from)?.id, short.id)
  comments.face(long.id)
  assert.equal(comments.at(path, from)?.id, long.id)
  // The cursor can be somewhere else after a click on a card.
  assert.equal(comments.at(path, 0)?.id, long.id)
  assert.equal(comments.at('Other.md', 0), undefined)
  comments.face()
  assert.equal(comments.at(path, 0), undefined)
})

test('comments follow a new name after the page was cut off from its storage', async () => {
  const { open, saved, cutOff } = browser()
  const { comments, notes } = await open(text)
  await comments.add(path, remark(text))
  cutOff()
  notes.set('New.md', { ...notes.get(path)!, path: 'New.md' })
  notes.delete(path)
  await comments.move(new Map([[path, 'New.md']]))
  assert.deepEqual([...saved.keys()], ['comments:New.md'])
  cutOff()
  await comments.remove(comments.of('New.md')[0].id)
  assert.equal(saved.size, 0)
})

test('a comment that someone dismissed stays away, also if the page closes before that is saved', async () => {
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  }
  // `Object.keys` lists what a real one has stored.
  const localStorage = new Proxy(storage, {
    ownKeys: () => [...values.keys()],
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
  })
  Object.assign(globalThis, { localStorage })
  const { open, saved, stall } = browser()
  const { comments } = await open(text)
  const [one, two] = ['Then', quote].map((quote) => {
    const from = text.indexOf(quote)
    return newComment(text, { from, to: from + quote.length }, { kind: 'remark', text: 'Why?' })
  })
  await comments.add(path, one, two)
  assert.equal(values.size, 0)
  const before = structuredClone([...saved])
  stall()
  void comments.dismiss(one.id)
  void comments.remove(two.id)
  assert.deepEqual([...saved], before)
  assert.equal(values.size, 2)

  const next = await open(text)
  assert.deepEqual(next.comments.of(path), [])
  assert.deepEqual(
    next.comments.dismissed(path).map(({ id }) => id),
    [one.id],
  )
  assert.equal(values.size, 0)
  Reflect.deleteProperty(globalThis, 'localStorage')
})
