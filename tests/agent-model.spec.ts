import { test, expect, type Page } from '@playwright/test'
import { ask, close, enterKey, model, modelsUrl, open, router, seedConversation } from './agentMock'

// The fields come from https://openrouter.ai/docs/guides/overview/models.
const entry = (id: string, name: string, context: number, prompt: string, completion: string) => ({
  id,
  name,
  context_length: context,
  pricing: { prompt, completion },
  top_provider: { context_length: context, max_completion_tokens: 64000 },
  supported_parameters: ['tools', 'max_tokens'],
})
const list = [
  entry('demo/large', 'Demo: Large', 1000000, '0.000005', '0.000025'),
  entry('demo/small', 'Demo: Small', 20000, '0', '0'),
  { ...entry('demo/talker', 'Demo: Talker', 200000, '0', '0'), supported_parameters: [] },
  entry(model, 'DeepSeek: Flash', 1048576, '0.00000003', '0.0000003'),
]
async function mockModels(page: Page, data: object[] = list) {
  const calls: Record<string, string>[] = []
  await page.route(modelsUrl, async (route) => {
    calls.push(route.request().headers())
    await route.fulfill({ json: { data }, headers: { 'Access-Control-Allow-Origin': '*' } })
  })
  return calls
}

test('/model lists models that can edit notes, filters them and remembers the choice', async ({
  page,
}) => {
  const { requests, errors } = await router(page, ['Hello from the large one.'])
  const calls = await mockModels(page)
  await open(page)
  await enterKey(page)
  expect(calls).toHaveLength(0)
  await ask(page, '/model')
  const options = page.locator('#chat-models').getByRole('option')
  await expect(options).toHaveCount(3)
  await expect(options.nth(0)).toContainText('DeepSeek: Flash · current')
  await expect(options.nth(1)).toHaveText('Demo: Large1M context · $5.00 in · $25.00 out')
  await expect(options.nth(2)).toContainText('Free')
  expect(calls[0].authorization).toBeUndefined()
  await expect(page.getByLabel('Filter models')).toBeFocused()
  await page.keyboard.type('nothing like it')
  await expect(page.locator('#chat-panel')).toContainText('No matches.')
  await page.getByLabel('Filter models').fill('large demo')
  await expect(options).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(page.locator('#chat-alert')).toContainText('Now using Demo: Large.')
  await expect(page.getByLabel('Message agent')).toBeFocused()
  await ask(page, 'Hello')
  await expect(page.locator('#chat-log')).toContainText('Hello from the large one.')
  expect(requests[0].model).toBe('demo/large')
  // Its size came with the choice. Nothing had to be asked again.
  expect(calls).toHaveLength(1)
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page)
  await expect(page.locator('#chat-title')).toHaveAttribute('title', /demo\/large/)
  expect(errors).toEqual([])
})

test('the model list is found in the command palette and survives a failed connection', async ({
  page,
}) => {
  await router(page, [])
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox').fill('change agent model')
  await expect(page.getByRole('option', { selected: true })).toContainText('Choose the agent’s model')
  await page.keyboard.press('Enter')
  await expect(page.locator('#chat-panel')).toContainText('Could not load the models from OpenRouter.')
  await page.keyboard.press('Escape')
  await expect(page.locator('#chat-panel')).toBeHidden()
  await close(page)
})

// More than an unknown model is trusted with, and less than any chat may grow to.
const talk = Array.from({ length: 16 }, (_, i) => 'Discussion #' + i + ' ' + 'math '.repeat(1600))
async function setByHand(page: Page, id: string) {
  await page.evaluate((id) => {
    const key = Object.keys(localStorage).find((key) => key.endsWith('config.json'))!
    const config = JSON.parse(localStorage.getItem(key)!)
    localStorage.setItem(key, JSON.stringify({ ...config, agent: { ...config.agent, model: id } }))
  }, id)
  await seedConversation(page, talk)
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
}

test('a model set by hand is looked up once, so a large one is not treated as small', async ({
  page,
}) => {
  const { requests } = await router(page, ['I read it all.', 'And again.'])
  const calls = await mockModels(page)
  await setByHand(page, 'demo/large')
  await open(page)
  await enterKey(page)
  await ask(page, 'Go on')
  await expect(page.locator('#chat-log')).toContainText('I read it all.')
  expect(requests).toHaveLength(1)
  expect(requests[0].model).toBe('demo/large')
  expect(JSON.stringify(requests[0])).toContain('Discussion #0 ')
  await ask(page, 'And now')
  await expect(page.locator('#chat-log')).toContainText('And again.')
  expect(calls).toHaveLength(1)
})

test('a model nobody can look up counts as small, and the chat says what a summary means', async ({
  page,
}) => {
  const { requests, errors } = await router(page, ['It was about calculus.', 'A new reply.'])
  await setByHand(page, 'private/unlisted')
  await open(page)
  await enterKey(page)
  await ask(page, 'Go on')
  await expect(page.locator('#chat-log')).toContainText('A new reply.')
  expect(requests).toHaveLength(2)
  expect(requests[1].model).toBe('private/unlisted')
  expect(JSON.stringify(requests[1])).not.toContain('Discussion #0 ')
  await expect(page.locator('#chat-log')).toContainText('The agent now works from this summary.')
  await expect(page.locator('#chat-log')).toContainText('can read them again')
  expect(errors).toEqual([])
})
