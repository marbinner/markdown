import { readFile } from 'node:fs/promises'
import { devices, expect, test, type Page } from '@playwright/test'
import { close, enterKey, open, router } from './agentMock'
import { fakeMicrophone, recordings, speechModel } from './microphone'

const stream = 'Stream of thought.md'
const toast = (page: Page) => page.locator('#toast')
const recorder = (page: Page) => page.getByRole('toolbar', { name: 'Voice message' })
const button = (page: Page, name: string) => recorder(page).getByRole('button', { name })
const field = (page: Page) => page.getByLabel('Message for your notes')
const mic = (page: Page) => page.getByRole('button', { name: 'Record a voice message' })
const file = (thoughts: number[], path: string, text: string): [string, object] => [
  'file_thoughts',
  { thoughts, path, text },
]
/** What the notes say, as they are saved. */
const notes = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('folio:' + location.pathname)
      request.onsuccess = () => resolve(request.result)
    })
    const all = await new Promise<{ path: string; text: string; deleted?: boolean }[]>((resolve) => {
      const request = db.transaction('notes').objectStore('notes').getAll()
      request.onsuccess = () => resolve(request.result)
    })
    db.close()
    return Object.fromEntries(all.filter((n) => !n.deleted).map(({ path, text }) => [path, text]))
  })
/** Talk for a second and a half, which is long enough to count. */
async function say(page: Page, start = () => page.keyboard.type(' vm')) {
  await start()
  await expect(recorder(page).locator('time')).toHaveText('0:01')
  await button(page, 'Done').click()
}
async function withKey(page: Page) {
  await open(page)
  await enterKey(page)
  await close(page)
}
const goOffline = (page: Page, off: boolean) =>
  page.evaluate((off) => {
    Object.defineProperty(navigator, 'onLine', { value: !off, configurable: true })
    window.dispatchEvent(new Event(off ? 'offline' : 'online'))
  }, off)

test('a voice message goes into the notes, and its sound into the archive', async ({ page }) => {
  await fakeMicrophone(page)
  const heard = await speechModel(page, ['We need milk. The talk starts with the hairy ball.'])
  const { requests, errors } = await router(page, [
    [file([2], 'Shopping.md', '- Milk'), file([3], 'Talk.md', 'Start with the hairy ball.')],
  ])
  await withKey(page)
  await page.keyboard.type(' vm')
  await expect(recorder(page)).toBeVisible()
  await expect(recorder(page).getByRole('status')).toContainText('your recording goes to OpenRouter')
  // Nothing keeps anyone from writing on.
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(recorder(page).locator('time')).toHaveText('0:01')
  await button(page, 'Done').click()
  await expect(recorder(page)).toBeHidden()
  await expect(toast(page)).toHaveText('Sorted into Shopping and Talk.ShowUndo')
  expect(await page.evaluate(() => window.microphone.open)).toBe(0)
  expect(heard).toHaveLength(1)
  expect(heard[0]).toMatchObject({ model: 'elevenlabs/scribe-v3', format: 'm4a' })
  expect(heard[0].sound).toMatch(/^(la ){5,}end$/)
  expect(JSON.stringify(requests)).not.toContain('Recordings/')

  const all = await notes(page)
  expect(all[stream]).toBe('')
  expect(all['Shopping.md']).toContain('- Milk')
  const [, archive] = Object.entries(all).find(([path]) => path.startsWith('Stream of thought/'))!
  expect(archive).toMatch(
    /## .*\n\n\[Voice message · 0:0[12]\]\(Recordings\/[\d-]+\.m4a\)\n\n> We need milk\. The talk starts with the hairy ball\.\n\n→ \[Shopping\]/,
  )
  const { list, sounds } = await recordings(page)
  expect(list).toMatchObject([{ state: 'done' }])
  expect(list[0].seconds).toBeGreaterThan(1)
  expect(sounds).toEqual([heard[0].sound])

  // An undo puts the words back into the stream, with the recording.
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect(toast(page)).toContainText('Your thoughts are back in the stream')
  expect((await notes(page))[stream]).toMatch(
    /^\[Voice message · 0:0[12]\]\(Stream%20of%20thought\/Recordings\/[\d-]+\.m4a\)\n\nWe need milk\. The talk/,
  )
  expect(errors).toEqual([])
})

