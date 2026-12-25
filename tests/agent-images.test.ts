import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import type { Message } from '@earendil-works/pi-ai'
import { editorPrompt, imagesWait, promptText, serializeForSummary, user } from '../src/agent/context.ts'
import { explain } from '../src/agent/errors.ts'
import { latestPictures, maxPictures, picturesOf, type Picture } from '../src/agent/images.ts'
import { modelLimits, parseModels, rememberLimits } from '../src/agent/models.ts'
import { requestHistory } from '../src/agent/requests.ts'
import { usageStats } from '../src/agent/usage.ts'
import type { EditorSnapshot } from '../src/core/editorContext.ts'
import { defaults, parseSettings } from '../src/core/settings.ts'

const picture = (name: string): Picture => ({
  type: 'image',
  mimeType: 'image/webp',
  data: name,
  thumb: 'data:image/webp;base64,' + name,
})
const snapshot = { version: 1, path: 'A.md' } as unknown as EditorSnapshot
const prompt = (text: string, ...names: string[]) =>
  editorPrompt(text, snapshot, { pictures: names.map(picture) })
const names = (messages: Message[]) => messages.map((m) => picturesOf(m).map(({ data }) => data))

test('images stand between the editor context and the text, which can be missing', () => {
  const types = ({ content }: Message) => (content as { type: string }[]).map(({ type }) => type)
  assert.deepEqual(types(prompt('Why?', 'a', 'b')), ['text', 'image', 'image', 'text'])
  assert.deepEqual(types(prompt('', 'a')), ['text', 'image'])
  assert.equal(promptText(prompt('Why?', 'a')), 'Why?')
  assert.equal(promptText(prompt('', 'a')), '')
})

test('a request repeats only the latest images', () => {
  const many = Array.from({ length: maxPictures - 1 }, (_, i) => 'new' + i)
  const messages = [
    prompt('One', 'old1', 'old2'),
    user('Between'),
    prompt('Two', 'last'),
    prompt('', ...many),
  ]
  const kept = latestPictures(messages)
  assert.deepEqual(names(kept), [[], [], ['last'], many])
  assert.match(JSON.stringify(kept[0]), /One.*\[2 images from earlier, no longer attached\]/)
  assert.equal(kept[1], messages[1])
  // The original stays as it was.
  assert.deepEqual(names(messages)[0], ['old1', 'old2'])
  // The chat keeps only small copies of old images.
  assert.deepEqual(names(latestPictures([prompt('One', '')])), [[]])
})

test('a summary names images and never holds them', () => {
  const text = serializeForSummary([prompt('Why?', 'secret'), prompt('And this?', 'a', 'b')])
  assert.match(text, /user: \[1 image\].*Why\?/s)
  assert.match(text, /user: \[2 images\].*And this\?/s)
  assert.doesNotMatch(text, /secret/)
})

test('the saved requests leave the data of images out', () => {
  const requests = requestHistory()
  const url = 'data:image/webp;base64,' + 'A'.repeat(4000)
  const content = [{ type: 'image_url', image_url: { url } }]
  const entry = requests.capture({ model: 'm', messages: [{ role: 'user', content }] }, 'chat', 'key')
  assert.ok(JSON.stringify(entry).length < 400)
  assert.match(entry.messages[0], /data:image\/webp;base64,\[image data omitted\]/)
})

test('an error about images leads to the model for images', () => {
  const error = (message: string) => '404: ' + JSON.stringify({ error: { message, code: 404 } })
  assert.equal(
    explain(error('No endpoints found that support image input')),
    'OpenRouter: No endpoints found that support image input (404). Choose a model for images with /image-model in chat.',
  )
  assert.equal(explain(error('No such model')), 'OpenRouter: No such model (404).')
})

test('a broken connection says what to do, not what the browser calls it', () => {
  // Chromium, Firefox and Safari each have their own words.
  for (const words of ['Failed to fetch', 'NetworkError when attempting to fetch.', 'Load failed'])
    assert.equal(
      explain('Connection error.: ' + words),
      'Could not reach OpenRouter. Check your internet connection, then try again.',
    )
  assert.equal(explain('Stream ended without finish_reason'), 'The answer broke off. Try again.')
})

