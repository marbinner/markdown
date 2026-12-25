import { test } from 'node:test'
import assert from 'node:assert/strict'
import { undoRun, type Entry } from '../src/agent/notebook.ts'
import { sorting } from '../src/agent/stream.ts'
import { countThoughts } from '../src/agent/thoughts.ts'
import { passagesIn, sessionMark, sessions } from '../src/notebook/archive.ts'
import type { Note } from '../src/notebook/notebook.ts'
import type { Recording } from '../src/notebook/recordings.ts'
import { streamPath } from '../src/notebook/stream.ts'
import {
  duration,
  endFor,
  isRecording,
  recordingNames,
  recordingPath,
  saidAt,
  secondsIn,
  typeOf,
  voiceIn,
  voiceLink,
} from '../src/notebook/voice.ts'
import { NoteError } from '../src/sync/reconcile.ts'
import { Voices, type Local, type Remote } from '../src/sync/voices.ts'

const folder = 'Stream of thought/Recordings/'
const said = new Date(2026, 11, 23, 9, 5, 7)
const path = folder + '2026-12-23-090507.webm'

test('a recording is named after the time at which someone said it', () => {
  assert.equal(recordingPath(said, 'audio/webm;codecs=opus', new Set()), path)
  assert.equal(recordingPath(said, 'audio/webm', new Set([path])), path.replace('.webm', '-2.webm'))
  assert.equal(recordingPath(said, 'audio/mp4', new Set()), path.replace('webm', 'm4a'))
  assert.equal(recordingPath(said, '', new Set()), path.replace('webm', 'm4a'))
  assert.deepEqual(saidAt(path), said)
  assert.equal(saidAt(folder + 'Meeting.mp3'), undefined)
  assert.equal(typeOf(path), 'audio/webm')
  assert.equal(endFor('audio/x-m4a'), 'm4a')
  assert.equal(endFor('video/webm'), 'webm')
  assert.equal(endFor('text/plain'), undefined)
})

test('only sound files next to the archive are recordings', () => {
  assert.ok(isRecording(path))
  assert.ok(isRecording(folder + 'Meeting.MP3'))
  for (const other of ['a.webm', folder + 'a.md', folder + 'more/a.webm', 'Stream of thought/a.webm'])
    assert.ok(!isRecording(other), other)
})

test('notes lead to a recording with an ordinary link', () => {
  const voice = { path, seconds: 42.4 }
  const link = voiceLink(voice)
  assert.equal(link, '[Voice message · 0:42](Stream%20of%20thought/Recordings/2026-12-23-090507.webm)')
  assert.deepEqual(voiceIn(link), { path, seconds: 42 })
  const day = 'Stream of thought/2026-12-24.md'
  assert.equal(voiceLink(voice, day), '[Voice message · 0:42](Recordings/2026-12-23-090507.webm)')
  assert.deepEqual(voiceIn(voiceLink(voice, day), day), { path, seconds: 42 })
  assert.equal(voiceIn('see ' + link), undefined)
  assert.equal(voiceIn('[Voice message](Recordings/a.webm)'), undefined)
  assert.equal(voiceIn('[a](https://example.com/a.webm)'), undefined)
  assert.equal(duration(3723), '1:02:03')
  assert.equal(duration(59.6), '1:00')
  assert.equal(secondsIn('Voice message · 1:02:03'), 3723)
  assert.equal(secondsIn('Sprachnachricht'), 0)
})

const now = new Date(2026, 11, 24, 14, 32)
const archive = 'Stream of thought/2026-12-24.md'
function sort(stream: string, more: Partial<Parameters<typeof sorting>[1]> = {}) {
  const notes = new Map<string, Note>()
  notes.set(streamPath, { path: streamPath, text: stream, cursor: 0 })
  notes.set('Shopping.md', { path: 'Shopping.md', text: '# Shopping\n\n- eggs\n', cursor: 0 })
  const log: Entry[] = []
  const work = sorting(
    {
      notes,
      async commit(entry, ...changes) {
        log.push(...[entry].flat())
        for (const note of changes) notes.set(note.path, note)
      },
    },
    { run: 'sort', now, ...more },
  )
  async function call(name: string, args: object) {
    const tool = work.tools.find((tool) => tool.name === name)!
    return tool.execute('id', args as never)
  }
  return {
    work,
    brief: (work.input().content as { text: string }[])[0].text,
    file: (thoughts: number[], text: string) =>
      call('file_thoughts', { thoughts, path: 'Shopping.md', text }),
    skip: (thoughts: number[]) => call('skip_thoughts', { thoughts }),
    read: (path: string) => notes.get(path)?.text,
    undo() {
      for (const note of undoRun(log, notes).changes) notes.set(note.path, note)
    },
  }
}
const link = voiceLink({ path, seconds: 42 })