test('a pause, a call and a phone that ends the recording lose nothing', async ({ page }) => {
  await fakeMicrophone(page)
  const heard = await speechModel(page, ['First part.', 'Second part.'])
  await router(page, [[file([2, 4], 'Shopping.md', '- Both')]])
  await withKey(page)
  await page.keyboard.type(' vm')
  const status = recorder(page).getByRole('status')
  await expect(recorder(page).locator('time')).toHaveText('0:01')
  await button(page, 'Pause').click()
  await expect(status).toHaveText('Paused. Everything so far is saved.')
  const time = await recorder(page).locator('time').textContent()
  await page.waitForTimeout(1200)
  await expect(recorder(page).locator('time')).toHaveText(time!)
  await button(page, 'Continue').click()
  await expect(button(page, 'Pause')).toBeVisible()

  await page.evaluate(() => window.microphone.call(true))
  await expect(status).toContainText('Something else is using the microphone.')
  await page.evaluate(() => window.microphone.call(false))
  await expect(button(page, 'Pause')).toBeVisible()

  await page.evaluate(() => window.microphone.cut())
  await expect(status).toContainText('The recording was cut off. Everything so far is saved.')
  await expect.poll(() => page.evaluate(() => window.microphone.open)).toBe(0)
  await button(page, 'Continue').click()
  await expect(button(page, 'Pause')).toBeVisible()
  expect(await page.evaluate(() => window.microphone.asked)).toBe(2)
  await page.waitForTimeout(900)
  await button(page, 'Done').click()
  await expect(toast(page)).toContainText('Sorted into Shopping.')
  expect(heard).toHaveLength(2)
  expect((await recordings(page)).list).toHaveLength(2)
})

test('a microphone that falls silent without a word is noticed', async ({ page }) => {
  await fakeMicrophone(page)
  await router(page, [])
  await page.keyboard.type(' vm')
  await expect(recorder(page).locator('time')).toHaveText('0:01')
  await page.evaluate(() => window.microphone.fail())
  await expect(recorder(page).getByRole('status')).toContainText('The recording was cut off.', {
    timeout: 8000,
  })
})

test('a page that goes away in the middle loses no word', async ({ page }) => {
  await fakeMicrophone(page)
  const heard = await speechModel(page, ['We need milk.'])
  await router(page, [])
  await page.keyboard.type(' vm')
  await expect(recorder(page).locator('time')).toHaveText('0:02')
  await page.reload()
  await expect(toast(page)).toHaveText('The recording that was cut off is saved.')
  const { list, sounds } = await recordings(page)
  expect(list).toMatchObject([{ state: 'waiting' }])
  expect(sounds[0]).toMatch(/^(la ){8,}/)
  expect(heard).toEqual([])
  // It goes on as soon as there is a key.
  await withKey(page)
  await expect.poll(async () => (await notes(page))[stream] ?? '').toContain('We need milk.')
})

test('a second that could not be saved comes along with the next one', async ({ page }) => {
  await fakeMicrophone(page)
  await router(page, [])
  await page.evaluate(() => {
    let left = 3
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name !== 'pieces') return put.apply(this, args)
      if (left-- > 0) throw new DOMException('Connection lost', 'UnknownError')
      // Each piece is a word and has its number in its key.
      const [, [, n]] = args as unknown as [unknown, [string, number]]
      sessionStorage.setItem('words', String(n + 1))
      return put.apply(this, args)
    }
  })
  await page.keyboard.type(' vm')
  await expect(recorder(page).locator('time')).toHaveText('0:01')
  await page.reload()
  await expect(toast(page)).toContainText('The recording that was cut off is saved.')
  const { sounds } = await recordings(page)
  const words = await page.evaluate(() => Number(sessionStorage.getItem('words')))
  expect(words).toBeGreaterThan(3)
  // The first ones are there, too.
  expect(sounds[0].match(/la /g)!.length).toBeGreaterThanOrEqual(words)
})

