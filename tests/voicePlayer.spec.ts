import { devices, expect, test, type Locator, type Page } from '@playwright/test'
import { zipSync } from 'fflate'
import { pageErrors } from './errors'
import { connect, open, repository } from './github'
import { folder, keep, speech, tone, withNotes } from './recordings'
import { text } from './typing'

const day = 'Stream of thought/2026-12-23.md'
const [first, second, third] = ['090507', '101112', '120000'].map(
  (time) => `${folder}2026-12-23-${time}.wav`,
)
const link = (path: string, length: string) =>
  `[Voice message · ${length}](${path.replaceAll(' ', '%20')})`
const inDay = (path: string, length: string) =>
  `[Voice message · ${length}](Recordings/${path.split('/').at(-1)})`
const archived = `# Wednesday

## 09:12

${inDay(first, '0:30')}

> We need milk and bread.

→ [Shopping](../Shopping.md)

> The talk starts with a hairy ball.

→ [Shopping](../Shopping.md)

${inDay(second, '0:20')}

> Call Anna about the train.

→ [Shopping](../Shopping.md)

## 11:00

> Written by hand.
`
const lecture = `# Lecture

What he said about gluing:

${link(first, '0:30')}

The words in between, and [a longer one](${second.replaceAll(' ', '%20')}) in a sentence.

${link(second, '0:20')}

The end.
`

const archive = (page: Page) => page.locator('#stream-archive')
const players = (root: Page | Locator) => root.locator('.voice-player')
const play = (player: Locator) => player.getByRole('button', { name: 'Play', exact: true })
const pause = (player: Locator) => player.getByRole('button', { name: 'Pause', exact: true })
const slider = (player: Locator) => player.getByRole('slider', { name: 'Position' })
const place = async (player: Locator) => Number(await slider(player).getAttribute('aria-valuenow'))
/** How many sounds one can hear, whatever the page shows. */
const heard = (page: Page) =>
  page.evaluate(() => (window as any).sounds.filter((one: HTMLAudioElement) => !one.paused).length)

let errors: string[]
test.beforeEach(async ({ page }) => {
  errors = pageErrors(page)
  await page.addInitScript(() => {
    const sounds: HTMLAudioElement[] = ((window as any).sounds = [])
    const Real = window.Audio
    window.Audio = function (src?: string) {
      const audio = new Real(src)
      // Firefox refuses to play on a computer without speakers, unless nobody would hear it.
      audio.muted = true
      sounds.push(audio)
      return audio
    } as never
  })
})
test.afterEach(() => expect(errors).toEqual([]))

async function start(page: Page, ...more: Parameters<typeof keep>[1][]) {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeVisible()
  await keep(
    page,
    { path: first, seconds: 30, sound: tone(30), levels: speech(120) },
    { path: second, seconds: 20, sound: tone(20) },
    ...more,
  )
  await withNotes(page, {
    'Shopping.md': '# Shopping\n\n- milk\n',
    'Lecture.md': lecture,
    [day]: archived,
  })
  await expect(page.locator('.cm-content')).toBeVisible()
}
async function openArchive(page: Page) {
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+p')
  await page.getByRole('combobox').fill('stream archive')
  await expect(page.getByRole('option', { selected: true })).toContainText('archive')
  await page.keyboard.press('Enter')
  await expect(archive(page).getByRole('searchbox')).toBeVisible()
}

