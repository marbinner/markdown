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
    'The agent was asked to go on.',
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
  // Of the requests to go on, only the one that led to some text is still there.
  expect(JSON.stringify(requests[4].messages).match(/Go on exactly where it stopped/g)).toHaveLength(1)
})

test('a message during a reply that is too long gets an answer', async ({ page }) => {
  let end!: (text: { cut: string }) => void
  const last = new Promise<{ cut: string }>((resolve) => (end = resolve))
  const { requests } = await router(page, [{ cut: '' }, { cut: '' }, { cut: '' }, last, 'One sentence.'])
  await open(page)
  await enterKey(page)
  await ask(page, 'Think forever')
  await expect.poll(() => requests.length).toBe(4)
  await ask(page, 'Just one sentence, please')
  await expect(page.locator('#chat-queue')).toContainText('Just one sentence, please')
  end({ cut: 'On and on' })
  await expect(replies(page).last()).toContainText('One sentence.')
  await expect(page.locator('.chat-reply .error')).toHaveCount(0)
  await expect(page.locator('.chat-user').last()).toHaveText('Just one sentence, please')
})

test('if no provider allows the usual length, the agent asks for a shorter reply', async ({ page }) => {
  const { requests } = await router(page, ['Here you go.'])
  const message = 'No endpoints found that can handle the requested parameters.'
  await page.route(
    url,
    (route) => route.fulfill({ status: 404, headers: allow, json: { error: { message, code: 404 } } }),
    { times: 1 },
  )
  await open(page)
  await enterKey(page)
  await ask(page, 'What is this?')
  await expect(replies(page).last()).toContainText('Here you go.')
  expect(requests[0].max_tokens).toBe(8192)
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
    const endpoints = [4096, 943718, 131072].map((tokens) => ({
      max_completion_tokens: tokens,
      supported_parameters: ['tools', 'max_tokens'],
    }))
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