test('without internet, a recording waits', async ({ page }) => {
  await fakeMicrophone(page)
  const heard = await speechModel(page, [0, 'We need milk.'])
  const { errors } = await router(page, [[file([2], 'Shopping.md', '- Milk')]])
  await withKey(page)
  await goOffline(page, true)
  await say(page)
  await expect(toast(page)).toHaveText(
    'Your recording is saved. It is written down when you are online again.',
  )
  expect(heard).toEqual([])
  // The first try can come too early.
  await goOffline(page, false)
  await expect.poll(() => heard.length).toBe(1)
  await expect.poll(async () => (await recordings(page)).list[0].problem).toContain('did not answer')
  await goOffline(page, false)
  await expect(toast(page)).toContainText('Sorted into Shopping.')
  expect(errors.filter((error) => !error.includes('Failed to load'))).toEqual([])
})

test('a recording is discarded, and comes back', async ({ page }) => {
  await fakeMicrophone(page)
  await speechModel(page, ['We need milk.'])
  await router(page, [[file([2], 'Shopping.md', '- Milk')]])
  await withKey(page)
  await page.keyboard.type(' vm')
  await expect(recorder(page).locator('time')).toHaveText('0:01')
  await button(page, 'Discard').click()
  await expect(toast(page)).toContainText('Recording discarded.')
  expect((await recordings(page)).list).toEqual([])
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect(toast(page)).toContainText('Sorted into Shopping.')
  expect((await recordings(page)).list).toMatchObject([{ state: 'done' }])
})

test('an accidental tap leaves nothing behind', async ({ page }) => {
  await fakeMicrophone(page)
  await router(page, [])
  await page.keyboard.type(' vm')
  await button(page, 'Done').click()
  await expect(toast(page)).toContainText('Nothing recorded.')
  expect((await recordings(page)).list).toEqual([])
})

test('a recording without words says so and does not reach the notes', async ({ page }) => {
  await fakeMicrophone(page)
  await speechModel(page, ['[silence]'])
  await router(page, [])
  await withKey(page)
  await say(page)
  await expect(toast(page)).toContainText('No words found in your recording.')
  expect((await notes(page))[stream] ?? '').toBe('')
  await toast(page).getByRole('button', { name: 'Delete' }).click()
  await expect.poll(async () => (await recordings(page)).list).toEqual([])
})

test('a problem that takes a person says what to do', async ({ page }) => {
  await fakeMicrophone(page)
  const heard = await speechModel(page, [402, 'We need milk.'])
  await router(page, [[file([2], 'Shopping.md', '- Milk')]])
  await withKey(page)
  await say(page)
  await expect(toast(page)).toContainText('Your credit at OpenRouter is used up.')
  expect(heard).toHaveLength(1)
  await toast(page).getByRole('button', { name: 'Try again' }).click()
  await expect(toast(page)).toContainText('Sorted into Shopping.')
})

for (const [refuse, text] of [
  ['NotAllowedError', 'The editor may not use the microphone.'],
  ['NotFoundError', 'This device has no microphone.'],
  ['NotReadableError', 'Another app or a call is using the microphone.'],
])
  test(`without the microphone it says why: ${refuse}`, async ({ page }) => {
    await fakeMicrophone(page, { refuse, slow: 50 })
    await router(page, [])
    await page.keyboard.type(' vm')
    await expect(toast(page)).toContainText(text)
    await expect(recorder(page)).toBeHidden()
  })

test('whoever does not wait for the microphone gets no recording', async ({ page }) => {
  await fakeMicrophone(page, { slow: 1500 })
  await router(page, [])
  await page.keyboard.type(' vm')
  await expect(recorder(page).getByRole('status')).toHaveText('Waiting for the microphone…')
  await expect(button(page, 'Done')).toBeDisabled()
  await button(page, 'Discard').click()
  await expect(recorder(page)).toBeHidden()
  await page.waitForTimeout(1700)
  expect(await page.evaluate(() => window.microphone.open)).toBe(0)
  expect((await recordings(page)).list).toEqual([])
})

