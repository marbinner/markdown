import { afterEach, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { describeModel, listModels, modelLimits, parseModels } from '../src/agent/models.ts'
import { openRouter } from '../src/agent/openRouter.ts'
import { defaults, parseSettings } from '../src/core/settings.ts'

// The fields come from https://openrouter.ai/docs/guides/overview/models.
const entry = (id: string, fields: object = {}) => ({
  id,
  canonical_slug: id,
  name: 'Demo: ' + id,
  created: 1766000000,
  context_length: 200000,
  pricing: { prompt: '0.000003', completion: '0.000015', request: '0' },
  top_provider: { context_length: 200000, max_completion_tokens: 64000, is_moderated: false },
  supported_parameters: ['tools', 'max_tokens'],
  ...fields,
})
const answer = (...data: object[]) => ({ data, total_count: data.length, links: { next: null } })

const { fetch } = globalThis
let calls = 0
let reply: () => Response
let providers: () => Response
beforeEach(() => {
  calls = 0
  providers = () => assert.fail('Asked for the providers')
  const saved = new Map<string, string>()
  Object.assign(globalThis, {
    localStorage: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
    },
    fetch: async (url: string) => {
      calls++
      if (url === 'https://openrouter.ai/api/v1/models/demo/one/endpoints') return providers()
      assert.equal(url, 'https://openrouter.ai/api/v1/models')
      return reply()
    },
  })
})
afterEach(() => {
  Object.assign(globalThis, { fetch, localStorage: undefined })
})

test('sizes and prices are read from the documented list', () => {
  const [model, auto, free] = parseModels(
    answer(
      entry('demo/large', { top_provider: { context_length: 128000, max_completion_tokens: null } }),
      entry('openrouter/auto', { pricing: { prompt: '-1', completion: '-1' }, top_provider: {} }),
      entry('demo/free:free', { pricing: { prompt: '0', completion: '0' } }),
    ),
  )
  assert.deepEqual(model, {
    id: 'demo/large',
    name: 'Demo: demo/large',
    context: 128000,
    output: undefined,
    tools: true,
    input: 3,
    reply: 15,
  })
  assert.equal(describeModel(model), '128K context · $3.00 in · $15.00 out')
  assert.equal(describeModel(auto), '200K context · Price varies')
  assert.equal(describeModel(free), '200K context · Free')
  assert.deepEqual(
    parseModels(
      answer(entry('no slash'), entry('demo/x', { context_length: null, top_provider: null }), {}),
    ),
    [],
  )
  for (const body of [null, {}, { data: 'no' }]) assert.throws(() => parseModels(body), /cannot read/)
})

test('only models that can use tools and hold the instructions are offered', async () => {
  reply = () =>
    Response.json(
      answer(
        entry('demo/good'),
        entry('~demo/latest'),
        entry('demo/no-tools', { supported_parameters: ['max_tokens'] }),
        entry('demo/tiny', { context_length: 4096, top_provider: { context_length: 4096 } }),
      ),
    )
  const models = await listModels()
  assert.deepEqual(
    models.map(({ id }) => id),
    ['demo/good', '~demo/latest'],
  )
  // Whatever can be chosen can be saved and loaded again.
  for (const { id } of models)
    assert.equal(parseSettings(JSON.stringify({ agent: { model: id } }), false).agent.model, id)
  reply = () => new Response('', { status: 503 })
  await assert.rejects(listModels(), /503/)
})

test('the size of an unknown model is looked up once and stays tied to that model', async () => {
  reply = () =>
    Response.json(
      answer(entry('demo/one'), entry('demo/two', { top_provider: { context_length: 50000 } })),
    )
  assert.equal((await modelLimits(defaults(false).agent.model)).context, 1048576)
  assert.equal(calls, 0)
  const one = { id: 'demo/one', name: 'Demo: demo/one', context: 200000, output: 64000 }
  assert.deepEqual(await modelLimits('demo/one'), one)
  assert.deepEqual(await modelLimits('demo/one'), one)
  assert.equal(calls, 1)
  assert.equal((await modelLimits('demo/two')).context, 50000)
  // Routing variants are not in the list. Their model is.
  assert.deepEqual(await modelLimits('demo/one:nitro'), { ...one, id: 'demo/one:nitro' })
})

test('a failed lookup assumes a small model and is tried again later', async () => {
  reply = () => {
    throw new TypeError('Failed to fetch')
  }
  assert.deepEqual(await modelLimits('demo/one'), { id: 'demo/one', context: 32768 })
  reply = () => Response.json(answer(entry('demo/one')))
  assert.equal((await modelLimits('demo/private')).context, 32768)
  assert.equal((await modelLimits('demo/one')).context, 200000)
})

test('the longest reply is that of any provider, not the one in the list', async () => {
  const listed = entry('demo/one', {
    top_provider: { context_length: 200000, max_completion_tokens: 4096 },
  })
  const offers = (...outputs: (number | null)[]) =>
    Response.json({
      data: { endpoints: outputs.map((max_completion_tokens) => ({ max_completion_tokens })) },
    })
  reply = () => Response.json(answer(listed))
  // It is unknown for now, and asked again before the next run.
  providers = () => new Response('', { status: 503 })
  assert.equal((await modelLimits('demo/one')).output, 4096)
  providers = () => offers(4096, 131072, 65536)
  assert.equal((await modelLimits('demo/one')).output, 131072)
  assert.equal(calls, 3)
  assert.equal((await modelLimits('demo/one')).output, 131072)
  assert.equal(calls, 3)
  for (const [outputs, longest] of [
    [[4096, 8192], 8192],
    [[4096, null], undefined],
    [[], undefined],
  ] as const) {
    localStorage.setItem('folio:undefinedmodel', '[]')
    providers = () => offers(...outputs)
    assert.equal((await modelLimits('demo/one')).output, longest)
  }
})

test('providers without tools do not count, unless there are no others', async () => {
  reply = () =>
    Response.json(
      answer(
        entry('demo/one', { top_provider: { context_length: 200000, max_completion_tokens: 16384 } }),
      ),
    )
  const long = { max_completion_tokens: 117964, supported_parameters: ['max_tokens'] }
  const able = { max_completion_tokens: 16384, supported_parameters: ['max_tokens', 'tools'] }
  providers = () => Response.json({ data: { endpoints: [long, able, long] } })
  assert.equal((await modelLimits('demo/one')).output, 16384)
  localStorage.setItem('folio:undefinedmodel', '[]')
  providers = () => Response.json({ data: { endpoints: [long] } })
  assert.equal((await modelLimits('demo/one')).output, 117964)
})

test('a reply can take a share of the window, up to what is reasonable', () => {
  const longest = (context: number, output?: number) =>
    openRouter({ id: 'demo/one', context, output }, false).maxTokens
  assert.equal(longest(1048576), 32768)
  assert.equal(longest(1048576, 943718), 32768)
  assert.equal(longest(200000, 4096), 4096)
  assert.equal(longest(65536), 16384)
  assert.equal(longest(32768), 8192)
  assert.equal(longest(16384), 8192)
})