test('a note shows a player where a paragraph leads to a recording', async ({ page }) => {
  await start(page)
  await open(page, 'Lecture.md')
  await expect(players(page)).toHaveCount(2)
  const [one, two] = [players(page).first(), players(page).nth(1)]
  await expect(one).toHaveAccessibleName(/^Voice message, .*2026/)
  await expect(one.locator('.voice-time')).toHaveText('0:30')
  await expect(slider(one)).toHaveAttribute('aria-valuetext', '0:00 of 0:30')
  await expect(one.getByRole('button', { name: /Speed/ })).toBeHidden()

  // Playing and pausing. The cursor and the size of the note stay as they are.
  const { height } = (await one.boundingBox())!
  await play(one).click()
  await expect.poll(() => place(one)).toBeGreaterThan(0)
  await expect.poll(() => heard(page)).toBe(1)
  await expect(page.locator('#position')).toContainText('Ln 1')
  expect((await one.boundingBox())!.height).toBe(height)
  await pause(one).click()
  await expect(play(one)).toBeVisible()
  expect(await heard(page)).toBe(0)

  // Only one of them plays at a time.
  await play(one).click()
  await expect(pause(one)).toBeVisible()
  await play(two).click()
  await expect(pause(two)).toBeVisible()
  await expect(play(one)).toBeVisible()
  await expect.poll(() => heard(page)).toBe(1)

  // The source stands there while the cursor is in it, and the sound goes on.
  const line = page.locator('.cm-line', { hasText: 'Voice message · 0:20' })
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Escape')
  await page.keyboard.type('9G')
  await expect(line).toBeVisible()
  await expect(players(page)).toHaveCount(1)
  await page.keyboard.type('gg')
  await expect(players(page)).toHaveCount(2)
  await expect(pause(two)).toBeVisible()
  expect(await text(page)).toBe(lecture)

  // It ends together with the note.
  await open(page, 'Shopping.md')
  await expect.poll(() => heard(page)).toBe(0)
})

test('people move a recording with the pointer and the keyboard', async ({ page }) => {
  await start(page)
  await open(page, 'Lecture.md')
  const one = players(page).first()
  const { x, y, width, height } = (await slider(one).boundingBox())!
  // Moving does not start it.
  await page.mouse.click(x + width / 2, y + height / 2)
  await expect.poll(() => place(one)).toBeGreaterThanOrEqual(14)
  expect(await place(one)).toBeLessThanOrEqual(16)
  await expect(one.locator('.voice-time')).toHaveText(/^0:1[456]$/)
  expect(await heard(page)).toBe(0)

  await page.mouse.move(x + 5, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width * 0.9, y + height / 2, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => place(one)).toBeGreaterThanOrEqual(24)

  await slider(one).focus()
  await page.keyboard.press('Home')
  await expect.poll(() => place(one)).toBe(0)
  // Chrome would stay silent if one move started in the middle of another.
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  await expect(slider(one)).toHaveAttribute('aria-valuetext', '0:05 of 0:30')
  await page.keyboard.press('Space')
  await expect(pause(one)).toBeVisible()
  await expect.poll(() => place(one)).toBeGreaterThanOrEqual(6)
  await main(one).focus()
  await page.keyboard.press('Enter')
  await expect(play(one)).toBeVisible()

  // At its end, it starts again.
  await slider(one).focus()
  await page.keyboard.press('End')
  await expect.poll(() => place(one)).toBe(30)
  await page.keyboard.press('Space')
  await expect.poll(() => place(one)).toBe(1)
  // Whoever moves there while it plays has heard it.
  await page.keyboard.press('End')
  await expect(play(one)).toBeVisible()
  await expect.poll(() => place(one)).toBe(0)
  expect(await heard(page)).toBe(0)
  expect(await text(page)).toBe(lecture)
})
const main = (player: Locator) => player.locator('.voice-play')

test('the speed is there once someone listens, and stays for the next time', async ({ page }) => {
  await start(page)
  await open(page, 'Lecture.md')
  const rate = () => page.evaluate(() => (window as any).sounds.at(-1).playbackRate)
  const speed = (player: Locator) => player.getByRole('button', { name: /^Speed/ })
  await play(players(page).first()).click()
  await expect(speed(players(page).first())).toHaveText('1×')
  await speed(players(page).first()).click()
  await expect(speed(players(page).first())).toHaveAccessibleName('Speed 1.5×')
  expect(await rate()).toBe(1.5)
  await page.reload()
  await expect(page.locator('.cm-content')).toBeFocused()
  await play(players(page).nth(1)).click()
  await expect(speed(players(page).nth(1))).toHaveText('1.5×')
  expect(await rate()).toBe(1.5)
  await speed(players(page).nth(1)).click()
  await speed(players(page).nth(1)).click()
  await expect(speed(players(page).nth(1))).toHaveText('1×')
})

test('reading shows the player, and its keys do not move the note', async ({ page }) => {
  await start(page)
  await open(page, 'Lecture.md')
  await page.keyboard.type(':reading\n')
  await expect(page.locator('.cm-reading')).toBeVisible()
  const one = players(page).first()
  await play(one).click()
  await expect(pause(one)).toBeVisible()
  await slider(one).focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => place(one)).toBeGreaterThanOrEqual(5)
  await expect(slider(one)).toBeFocused()
  await page.keyboard.press('Space')
  await expect(play(one)).toBeVisible()
  await expect(page.locator('.cm-reading')).toBeVisible()
})