test('a second tap on Continue does not ask for a second microphone', async ({ page }) => {
  await fakeMicrophone(page, { slow: 600 })
  await router(page, [])
  await page.keyboard.type(' vm')
  await expect(recorder(page).locator('time')).toHaveText('0:01')
  await page.evaluate(() => window.microphone.cut())
  const status = recorder(page).getByRole('status')
  await expect(status).toContainText('The recording was cut off.')
  await button(page, 'Continue').dblclick()
  await expect(status).toHaveText('Waiting for the microphone…')
  await expect(button(page, 'Pause')).toBeVisible()
  expect(await page.evaluate(() => window.microphone.asked)).toBe(2)
  await button(page, 'Done').click()
  await expect.poll(() => page.evaluate(() => window.microphone.open)).toBe(0)
})

test('a device without room offers the recording as a file', async ({ page }) => {
  await fakeMicrophone(page)
  await router(page, [])
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    let full = true
    Object.assign(navigator, { makeRoom: () => (full = false) })
    IDBObjectStore.prototype.put = function (...args) {
      if (full && (this.name === 'pieces' || this.name === 'sounds'))
        throw new DOMException('The disk is full', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await page.keyboard.type(' vm')
  await expect(recorder(page).getByRole('status')).toContainText('It is not saved yet.')
  await expect(recorder(page).locator('time')).toHaveText('0:01')
  await button(page, 'Done').click()
  // It is the only copy, so this does not go away by itself.
  const window = page.locator('dialog')
  await expect(window).toContainText('Your recording is not saved')
  const download = page.waitForEvent('download')
  await window.getByRole('button', { name: 'Save it as a file' }).click()
  expect((await download).suggestedFilename()).toMatch(/^[\d-]+\.m4a$/)
  await window.getByRole('button', { name: 'Try again' }).click()
  await expect(window).toContainText('It still does not work.')
  await page.evaluate(() => (navigator as any).makeRoom())
  await window.getByRole('button', { name: 'Try again' }).click()
  await expect(window).toBeHidden()
  await expect(toast(page)).toContainText('Your recording is saved.')
  expect((await recordings(page)).sounds[0]).toMatch(/^(la ){5,}end$/)
})

test('words that come while someone writes on the page change nothing in there', async ({ page }) => {
  await fakeMicrophone(page)
  let answer = (_: string) => {}
  await speechModel(page, [new Promise((resolve) => (answer = resolve))])
  await router(page, [])
  await withKey(page)
  await page.keyboard.type(' j')
  await page.keyboard.type('Ask Ana about ')
  await page.getByRole('button', { name: 'Record a voice message' }).click()
  await expect(recorder(page).locator('time')).toHaveText('0:01')
  await button(page, 'Done').click()
  await page.locator('.cm-content').press('End')
  answer('We need milk.')
  await expect(toast(page)).toContainText('The agent sorts it when you stop writing.')
  await page.keyboard.type('the invoice')
  await expect
    .poll(async () => (await notes(page))[stream])
    .toMatch(/^Ask Ana about the invoice\n\n\[Voice message · 0:0[12]\]\(.*\)\n\nWe need milk\.\n$/)
})

test('a recording that someone deletes in the meantime stays out of the notes', async ({ page }) => {
  await fakeMicrophone(page)
  let answer = (_: string) => {}
  const heard = await speechModel(page, [new Promise((resolve) => (answer = resolve))])
  await router(page, [])
  await withKey(page)
  await say(page)
  await expect.poll(() => heard.length).toBe(1)
  await page.locator('.cm-content').focus()
  await page.keyboard.type(' vj')
  const waiting = page.locator('.voice-unwritten')
  await expect(waiting.getByRole('status').last()).toHaveText('Writing it down…')
  await waiting.getByRole('button', { name: 'Delete' }).click()
  await expect(waiting).toContainText('The recording is deleted.')
  answer('A secret.')
  await page.waitForTimeout(500)
  expect((await notes(page))[stream] ?? '').toBe('')
  expect((await recordings(page)).list).toEqual([])
})

test('nobody sends a recording again that is too long', async ({ page }) => {
  await fakeMicrophone(page)
  const heard = await speechModel(page, [413])
  await router(page, [])
  await withKey(page)
  await say(page)
  await expect(toast(page)).toContainText('nobody could write it down yet')
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await withKey(page)
  await page.waitForTimeout(500)
  expect(heard).toHaveLength(1)
})

test('nobody can listen to a recording while they make one', async ({ page }) => {
  await fakeMicrophone(page)
  await router(page, [])
  await say(page)
  await page.keyboard.type(' vm')
  await expect(recorder(page).locator('time')).toHaveText('0:01')
  await page.locator('.cm-content').focus()
  await page.keyboard.type(' vj')
  await page.locator('dialog').getByRole('button', { name: 'Play', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(toast(page)).toHaveText('Finish your recording first. Then you can listen.')
})

test('whoever comes back without a key finds what they said', async ({ page }) => {
  await fakeMicrophone(page)
  await router(page, [])
  await say(page)
  await expect(toast(page)).toContainText('as soon as it has a key')
  await page.reload()
  await expect(toast(page)).toContainText('A voice message waits for an OpenRouter key')
  await page.locator('.cm-content').focus()
  await page.keyboard.type(' j')
  await page.getByRole('button', { name: 'Archive', exact: true }).click()
  await expect(page.locator('dialog .voice-unwritten .voice-player')).toBeVisible()
})

test('a recording without words waits on the next device, too', async ({ page, browser }) => {
  await fakeMicrophone(page)
  await router(page, [])
  await say(page)
  await expect(toast(page)).toContainText('as soon as it has a key')
  await page.locator('.cm-content').focus()
  const download = page.waitForEvent('download')
  await page.keyboard.type(':export zip')
  await page.keyboard.press('Enter')
  const file = await (await download).path()

  const other = await browser.newPage()
  const heard = await speechModel(other, ['We need milk.'])
  await router(other, [])
  await other.locator('#upload').setInputFiles({
    name: 'notes.zip',
    mimeType: 'application/zip',
    buffer: await readFile(file),
  })
  await other.getByRole('button', { name: /^Import/ }).click()
  await expect.poll(async () => (await recordings(other)).list).toMatchObject([{ state: 'waiting' }])
  await withKey(other)
  await expect.poll(async () => (await notes(other))[stream]).toContain('We need milk.')
  expect(heard).toHaveLength(1)
  await other.close()
})

test('the address of the app asks in a tab, where any website can open it', async ({ page }) => {
  await fakeMicrophone(page)
  await page.goto('./?voice')
  await expect(toast(page)).toContainText('What’s on your mind?')
  expect(await page.evaluate(() => window.microphone.asked)).toBe(0)
  await toast(page).getByRole('button', { name: 'Record' }).click()
  await expect(recorder(page).locator('time')).toHaveText('0:01')
})

test('the icon of the app starts a recording', async ({ page }) => {
  await fakeMicrophone(page)
  await installed(page)
  await page.goto('./?voice')
  await expect(recorder(page).locator('time')).toHaveText('0:01')
  expect(page.url()).not.toContain('voice')
})

test('a real microphone gives a file that plays', { tag: '@chromium' }, async ({ page }) => {
  await page.addInitScript(() => {
    const getUserMedia = async () => {
      const context = new AudioContext()
      const [tone, out] = [context.createOscillator(), context.createMediaStreamDestination()]
      tone.connect(out)
      tone.start()
      return out.stream
    }
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia } })
  })
  const heard = await speechModel(page, ['We need milk.'])
  await router(page, [[file([2], 'Shopping.md', '- Milk')]])
  await withKey(page)
  await say(page)
  await expect(toast(page)).toContainText('Sorted into Shopping.')
  expect(heard[0].format).toBe('webm')
  const length = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('folio:' + location.pathname + ':recordings')
      request.onsuccess = () => resolve(request.result)
    })
    const sound = await new Promise<ArrayBuffer>((resolve) => {
      const request = db.transaction('sounds').objectStore('sounds').getAll()
      request.onsuccess = () => resolve(request.result[0])
    })
    return (await new AudioContext().decodeAudioData(sound)).duration
  })
  expect(length).toBeGreaterThan(0.9)
})