test('a recording moves into the archive with the words that someone said', async () => {
  const stream = `${link}\n\nWe need milk. Also the big brown bread.\n`
  const { work, brief, file, read, undo } = sort(stream)
  assert.equal(work.thoughts, 2)
  assert.ok(!brief.includes('Recordings/'), 'The agent has no use for the sound')
  assert.match(brief, /\[2\] We need milk\. \[3\] Also the big brown bread\./)
  assert.match(brief, /I said this aloud/)
  assert.match(brief, /I wrote this on Wednesday, December 23, 2026/)
  assert.deepEqual(work.open(), [2, 3])
  await file([2], '- milk')
  assert.equal(read(streamPath), `${link}\n\nAlso the big brown bread.\n`)
  assert.equal(
    read(archive),
    `# ${now.toLocaleDateString(undefined, { dateStyle: 'full' })}\n\n## 14:32\n\n[Voice message · 0:42](Recordings/2026-12-23-090507.webm)\n\n> We need milk.\n\n→ [Shopping](../Shopping.md)\n`,
  )
  await file([3], '- big brown bread')
  assert.equal(read(streamPath), '')
  const [session] = sessions([{ path: archive, text: read(archive)! }])
  assert.equal(session.text.match(/Voice message/g)?.length, 1)
  assert.match(session.text, /^\[Voice message.*\n\n> We need milk\. Also the big brown bread\./)
  assert.equal(passagesIn(session.text).length, 2)
  undo()
  assert.equal(read(streamPath), stream)
  assert.equal(read('Shopping.md'), '# Shopping\n\n- eggs\n')
})

test('two recordings and written thoughts each keep their own words', async () => {
  const other = voiceLink({ path: folder + '2026-12-24-140000.m4a', seconds: 3 })
  const { brief, file, skip, read } = sort(`buy soap\n\n${link}\n\nWe need milk.\n\n${other}\n\nHmm.\n`)
  assert.match(brief, /I said 3, 5 aloud/)
  assert.match(brief, /I wrote 3 on Wednesday/)
  await file([1], '- soap')
  assert.ok(!read(archive)!.includes('Voice message'), 'Its words are still in the stream')
  await skip([5])
  assert.equal(read(streamPath)?.trim(), `${link}\n\nWe need milk.`)
  await file([3], '- milk')
  assert.equal(read(streamPath), '')
  const lines = read(archive)!
    .split('\n')
    .filter((line) => /^[[>]/.test(line))
    .map((line) => line.replace(/\(.*/, ''))
  assert.deepEqual(lines, [
    '> buy soap',
    '[Voice message · 0:42]',
    '> We need milk.',
    '[Voice message · 0:03]',
    '> Hmm.',
  ])
})

test('a recording without words goes into the archive, too', async () => {
  const { work, read } = sort(link + '\n')
  assert.equal(work.thoughts, 0)
  assert.equal(countThoughts(link), 0)
  assert.equal(await work.keepVoices(), 1)
  assert.equal(read(streamPath), '')
  assert.match(read(archive)!, /## 14:32\n\n\[Voice message · 0:42\]\(Recordings\//)
})

test('what someone types below a recording is not a part of it', async () => {
  const monday = new Date(2026, 11, 21)
  const { brief, file, read } = sort(`${link}\n\nWe need milk.\n\nCall Ana tomorrow.\n\nbuy soap\n`, {
    written: (line) => (line === 'Call Ana tomorrow.' ? monday : undefined),
  })
  assert.match(brief, /I said 2 aloud/)
  assert.match(brief, /I wrote 2 on Wednesday/)
  assert.match(brief, /I wrote 3 on Monday, December 21/)
  await file([2, 3, 4], '- milk\n- call Ana on December 22\n- soap')
  const lines = read(archive)!.match(/^(?:\[|>).*/gm)!
  assert.deepEqual(lines, ['> Call Ana tomorrow.', '>', '> buy soap', lines[3], '> We need milk.'])
  assert.match(lines[3], /^\[Voice message/)
})

test('undo also finds an entry whose recording someone has deleted', () => {
  const session =
    '## 14:32\n\n[Voice message · 0:42](Recordings/a.webm)\n\n> We need milk.\n\n→ [Shopping](../Shopping.md)\n'
  assert.equal(sessionMark(session), sessionMark(session.replace(/^\[Voice.*\n\n/m, '')))
  assert.notEqual(sessionMark(session), sessionMark(session.replace('milk', 'soap')))
})

test('the names of recordings are found in notes', () => {
  const names = recordingNames([
    { text: `one ${link}` },
    { text: '[a](Recordings/2026-12-23-1.m4a) and [b](<Recordings/b%C3%A9.m4a>)' },
    { text: 'nothing' },
  ])
  assert.deepEqual([...names], ['2026-12-23-090507.webm', '2026-12-23-1.m4a', 'bé.m4a'])
})

function devices(list: Recording[], remote: Record<string, string> = {}) {
  const known = new Map(list.map((one) => [one.path, one]))
  const recordings = new Map(Object.entries(remote))
  const api: Remote & { log: string[] } = {
    recordings,
    log: [],
    async putSound(path, sound, base) {
      this.log.push(sound ? 'save' : 'delete ' + base)
      if (sound) recordings.set(path, 'new')
      else recordings.delete(path)
      return sound && 'new'
    },
  }
  const here: Local = {
    async ready() {},
    list: () => [...known.values()].filter(({ state }) => state !== 'deleted'),
    get: (path) => known.get(path),
    pending: () => [...known.values()].filter(({ state, sha }) => state === 'deleted' || !sha),
    update: async (path, news) => void known.set(path, { ...known.get(path)!, ...news }),
    remove: async (path) => void known.delete(path),
    sound: async () => new ArrayBuffer(4),
    async meet(others) {
      for (const [path, sha] of others)
        if (!known.has(path)) known.set(path, { ...one, path, state: 'elsewhere', sha, listed: true })
    },
    bury: async (path, sha) => void known.set(path, { ...one, path, state: 'deleted', sha }),
    async tidy() {},
    async forget() {},
  }
  return { api, known, voices: new Voices(here) }
}
const one = { path, seconds: 42, time: said.getTime(), size: 4, state: 'done' } satisfies Recording

test('GitHub gets each recording once', async () => {
  const { api, known, voices } = devices([one])
  await voices.reconcile(api)
  assert.equal(voices.waiting.length, 1)
  await voices.send(api)
  assert.equal(known.get(path)!.sha, 'new')
  await voices.reconcile(api)
  assert.ok(known.get(path)!.listed)
  await voices.send(api)
  assert.deepEqual(api.log, ['save'])
})

test('a recording that someone deleted on another device goes here, too', async () => {
  const { api, known, voices } = devices([
    { ...one, sha: 'old', listed: true },
    // The list of files can be older than this upload.
    { ...one, path: path + '2.webm', sha: 'old' },
    { ...one, path: path + '3.webm', sha: 'old', listed: true, state: 'waiting' },
  ])
  await voices.reconcile(api)
  assert.deepEqual([...known.keys()], [path + '2.webm', path + '3.webm'])
  // Nobody has written down what it says, so GitHub gets it again.
  assert.equal(known.get(path + '3.webm')!.sha, undefined)
})

test('a recording that someone deletes here goes on GitHub, too', async () => {
  const { api, known, voices } = devices([{ ...one, sha: 'old', state: 'deleted' }], { [path]: 'old' })
  await voices.reconcile(api)
  await voices.send(api)
  assert.deepEqual(api.log, ['delete old'])
  assert.equal(known.size, 0)
  assert.equal(voices.waiting.length, 0)
})

test('someone deletes a recording and takes it back while GitHub deletes it', async () => {
  const { api, known, voices } = devices([{ ...one, sha: 'old', state: 'deleted' }], { [path]: 'old' })
  const { putSound } = api
  api.putSound = async function (...args) {
    if (!args[1]) known.set(path, one)
    return putSound.apply(this, args)
  }
  await voices.send(api)
  assert.equal(known.get(path)?.state, 'done')
  await voices.send(api)
  assert.deepEqual(api.log, ['delete old', 'save'])
})

test('someone deletes a recording while GitHub gets it', async () => {
  const { api, known, voices } = devices([one])
  const { putSound } = api
  api.putSound = async function (...args) {
    if (args[1]) known.delete(path)
    return putSound.apply(this, args)
  }
  await voices.send(api)
  await voices.send(api)
  assert.deepEqual(api.log, ['save', 'delete new'])
  assert.equal(known.size, 0)
})

test('a device hears of recordings that it does not have', async () => {
  const { api, known, voices } = devices([one], { [path]: 'old', [path + '2.webm']: 'new' })
  await voices.reconcile(api)
  assert.equal(known.get(path + '2.webm')?.state, 'elsewhere')
  assert.equal(known.get(path)?.state, 'done')
  assert.equal(voices.waiting.length, 0)
})

test('a recording that GitHub does not take is no secret', async () => {
  const { api, voices } = devices([one])
  api.putSound = async () => {
    throw new NoteError('Too large.')
  }
  await voices.send(api)
  assert.equal(voices.waiting.length, 0)
  assert.equal(voices.pending.length, 1)
  assert.deepEqual([...voices.issues], [[path, 'Too large.']])
})