test('a link in a sentence stays a link and opens the recording', async ({ page }) => {
  await start(page)
  await open(page, 'Lecture.md')
  const inSentence = page.locator('a', { hasText: 'a longer one' })
  await expect(inSentence).toBeVisible()
  const dialog = page.getByRole('dialog')
  await inSentence.click({ modifiers: ['ControlOrMeta'] })
  await expect(dialog.getByRole('heading')).toHaveText('Voice message')
  await play(players(dialog)).click()
  await expect(pause(players(dialog))).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect.poll(() => heard(page)).toBe(0)
  // With the key of Vim, too.
  await page.locator('.cm-content').focus()
  await page.keyboard.type('7G30lgf')
  await expect(players(dialog)).toBeVisible()
})

test('a player says why nobody can hear a recording', async ({ page }) => {
  await start(page, { path: third, sound: Buffer.from('This is no sound at all.') })
  await withNotes(page, {
    'Broken.md': `# Broken\n\n${link(third, '0:07')}\n\n${link(folder + '2026-12-01-101010.webm', '0:05')}\n`,
  })
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page, 'Broken.md')
  const [strange, gone] = [players(page).first(), players(page).nth(1)]
  const { height } = (await strange.boundingBox())!
  await play(strange).click()
  await expect(strange.getByRole('status')).toHaveText(
    'This browser cannot play this recording. Try another device.',
  )
  expect((await strange.boundingBox())!.height).toBe(height)
  await play(gone).click()
  await expect(gone.getByRole('status')).toHaveText(
    'The sound is not here. It was deleted, or is still on its way.',
  )
})

test('the archive has the player above the words, also for someone who searches', async ({ page }) => {
  // The way of a backup: a ZIP with the sounds next to the notes.
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  const files = { [day]: Buffer.from(archived), [first]: tone(30), [second]: tone(20) }
  await page.locator('#upload').setInputFiles({
    name: 'notes.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync(files)),
  })
  await page.getByRole('button', { name: /^Import/ }).click()
  await expect(page.locator('#toast')).toContainText('Imported')
  await openArchive(page)
  await expect(players(archive(page))).toHaveCount(2)
  await expect(archive(page)).not.toContainText('Voice message ·')
  // It comes right before the words that someone said.
  await expect(archive(page).locator('.voice-row + blockquote').first()).toHaveText(
    'We need milk and bread.',
  )

  await archive(page).getByRole('searchbox').fill('hairy')
  await expect(archive(page).locator('blockquote')).toHaveText(['The talk starts with a hairy ball.'])
  await expect(players(archive(page))).toHaveCount(1)
  await expect(players(archive(page))).toHaveAttribute('data-path', first)
  await play(players(archive(page))).click()
  await expect(pause(players(archive(page)))).toBeVisible()

  // It plays on while the list shows other entries, and the player knows where it is.
  await archive(page).getByRole('searchbox').fill('hand')
  await expect(archive(page).locator('blockquote')).toHaveText(['Written by hand.'])
  await expect(players(archive(page))).toHaveCount(0)
  await expect.poll(() => heard(page)).toBe(1)
  await archive(page).getByRole('searchbox').fill('')
  await expect(pause(players(archive(page)).first())).toBeVisible()
  // The numbers in the name of a file are not what someone said.
  await archive(page).getByRole('searchbox').fill('101112')
  await expect(archive(page).locator('blockquote')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(archive(page)).toHaveCount(0)
  await expect.poll(() => heard(page)).toBe(0)
})

test('someone deletes a recording, keeps the words, and takes it back', async ({ page }) => {
  await start(page)
  await openArchive(page)
  const more = archive(page).getByRole('button', { name: 'More about this recording' }).first()
  await more.click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download' }).click()
  expect((await download).suggestedFilename()).toBe('2026-12-23-090507.wav')

  await play(players(archive(page)).first()).click()
  await expect(pause(players(archive(page)).first())).toBeVisible()
  await more.click()
  await page.getByRole('button', { name: 'Delete the recording' }).click()
  await expect(archive(page).locator('.voice-gone')).toHaveText('The recording is deleted.')
  expect(await heard(page)).toBe(0)
  await expect(archive(page)).toContainText('We need milk and bread.')
  await archive(page).getByRole('button', { name: 'Undo' }).click()
  await expect(players(archive(page))).toHaveCount(2)
  await play(players(archive(page)).first()).click()
  await expect(pause(players(archive(page)).first())).toBeVisible()

  // Whoever closes the window can still take it back.
  await more.click()
  await page.getByRole('button', { name: 'Delete the recording' }).click()
  await expect(players(archive(page))).toHaveCount(1)
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('#toast')).toContainText('The recording is deleted.')
  await open(page, day)
  const without = archived.replace(inDay(first, '0:30') + '\n\n', '')
  expect(await text(page)).toBe(without)
  await page.locator('#toast').getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => text(page)).toBe(archived)
})