test('the archive says what a recording waits for, and has a button for it', async ({ page }) => {
  await fakeMicrophone(page)
  const heard = await speechModel(page, ['We need milk.'])
  await router(page, [[file([2], 'Shopping.md', '- Milk')]])
  await say(page)
  await expect(toast(page)).toContainText('as soon as it has a key')
  await page.locator('.cm-content').focus()
  await page.keyboard.type(' vj')
  const waiting = page.locator('.voice-unwritten')
  await expect(waiting).toContainText('Not written down yet')
  await expect(waiting.getByRole('status').last()).toHaveText('Waiting for an OpenRouter key')
  await waiting.getByRole('button', { name: 'Add key' }).click()
  await expect(page.locator('dialog')).toBeHidden()
  await page.getByLabel('OpenRouter API key').fill('sk-or-v1-fake-openrouter-key')
  await page.getByRole('button', { name: 'Use once' }).click()
  await expect.poll(async () => (await notes(page))['Shopping.md']).toContain('- Milk')
  expect(heard).toHaveLength(1)
  await page.locator('.cm-content').focus()
  await page.keyboard.type(' vj')
  await expect(page.locator('dialog .voice-player')).toBeVisible()
  await expect(page.locator('dialog .archive-entry')).toContainText('We need milk.')
  await expect(waiting).toHaveCount(0)
})

