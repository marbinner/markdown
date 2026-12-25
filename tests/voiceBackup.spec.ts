import { expect, test, type Page } from '@playwright/test'
import { key } from './agentMock'
import { connect, repository } from './github'
import { fakeMicrophone, recordings, speechModel } from './microphone'

const recorder = (page: Page) => page.getByRole('toolbar', { name: 'Voice message' })
/** Don't wait until nobody has written for a while. */
async function backUp(page: Page) {
  await page.locator('.cm-content').focus()
  await page.keyboard.type(':sync')
  await page.keyboard.press('Enter')
}

test('GitHub gets the sound of a voice message once, before anyone has written it down', async ({
  page,
}) => {
  const github = repository({ 'Lemma.md': 'Zorn' })
  await fakeMicrophone(page)
  await speechModel(page, ['We need milk.'])
  await github.install(page)
  await connect(page)
  await page.locator('.cm-content').focus()
  await page.keyboard.type(' vm')
  await expect(recorder(page).locator('time')).toHaveText('0:01')
  await recorder(page).getByRole('button', { name: 'Done' }).click()
  const saved = () => github.writes.filter((write) => write.includes('/Recordings/'))
  await expect(page.locator('#toast')).toContainText('as soon as it has a key')
  await backUp(page)
  await expect.poll(saved).toHaveLength(1)
  const { list, sounds } = await recordings(page)
  const [{ path }] = list
  expect(list).toMatchObject([{ state: 'waiting' }])
  expect(saved()).toEqual(['PUT ' + path])
  expect(github.text(path)).toBe(sounds[0])

  await page.locator('#toast').getByRole('button', { name: 'Add key' }).click()
  await page.getByLabel('OpenRouter API key').fill(key)
  await page.getByRole('button', { name: 'Use once' }).click()
  await expect.poll(async () => (await recordings(page)).list).toMatchObject([{ state: 'done' }])
  await backUp(page)
  await expect
    .poll(() => github.text('Stream of thought.md'))
    .toMatch(/^\[Voice message · 0:0[12]\]\(.*\)\n\nWe need milk\.\n$/)
  expect(saved()).toHaveLength(1)
})

const sentence = (page: Page) => page.locator('#status').getAttribute('title')
/** A recording without a key, so that nobody writes it down. */
async function say(page: Page) {
  await page.locator('.cm-content').focus()
  await page.keyboard.type(' vm')
  await expect(recorder(page).locator('time')).toHaveText('0:01')
  await recorder(page).getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('#toast')).toContainText('as soon as it has a key')
}

test('a recording that waits on one device is in the archive of the others, too', async ({
  page,
  browser,
}) => {
  const github = repository({ 'Lemma.md': 'Zorn' })
  await fakeMicrophone(page)
  await github.install(page)
  await connect(page)
  await say(page)
  await expect.poll(() => sentence(page)).toContain('1 voice message will be backed up')
  await backUp(page)
  await expect.poll(() => sentence(page)).toContain('Everything is backed up.')

  const other = await browser.newPage()
  const heard = await speechModel(other, ['We need milk.'])
  await github.install(other)
  await connect(other)
  await other.locator('.cm-content').focus()
  await other.keyboard.type(' vj')
  const waiting = other.locator('.voice-unwritten')
  await expect(waiting).toContainText('From another device')
  // The first one may be about to do that, so nobody does it by themselves.
  expect(heard).toHaveLength(0)
  await waiting.getByRole('button', { name: 'Write it down' }).click()
  await expect(waiting).toContainText('Waiting for an OpenRouter key')
  await waiting.getByRole('button', { name: 'Add key' }).click()
  await other.getByLabel('OpenRouter API key').fill(key)
  await other.getByRole('button', { name: 'Use once' }).click()
  await expect.poll(() => heard.length).toBe(1)
  await expect.poll(async () => (await recordings(other)).list).toMatchObject([{ state: 'done' }])
  await other.close()
})

test('whoever keeps notes that are gone on GitHub keeps the recordings, too', async ({ page }) => {
  const notes = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`Note ${i}.md`, `Text ${i}`]))
  const github = repository(notes)
  await fakeMicrophone(page)
  await github.install(page)
  await connect(page)
  await say(page)
  await backUp(page)
  const [{ path }] = (await recordings(page)).list
  await expect.poll(() => github.text(path)).toBeTruthy()
  await page.evaluate(async (path) => {
    // As if its words had been in the notes for a while.
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('folio:' + location.pathname + ':recordings')
      request.onsuccess = () => resolve(request.result)
    })
    const store = () => db.transaction('list', 'readwrite').objectStore('list')
    const one = await new Promise<object>((resolve) => {
      const request = store().get(path)
      request.onsuccess = () => resolve(request.result)
    })
    const request = store().put({ ...one, state: 'done', listed: true }, path)
    await new Promise((resolve) => (request.onsuccess = resolve))
    db.close()
  }, path)
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  github.change((files) => files.clear())
  github.set('README.md', 'Another branch')
  await backUp(page)
  await expect(page.locator('#status')).toHaveText('Sync paused')
  await page.locator('#status').click()
  await page.getByRole('button', { name: /^Keep my notes/ }).click()
  await expect.poll(() => github.text('Note 3.md')).toBe('Text 3')
  await backUp(page)
  await expect.poll(() => github.text(path)).toBeTruthy()
  expect((await recordings(page)).list).toMatchObject([{ path, state: 'done' }])
})