test('recordings that nobody has written down yet stand at the top', async ({ page }) => {
  const waiting = { path: third, seconds: 12, state: 'waiting', sound: tone(12) } as const
  await start(page, waiting)
  await openArchive(page)
  const unwritten = archive(page).locator('.voice-unwritten')
  await expect(unwritten.getByRole('heading')).toHaveText('Not written down yet')
  await expect(unwritten).toContainText('Waiting for an OpenRouter key')
  await expect(players(unwritten)).toHaveCount(1)
  // Nothing is lost for someone who types or listens when another one comes.
  await play(players(unwritten)).click()
  await archive(page).getByRole('searchbox').focus()
  const fourth = {
    ...waiting,
    path: folder + '2026-12-23-130000.wav',
    time: Date.parse('2026-12-23T13:00'),
  }
  await keep(page, fourth)
  await expect(players(unwritten)).toHaveCount(2)
  await expect(pause(players(unwritten).last())).toBeVisible()
  await expect.poll(() => heard(page)).toBe(1)
  await expect(archive(page).getByRole('searchbox')).toBeFocused()
  await page.keyboard.type('milk')
  await expect(unwritten).toHaveCount(0)
  await expect(archive(page).getByRole('searchbox')).toHaveValue('milk')
  await archive(page).getByRole('searchbox').fill('')

  const remove = unwritten.getByRole('button', { name: 'Delete' })
  await remove.first().click()
  await expect(players(unwritten)).toHaveCount(1)
  await unwritten.getByRole('button', { name: 'Undo' }).click()
  await expect(players(unwritten)).toHaveCount(2)
  // Someone may have deleted the note that had the words.
  await keep(page, { ...waiting, state: 'done' }, { ...fourth, state: 'done' })
  await expect(unwritten).toContainText('No note has its words')
  await expect(unwritten.getByRole('button', { name: 'Write it down' })).toHaveCount(2)
  await expect(archive(page).locator('blockquote').first()).toBeVisible()
})

test(
  'the length of a recording from this browser is found once',
  { tag: '@chromium' },
  async ({ page }) => {
    await start(page)
    // Chrome does not write into the file how long it is.
    const sound = await page.evaluate(async () => {
      const context = new AudioContext()
      const [tone, out] = [context.createOscillator(), context.createMediaStreamDestination()]
      tone.connect(out)
      tone.start()
      const recorder = new MediaRecorder(out.stream, { mimeType: 'audio/webm' })
      const parts: Blob[] = []
      recorder.ondataavailable = ({ data }) => parts.push(data)
      recorder.start(250)
      await new Promise((resolve) => setTimeout(resolve, 2300))
      const end = new Promise((resolve) => (recorder.onstop = resolve))
      recorder.stop()
      await end
      return [...new Uint8Array(await new Blob(parts).arrayBuffer())]
    })
    const path = folder + '2026-12-23-150000.webm'
    await keep(page, { path, sound: Buffer.from(sound) })
    await withNotes(page, {
      'Unknown.md': `# Unknown\n\n[A recording](${path.replaceAll(' ', '%20')})\n`,
    })
    await expect(page.locator('.cm-content')).toBeFocused()
    await open(page, 'Unknown.md')
    await expect(players(page).locator('.voice-time')).toHaveText('')
    await play(players(page)).click()
    await expect(slider(players(page))).toHaveAttribute('aria-valuemax', '2')
    // It plays from its start to its end.
    await expect.poll(() => place(players(page))).toBe(1)
    await expect(play(players(page))).toBeVisible()
    await page.reload()
    await expect(players(page).locator('.voice-time')).toHaveText('0:02')
  },
)