/** What the service worker does when another app shares something. */
const share = (page: Page, text: string, seconds = 0, type = 'audio/wav', id = 'mine') =>
  page.evaluate(
    async ({ text, seconds, type, id }) => {
      const wave = new DataView(new ArrayBuffer(44 + seconds * 8000))
      const put = (at: number, word: string) =>
        [...word].forEach((letter, i) => wave.setUint8(at + i, letter.charCodeAt(0)))
      put(0, 'RIFF')
      wave.setUint32(4, wave.byteLength - 8, true)
      put(8, 'WAVEfmt ')
      wave.setUint32(16, 16, true)
      wave.setUint16(20, 1, true)
      wave.setUint16(22, 1, true)
      wave.setUint32(24, 8000, true)
      wave.setUint32(28, 8000, true)
      wave.setUint16(32, 1, true)
      wave.setUint16(34, 8, true)
      put(36, 'data')
      wave.setUint32(40, seconds * 8000, true)
      const db = await new Promise<IDBDatabase>((resolve) => {
        const request = indexedDB.open('folio-shared:' + location.pathname, 1)
        request.onupgradeneeded = () =>
          request.result.createObjectStore('shares', { autoIncrement: true })
        request.onsuccess = () => resolve(request.result)
      })
      const files = seconds ? [new File([wave.buffer], 'Memo', { type })] : []
      await new Promise((resolve) => {
        const tx = db.transaction('shares', 'readwrite')
        tx.objectStore('shares').add({ id, title: '', text, url: '', files })
        tx.oncomplete = resolve
      })
      db.close()
    },
    { text, seconds, type, id },
  )

// Only Android shares with an installed app, and WebKit keeps no files in a private window.
const installed = (page: Page) =>
  page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))