test('images without an answer still wait for one', () => {
  const log = (...messages: Message[]) =>
    messages.map((message) => ({ kind: 'message' as const, message }))
  const answer = (stopReason: string) =>
    ({ role: 'assistant', content: [{ type: 'text', text: 'Yes.' }], stopReason }) as unknown as Message
  assert.equal(imagesWait([]), false)
  assert.equal(imagesWait(log(prompt('Why?', 'a'), answer('error'))), true)
  assert.equal(imagesWait(log(prompt('Why?', 'a'), answer('aborted'), prompt('Again'))), true)
  assert.equal(imagesWait(log(prompt('Why?', 'a'), answer('stop'))), false)
  assert.equal(
    imagesWait(log(prompt('Why?', 'a'), answer('stop'), prompt('So?'), answer('error'))),
    false,
  )
})

test('photos that became text count in the usage, but not in the conversation', () => {
  const usage = (total: number) => ({
    input: total,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: total,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0.5, totalFromProvider: true },
  })
  const entry = {
    kind: 'photo' as const,
    path: 'A.md',
    images: [],
    text: 'x',
    usage: [usage(5), usage(7)],
  }
  const { calls, tokens, cost } = usageStats([entry])
  assert.deepEqual({ calls, tokens, cost }, { calls: 2, tokens: 12, cost: 1 })
})

test('the model for images is a setting of its own, which older settings lack', () => {
  assert.equal(defaults(false).agent.imageModel, '')
  const parse = (agent: object) => parseSettings(JSON.stringify({ agent }), false).agent
  assert.deepEqual(parse({ model: 'demo/one' }), {
    model: 'demo/one',
    imageModel: '',
    voiceModel: '',
    instructions: '',
  })
  assert.equal(parse({ imageModel: 'demo/eyes' }).imageModel, 'demo/eyes')
  for (const imageModel of ['no slash', 1, null]) assert.throws(() => parse({ imageModel }), /model ID/)
})

const { fetch } = globalThis
let listed: object[] | undefined
let saved: Map<string, string>
let calls = 0
beforeEach(() => {
  calls = 0
  saved = new Map()
  Object.assign(globalThis, {
    localStorage: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
    },
    fetch: async () => {
      calls++
      return listed ? Response.json({ data: listed }) : new Response('', { status: 503 })
    },
  })
})
afterEach(() => {
  Object.assign(globalThis, { fetch, localStorage: undefined })
})
const entry = (id: string, input_modalities?: unknown) => ({
  id,
  context_length: 100000,
  supported_parameters: ['tools'],
  architecture: { input_modalities },
})

test('the list says which models read images', () => {
  const data = [entry('a/eyes', ['text', 'image']), entry('a/text', ['text']), entry('a/unknown')]
  assert.deepEqual(
    parseModels({ data }).map(({ images }) => images),
    [true, false, undefined],
  )
})

test('whether a model reads images is looked up only when there are some', async () => {
  const { model } = defaults(false).agent
  listed = [entry(model, ['text']), entry('a/eyes', ['image'])]
  assert.equal((await modelLimits(model)).images, undefined)
  assert.equal(calls, 0)
  assert.equal((await modelLimits(model, true)).images, false)
  assert.equal((await modelLimits(model, true)).images, false)
  assert.equal(calls, 1)
  assert.equal((await modelLimits('a/eyes:nitro', true)).images, true)
  // The other one is still remembered.
  assert.equal((await modelLimits(model, true)).images, false)
  assert.equal(calls, 2)
})

test('without an answer nobody claims to know, and earlier versions saved one model', async () => {
  listed = undefined
  rememberLimits({ id: 'demo/one', context: 50000 })
  const [key] = saved.keys()
  saved.set(key, JSON.stringify({ id: 'demo/one', context: 50000 }))
  assert.deepEqual(await modelLimits('demo/one', true), {
    id: 'demo/one',
    context: 50000,
    output: undefined,
  })
  assert.equal(calls, 1)
  for (const broken of ['{', 'null', '[null]', '"x"']) {
    saved.set(key, broken)
    assert.equal((await modelLimits('demo/one')).context, 32768)
  }
})
