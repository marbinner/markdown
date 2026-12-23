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
  const db = {
    name: 'test',
    get: (_name: string, key: string) => store.get(key),
    getAllKeys: async () => [...saved.keys()],
    transaction() {
      if (cut) throw new DOMException('The database connection is closing', 'InvalidStateError')
      return { store, done: Promise.resolve() }
    },
    async sure(run: () => Promise<unknown>) {
      await run().catch(() => {
        cut = false
        return run()
      })
    },
  }
  async function open(text: string) {
    const notes = new Map<string, Note>([[path, { path, text, cursor: 0 }]])
    return { notes, comments: await commentStore(db as never, notes) }
  }
  return { saved, open, cutOff: () => void (cut = true) }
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
