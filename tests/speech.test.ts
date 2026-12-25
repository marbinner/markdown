import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SpeechError, speechModels, spokenText, writeDown, type Spoken } from '../src/agent/speech.ts'

const path = 'Stream of thought/Recordings/2026-12-23-090507.m4a'
const job = { path, sound: new Uint8Array([1, 2, 3]).buffer, apiKey: 'test-key' }
type Reply = { status?: number; body?: unknown; headers?: Record<string, string> } | Error

/** Answer the requests with these, one after the other, without any waiting. */
async function answering(replies: Reply[], work: () => ReturnType<typeof writeDown>) {
  const asked: { model: string; input_audio: { data: string; format: string } }[] = []
  const [real, later] = [globalThis.fetch, globalThis.setTimeout]
  globalThis.fetch = async (_url, options) => {
    asked.push(JSON.parse(String(options!.body)))
    const reply = replies.shift() ?? new Error('Nobody expects this request')
    if (reply instanceof Error) throw reply
    const { status = 200, body = {}, headers } = reply
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers })
  }
  globalThis.setTimeout = ((run: () => void) => later(run, 0)) as typeof setTimeout
  try {
    // The tests know which of the two they expect.
    const result = await work().catch((error) => error as never)
    return { asked, result: result as Spoken & SpeechError }
  } finally {
    globalThis.fetch = real
    globalThis.setTimeout = later
  }
}
const [first, second] = speechModels
const models = (asked: { model: string }[]) => asked.map(({ model }) => model)

test('a model gets the sound and answers with the words', async () => {
  const usage = { seconds: 3, cost: 0.0002 }
  const { asked, result } = await answering([{ body: { text: ' We need milk. ', usage } }], () =>
    writeDown(job),
  )
  assert.equal(result.text, 'We need milk.')
  assert.equal(result.usage?.cost.total, 0.0002)
  assert.deepEqual(asked, [{ model: first, input_audio: { data: 'AQID', format: 'm4a' } }])
})

test('another model steps in when the first one has a problem', async () => {
  const down = { status: 502, body: { error: { code: 502, message: 'Provider returned error' } } }
  const { asked, result } = await answering([down, down, { body: { text: 'milk' } }], () =>
    writeDown(job),
  )
  assert.equal(result.text, 'milk')
  assert.deepEqual(models(asked), [first, first, second])

  // It may just not like the format.
  const refused = { status: 400, body: { success: false, error: { name: 'ZodError', message: '[]' } } }
  const other = await answering([refused, { body: { text: 'milk' } }], () => writeDown(job))
  assert.deepEqual(models(other.asked), [first, second])

  // The one that someone has chosen comes first.
  const own = await answering([refused, { body: { text: 'milk' } }], () =>
    writeDown({ ...job, model: 'openai/whisper-1' }),
  )
  assert.deepEqual(models(own.asked), ['openai/whisper-1', first])
})

test('nobody asks again when it takes a person to help', async () => {
  for (const status of [401, 402, 403, 413]) {
    const { asked, result } = await answering([{ status, body: { error: { message: 'No' } } }], () =>
      writeDown(job),
    )
    assert.equal(asked.length, 1)
    assert.ok(result instanceof SpeechError && !result.passes)
  }
  const { result } = await answering([{ status: 401 }], () => writeDown(job))
  assert.match(result.message, /key/)
})

test('without a connection, or with a busy server, it can wait', async () => {
  const offline = await answering([new TypeError('Failed to fetch')], () => writeDown(job))
  assert.equal(offline.asked.length, 1)
  assert.ok(offline.result.passes)
  const busy = { status: 429, body: 'busy', headers: { 'Retry-After': '60' } }
  const { asked, result } = await answering([busy, busy], () => writeDown(job))
  assert.deepEqual(models(asked), [first, second])
  assert.ok(result.passes)
  assert.equal(result.message, 'OpenRouter is busy.')
})

test('an error that comes as a success is an error', async () => {
  const body = { error: { code: 402, message: 'Insufficient credits' } }
  const { result } = await answering([{ body }], () => writeDown(job))
  assert.equal(result.status, 402)
  const empty = await answering([{ body: '' }, { body: '' }, { body: '' }, { body: '' }], () =>
    writeDown(job),
  )
  assert.equal(empty.result.status, 502)
})

test('sounds and made-up words are not what someone said', () => {
  assert.equal(spokenText('[silence]'), '')
  assert.equal(spokenText(' ... '), '')
  assert.equal(spokenText('(coughs) We need milk. [background noise]'), 'We need milk.')
  assert.equal(spokenText('the set (a, b) and [x]'), 'the set (a, b) and [x]')
  assert.equal(spokenText('Thank you.', 'openai/whisper-1'), '')
  assert.equal(spokenText('Thank you.', first), 'Thank you.')
  assert.equal(spokenText('one \r\n\r\n\r\n\r\n two'), 'one\ntwo')
})