test('a recording plays on while its player is far away in a long note', async ({ page }) => {
  await start(page)
  const long = `# Long\n\n${link(first, '0:30')}\n\n${'Some words.\n\n'.repeat(400)}`
  await withNotes(page, { 'Long.md': long })
  await expect(page.locator('.cm-content')).toBeFocused()
  await open(page, 'Long.md')
  await play(players(page)).click()
  await expect.poll(() => heard(page)).toBe(1)
  await page.locator('.cm-content').focus()
  await page.keyboard.type('G')
  await expect(players(page)).toHaveCount(0)
  await page.waitForTimeout(500)
  expect(await heard(page)).toBe(1)
  await page.keyboard.type('gg')
  await expect(pause(players(page))).toBeVisible()
  await expect.poll(() => place(players(page))).toBeGreaterThan(0)
})

test('an exported note names the recording, with nothing broken', async ({ page }) => {
  await start(page)
  await open(page, 'Lecture.md')
  const download = page.waitForEvent('download')
  await page.keyboard.type(':export html\n')
  const file = await (await download).createReadStream()
  const html = Buffer.concat(await file.toArray()).toString()
  const words = html.slice(html.indexOf('<body')).replace(/<[^>]+>/g, '')
  expect(words).toContain('Voice message · 0:30')
  expect(words).toContain('and a longer one in a sentence')
  expect(html).not.toContain('voice-player')
  expect(html).not.toContain('Recordings/')
})

test.describe('on a phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
  test.use(phone)
  test('fingers find everything in the player', async ({ page }) => {
    await start(page)
    const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
    test.skip(!touch, 'This browser does not imitate a touch screen')
    await openArchive(page)
    const one = players(archive(page)).first()
    await main(one).tap()
    await expect(pause(one)).toBeVisible()
    await expect(one).toHaveClass(/started/)
    const buttons = [
      main(one),
      one.getByRole('button', { name: /^Speed/ }),
      archive(page).getByRole('button', { name: 'More about this recording' }).first(),
    ]
    for (const button of buttons)
      await expect
        .poll(async () => {
          const { width, height } = (await button.boundingBox())!
          return Math.min(width, height)
        })
        .toBeGreaterThanOrEqual(44)
    const { height } = (await slider(one).boundingBox())!
    expect(height).toBeGreaterThanOrEqual(44)
  })
})

test('a sound comes from GitHub, and goes there when someone deletes it', async ({ page, context }) => {
  const github = repository({ 'Lecture.md': lecture, [day]: archived })
  for (const [path, seconds] of [
    [first, 30],
    [second, 20],
  ] as const)
    github.answer({
      method: 'PUT',
      url: `https://api.github.com/repos/someone/notes/contents/${encodeURIComponent(path)}`,
      body: { message: 'Save', content: tone(seconds).toString('base64') },
    })
  await github.install(context)
  await connect(page)
  await open(page, 'Lecture.md')

  // No connection, and then a slow one.
  github.intercept = ({ path }) =>
    path.startsWith('/git/blobs/') ? { status: 0, drop: true } : undefined
  const one = players(page).first()
  await play(one).click()
  await expect(one.getByRole('status')).toHaveText('No internet connection. Try again later.', {
    timeout: 20000,
  })
  github.intercept = undefined
  await play(one).click()
  await expect(pause(one)).toBeVisible({ timeout: 20000 })
  await expect.poll(() => place(one)).toBeGreaterThan(0)
  await expect(slider(one)).toHaveAttribute('aria-valuemax', '30')

  await openArchive(page)
  await archive(page).getByRole('button', { name: 'More about this recording' }).first().click()
  await page.getByRole('button', { name: 'Delete the recording' }).click()
  await expect(archive(page).locator('.voice-gone')).toHaveText(
    'The recording is deleted. Older versions on GitHub still have it.',
  )
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+s')
  await expect.poll(() => github.tree.has(first)).toBe(false)
  expect(github.tree.has(second)).toBe(true)
  await page.locator('#toast').getByRole('button', { name: 'Undo' }).click()
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+s')
  await expect.poll(() => github.tree.has(first)).toBe(true)
  await expect.poll(() => github.text(day)).toBe(archived)
})
