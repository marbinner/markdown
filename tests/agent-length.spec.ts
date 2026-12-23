import { expect, test, type Page } from '@playwright/test'
import { ask, enterKey, model, modelsUrl, open, router, url } from './agentMock'

const events = (page: Page) => page.locator('#chat-log .chat-event')
const replies = (page: Page) => page.locator('#chat-log .chat-reply')
const allow = { 'Access-Control-Allow-Origin': '*' }

test('a reply that is too long goes on by itself', async ({ page }) => {
  const { requests, errors } = await router(page, [
    { cut: 'The first half' },
    'and the second half.',
    'You are welcome.',
  ])
  await open(page)
  await enterKey(page)
  await ask(page, 'Explain it at length')
  await expect(replies(page)).toHaveCount(2)
  await expect(replies(page).last()).toContainText('and the second half.')
  await expect(events(page)).toHaveText([
    'This reply was too long and got cut off.',
    'The agent goes on by itself.',
  ])
  // Nobody wrote that, so it is not shown as a message.
  await expect(page.locator('.chat-user')).toHaveText(['Explain it at length'])
  await expect(page.getByLabel('Message agent')).toHaveValue('')
  expect(requests[0].max_tokens).toBe(32768)
  expect(requests[1].messages.at(-2)).toMatchObject({ role: 'assistant', content: 'The first half' })
  expect(JSON.stringify(requests[1].messages.at(-1))).toContain('Go on exactly where it stopped')
  // The same after a reload.
  await page.reload()
  await page.locator('.cm-content').focus()
  await open(page)
  await expect(events(page)).toHaveCount(2)
  await expect(page.locator('.chat-user')).toHaveText(['Explain it at length'])
  await enterKey(page)
  await ask(page, 'Thanks')
  await expect(replies(page).last()).toContainText('You are welcome.')
  expect(errors).toEqual([])
})

test('a note that is too long for one reply is written in parts', async ({ page }) => {
  const { requests, errors } = await router(page, [
    { cut: [['write', { path: 'Long.md', content: '# Long and unfinis' }]] },
    [['write', { path: 'Long.md', content: '# Long\n\nPart one.\n' }]],
    'The note is there.',
  ])
  await open(page)
  await enterKey(page)
  await ask(page, 'Write a long note')
  await expect(replies(page).last()).toContainText('The note is there.')
  // The first call could lack its end, so it must not run.
  await expect(page.locator('#chat-log')).not.toContainText('unfinis\n')
  const result = requests[1].messages.at(-1)!
  expect(result.role).toBe('tool')
  expect(JSON.stringify(result.content)).toContain('was not executed')
  expect(JSON.stringify(result.content)).toContain('Write less at once.')
  expect(requests).toHaveLength(3)
  expect(errors).toEqual([])
})

test('replies that stay too long come to an end', async ({ page }) => {
  const { requests } = await router(page, [
    { cut: '' },
    { cut: '' },
    { cut: '' },
    { cut: 'Still going' },
    'Fine.',
  ])
  await open(page)
  await enterKey(page)
  await ask(page, 'Think forever')
  await expect(page.locator('.chat-reply .error')).toHaveText(
    'Stopped after 4 replies in a row that were too long. Ask for less at once, or choose another model with /model.',
  )
  expect(requests).toHaveLength(4)
  await ask(page, 'Be brief')
  await expect(replies(page).last()).toContainText('Fine.')
})

test('with little credit left the agent asks for a shorter reply', async ({ page }) => {
  const { requests } = await router(page, ['A short answer.'])
  const asked: number[] = []
  const message =
    'This request requires more credits, or fewer max_tokens. You requested up to 32768 tokens, but can only afford 5120.'
  await page.route(
    url,
    (route) => {
      asked.push(route.request().postDataJSON().max_tokens)
      return route.fulfill({ status: 402, headers: allow, json: { error: { message, code: 402 } } })
    },
    { times: 1 },
  )
  await open(page)
  await enterKey(page)
  await ask(page, 'What is this?')
  await expect(replies(page).last()).toContainText('A short answer.')
  await expect(page.locator('.chat-reply .error')).toHaveCount(0)
  expect([...asked, requests[0].max_tokens]).toEqual([32768, 5120])
})

test('the limit of a single provider does not hold for the others', async ({ page }) => {
  const { requests } = await router(page, ['One.', 'Two.'])
  const listed = {
    id: model,
    name: 'Many providers',
    context_length: 1048576,
    pricing: { prompt: '0.0000001', completion: '0.0000001' },
    top_provider: { context_length: 1048576, max_completion_tokens: 4096 },
    supported_parameters: ['tools', 'max_tokens'],
  }
  await page.unroute(modelsUrl)
  await page.route(modelsUrl, (route) => route.fulfill({ headers: allow, json: { data: [listed] } }))
  let surveys = 0
  await page.route(modelsUrl + '/**', (route) => {
    surveys++
    const endpoints = [4096, 943718, 131072].map((tokens) => ({ max_completion_tokens: tokens }))
    return route.fulfill({ headers: allow, json: { data: { id: model, endpoints } } })
  })
  await open(page)
  await enterKey(page)
  await ask(page, '/model')
  await page.getByRole('option', { name: 'Many providers' }).click()
  await ask(page, 'First')
  await expect(replies(page).last()).toContainText('One.')
  await ask(page, 'Second')
  await expect(replies(page).last()).toContainText('Two.')
  expect(requests.map(({ max_tokens }) => max_tokens)).toEqual([32768, 32768])
  expect(surveys).toBe(1)
})