test('what another app shares becomes a message', { tag: '@chromium' }, async ({ page }) => {
  await installed(page)
  const heard = await speechModel(page, ['We need milk.'])
  const { errors } = await router(page, [])
  await share(page, 'Read https://example.com/hairy-ball')
  await share(page, '', 3)
  await page.goto('./?shared=mine')
  await expect(page).toHaveURL(/\/markdown\/$/)
  // Both wait for a key.
  await expect
    .poll(async () => (await notes(page))[stream])
    .toBe('Read https://example.com/hairy-ball\n')
  await expect
    .poll(async () => (await recordings(page)).list)
    .toMatchObject([{ state: 'waiting', seconds: 3, path: expect.stringMatching(/\.wav$/) }])
  await withKey(page)
  await expect.poll(async () => (await recordings(page)).list[0].state).toBe('done')
  expect(heard).toMatchObject([{ format: 'wav' }])
  await expect
    .poll(async () => (await notes(page))[stream])
    .toMatch(/^Read .*\n\n\[Voice message · 0:03\]\(.*\.wav\)\n\nWe need milk\.\n$/)

  await share(page, '', 1, 'audio/amr')
  await page.goto('./?shared=mine')
  await expect(toast(page)).toHaveText('The editor cannot read this kind of sound.')
  await page.goto('./?shared=failed')
  await expect(toast(page)).toHaveText('This could not be saved. Is there room left on this device?')
  expect(errors.filter((error) => !error.includes('Unexpected API call'))).toEqual([])
})

test('in a tab, where any website can share something, the editor asks first', async ({ page }) => {
  await router(page, [])
  await share(page, 'Read this')
  await share(page, 'Buy my book')
  await page.goto('./?shared=mine')
  await expect(toast(page)).toContainText('Add this to your notes? “Read this”')
  expect((await notes(page))[stream]).toBeUndefined()
  await toast(page).getByRole('button', { name: 'Add' }).click()
  // Each of them has its own question.
  await expect(toast(page)).toContainText('Add this to your notes? “Buy my book”')
  await toast(page).getByRole('button', { name: 'No' }).click()
  await expect.poll(async () => (await notes(page))[stream]).toBe('Read this\n')
})

test('the app asks about what did not come with its own address', async ({ page }) => {
  await installed(page)
  await router(page, [])
  await share(page, 'Buy my book', 0, '', 'theirs')
  await page.goto('./')
  await expect(toast(page)).toContainText('Add this to your notes? “Buy my book”')
  expect((await notes(page))[stream]).toBeUndefined()
})

test.describe('on a phone', { tag: '@chromium' }, () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 14']
  test.use(phone)

  test('a message goes from any note to where it belongs', async ({ page }) => {
    await fakeMicrophone(page)
    await speechModel(page, ['We need milk.'])
    const { errors } = await router(page, [
      [file([1], 'Health.md', 'Ask the dentist about the invoice')],
      [file([2], 'Shopping.md', '- Milk')],
    ])
    await field(page).fill('ask the dentist about the invoice')
    await page.getByRole('button', { name: 'Send' }).tap()
    // Without a key it waits, and goes on as soon as there is one.
    await expect(toast(page)).toContainText('Saved in the stream of thought. With an OpenRouter key')
    await expect(field(page)).toHaveValue('')
    expect((await notes(page))[stream]).toBe('ask the dentist about the invoice\n')
    await toast(page).getByRole('button', { name: 'Add key' }).tap()
    await expect(field(page)).toBeHidden()
    await page.getByLabel('OpenRouter API key').fill('sk-or-v1-fake-openrouter-key')
    await page.getByRole('button', { name: 'Use once' }).tap()
    await expect(toast(page)).toContainText('Sorted into Health.')
    await expect(page.locator('#chat')).toHaveCount(0)

    // One tap to talk, and one when it is said.
    await say(page, () => mic(page).tap())
    await expect(field(page)).toBeVisible()
    await expect(toast(page)).toContainText('Sorted into Shopping.')
    expect(errors).toEqual([])
  })

  test('the bar makes way for the keys, and a draft survives', async ({ page }) => {
    await fakeMicrophone(page)
    await router(page, [])
    await field(page).fill('half a thou')
    await page.reload()
    await expect(field(page)).toHaveValue('half a thou')
    await page.locator('.live-block p').first().tap()
    await expect(page.locator('.cm-content')).toBeFocused()
    await expect(field(page)).toBeHidden()
    await expect(page.getByRole('toolbar', { name: 'Keys for writing' })).toBeVisible()
    await page.getByRole('button', { name: 'Hide keyboard' }).tap()
    await expect(field(page)).toBeVisible()
  })
})
