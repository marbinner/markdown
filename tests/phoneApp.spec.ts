import { devices, expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { build } from 'vite'
import { repository } from './github'
import { recordings } from './microphone'

const { defaultBrowserType: _, ...phone } = devices['iPhone 13']
const iPhone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 '
const safari = iPhone + '(KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1'
const android = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) '

const offer = (page: Page) => page.locator('#offer')
const dialog = (page: Page) => page.locator('dialog')

type Phone = {
  /** Whether someone has been here before. */
  back?: boolean
  /** Whether the page is the app on the home screen of an iPhone. */
  app?: boolean
  /** Whether the browser tells when it can install a page. */
  prompt?: boolean
}
async function start(page: Page, { back = false, app = false, prompt = false }: Phone = {}) {
  await page.clock.install()
  await page.addInitScript(
    ({ back, app, prompt }) => {
      const key = 'folio:/markdown/install'
      if (back) localStorage[key] ??= JSON.stringify({ since: Date.now() - 86400000 })
      if (app) Object.defineProperty(navigator, 'standalone', { value: true })
      if (!prompt) delete (window as any).onbeforeinstallprompt
    },
    { back, app, prompt },
  )
  await page.goto('./')
  await expect(page.locator('.live-block').first()).toBeVisible()
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
  test.skip(!touch, 'This browser does not imitate a touch screen')
}
/** Nobody touches the phone for a moment. */
const rest = (page: Page) => page.clock.runFor(12000)

async function write(page: Page, words = 'My own words ') {
  await page.locator('.cm-content').focus()
  await page.keyboard.type(words)
  await expect(page.locator('.cm-content')).toContainText(words.trim())
  await page.locator('.cm-content').blur()
}
async function install(page: Page) {
  await page.locator('#layout').tap()
  await page.locator('#menu').getByRole('button', { name: 'Install as an app' }).tap()
}

test.describe('the files of the app', () => {
  test('the manifest is complete and all its files are there', async ({ request, baseURL }) => {
    const manifest = await (await request.get('manifest.webmanifest')).json()
    // Browsers know the app by this name, so it has to stay.
    expect(manifest.id).toBe('/markdown/')
    expect(manifest).toMatchObject({ start_url: './', scope: './', display: 'standalone', lang: 'en' })
    expect(manifest.orientation).toBeUndefined()
    const sizes = new Map<string, string>()
    const { icons, shortcuts, screenshots } = manifest
    for (const image of [...icons, ...screenshots, ...shortcuts.flatMap((one: any) => one.icons)]) {
      const response = await request.get(image.src)
      expect(response.headers()['content-type'], image.src).toBe(image.type)
      const data = await response.body()
      if (image.type !== 'image/png') continue
      expect(`${data.readUInt32BE(16)}x${data.readUInt32BE(20)}`, image.src).toBe(image.sizes)
      sizes.set(`${image.sizes} ${image.purpose}`, image.src)
      // Android and iPhones cut these, so nothing may shine through.
      if (/maskable/.test(image.purpose)) expect(data[25], image.src).toBe(2)
    }
    for (const kind of ['192x192 any', '512x512 any', '192x192 maskable', '512x512 maskable'])
      expect(sizes.has(kind), kind).toBe(true)
    expect(shortcuts.map((one: any) => [one.name, one.url])).toEqual([
      ['Record a thought', './?voice'],
      ['Stream of thought', './?stream'],
    ])
    expect(manifest.share_target).toMatchObject({ action: './share', method: 'POST' })

    const page = await (await request.get(baseURL!)).text()
    const [, icon] = /rel="apple-touch-icon"[^>]*href="([^"]+)"/.exec(page)!
    const data = await (await request.get(icon)).body()
    expect([data.readUInt32BE(16), data.readUInt32BE(20), data[25]]).toEqual([180, 180, 2])
  })

  test('Chromium can install it', { tag: '@chromium' }, async ({ page }) => {
    await page.goto('./')
    const session = await page.context().newCDPSession(page)
    const { errors, data } = await session.send('Page.getAppManifest')
    expect(data).toContain('Markdown')
    expect(errors).toEqual([])
    const { installabilityErrors } = await session.send('Page.getInstallabilityErrors')
    // The pages of a test are private, which some builds of Chromium mind.
    const minds = installabilityErrors.map(({ errorId }) => errorId)
    expect(minds.filter((id) => id !== 'in-incognito')).toEqual([])
  })

  test('the offline copy leaves out what only the system needs', async ({ request }) => {
    const worker = await (await request.get('sw.js')).text()
    expect(worker).toContain('"document.svg"')
    expect(worker).not.toContain('app/icon')
    expect(worker).not.toContain('.webp')
  })
})

test.describe('on an iPhone', () => {
  test.use({ ...phone, userAgent: safari })

  test('the editor offers to become an app on the second visit, and only once', async ({ page }) => {
    await start(page, { back: true })
    await expect(offer(page)).toBeHidden()
    // Not while someone is busy with something else.
    await page.locator('#account').tap()
    await rest(page)
    await expect(dialog(page)).toBeVisible()
    await expect(offer(page)).toBeHidden()
    await page.getByRole('button', { name: 'Close' }).tap()
    await rest(page)
    await expect(offer(page)).toContainText('also without internet')
    // It takes nothing away from the text, and is easy to hit.
    const card = (await offer(page).boundingBox())!
    const text = (await page.locator('#source').boundingBox())!
    expect(text.y + text.height).toBeLessThanOrEqual(card.y)
    for (const button of await offer(page).getByRole('button').all())
      expect(Math.round((await button.boundingBox())!.height)).toBeGreaterThanOrEqual(44)
    await offer(page).getByRole('button', { name: 'Not now' }).tap()
    await expect(offer(page)).toBeHidden()
    await rest(page)
    await expect(offer(page)).toBeHidden()

    await page.reload()
    await expect(page.locator('.live-block').first()).toBeVisible()
    await rest(page)
    await expect(offer(page)).toBeHidden()
    await install(page)
    await expect(dialog(page).locator('h2')).toHaveText('Install as an app')
  })

  test('on the first visit it waits until someone has written something', async ({ page }) => {
    await start(page)
    await rest(page)
    await expect(offer(page)).toBeHidden()
    await write(page)
    await expect(offer(page)).toBeHidden()
    await expect(page.locator('#status')).toHaveText('Saved locally')
    // The keyboard is still there, so someone may go on writing.
    await page.evaluate(() => document.documentElement.setAttribute('data-keyboard', ''))
    await rest(page)
    await expect(offer(page)).toBeHidden()
    await page.evaluate(() => document.documentElement.removeAttribute('data-keyboard'))
    await rest(page)
    await expect(offer(page)).toBeVisible()
    // Someone who goes on writing needs the room.
    await page.evaluate(() => document.documentElement.setAttribute('data-keyboard', ''))
    await expect(offer(page)).toBeHidden()
  })

  test('without notes the steps come right away', async ({ page }) => {
    await start(page, { back: true })
    await rest(page)
    await offer(page).getByRole('button', { name: 'Show me how' }).tap()
    await expect(offer(page)).toBeHidden()
    await expect(page.locator('#install-steps li')).toHaveCount(3)
    await expect(page.locator('#install-steps')).toContainText('Leave Open as Web App on')
    await expect(page.locator('#install-steps i').first().locator('svg')).toBeVisible()
    await expect(dialog(page)).toContainText('best to do this before you write')
  })

  test('notes without a backup come along in a file', async ({ page }) => {
    await start(page)
    await write(page)
    await install(page)
    await expect(dialog(page).locator('h2')).toHaveText('Take your notes along')
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export my notes' }).tap()
    const archive = unzipSync(await readFile(await (await download).path()))
    expect(Buffer.from(archive['Gaussian integral.md']).toString()).toContain('My own words')
    await expect(page.locator('#install-steps li')).toHaveCount(4)
    await expect(page.locator('#install-steps li').last()).toContainText('then Import a file')
  })

  test('or with a backup, after which the offer comes again', async ({ page }) => {
    await repository().install(page)
    await start(page)
    await write(page)
    await install(page)
    await page.getByRole('button', { name: 'Back up with GitHub' }).tap()
    await expect(dialog(page).locator('h2')).toHaveText('Back up your notes')
    await rest(page)
    if (!(await page.locator('[name=repo]').isVisible())) await page.locator('dialog summary').tap()
    await page.locator('[name=repo]').fill('someone/notes')
    await page.locator('[name=token]').fill('test-credential')
    await page.getByRole('button', { name: 'Connect', exact: true }).tap()
    await expect(dialog(page)).toBeHidden()
    await page.clock.runFor(30000)
    await expect(offer(page)).toContainText('Your notes are backed up')
    await offer(page).getByRole('button', { name: 'Show me how' }).tap()
    await expect(page.locator('#install-steps li').last()).toContainText('Sign in with GitHub')
  })

  test('the app asks for the notes when it starts without any', async ({ page }) => {
    await start(page, { app: true })
    await page.clock.runFor(4000)
    await expect(offer(page)).toContainText('Do you have notes already?')
    await page.locator('#layout').tap()
    await expect(page.locator('#menu')).not.toContainText('Install')
    await page.keyboard.press('Escape')
    await offer(page).getByRole('button', { name: 'Get my notes' }).tap()
    await expect(dialog(page).locator('h2')).toHaveText('Get your notes')
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Import a file' }).tap()
    await (
      await chooser
    ).setFiles({ name: 'Mine.md', mimeType: 'text/markdown', buffer: Buffer.from('# Mine') })
    await expect(page.locator('#filename')).toHaveText('Mine.md')
    await rest(page)
    await expect(offer(page)).toBeHidden()
  })

  test('the offer never covers what someone is doing', async ({ page }) => {
    await start(page, { back: true })
    await page.locator('#commands').tap()
    await page.getByRole('combobox').fill('ask agent')
    await page.keyboard.press('Enter')
    await rest(page)
    await expect(page.getByLabel('OpenRouter API key')).toBeVisible()
    await expect(offer(page)).toBeHidden()
    await page.getByRole('button', { name: 'Close agent' }).tap()
    await rest(page)
    await expect(offer(page)).toBeVisible()
  })

  test('someone who starts to write in the app has nothing to get', async ({ page }) => {
    await start(page, { app: true })
    await page.clock.runFor(4000)
    await expect(offer(page)).toBeVisible()
    await write(page)
    await page.clock.runFor(2000)
    await expect(offer(page)).toBeHidden()
  })
})

const browsers: [name: string, userAgent: string, words: string[]][] = [
  ['Chrome on an iPhone', iPhone + 'CriOS/146.0.0.0 Mobile/15E148 Safari/604.1', ['Add to Home Screen']],
  [
    'an older Safari',
    iPhone + 'Version/17.5 Mobile/15E148 Safari/604.1',
    ['in the bar at the bottom', 'Add to Home Screen'],
  ],
  [
    'Samsung Internet',
    android + 'SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36',
    ['Add page to', 'Your notes are in the app, too'],
  ],
  [
    'Firefox on Android',
    'Mozilla/5.0 (Android 16; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0',
    ['Add app to Home screen', 'Your notes are in the app, too'],
  ],
  [
    'Chrome on Android',
    android + 'Chrome/146.0.0.0 Mobile Safari/537.36',
    ['Install and create shortcut', 'Your notes are in the app, too'],
  ],
  [
    'Instagram',
    iPhone + '(KHTML, like Gecko) Mobile/22H20 Instagram 400.0.0 (iPhone16,1)',
    ['Open in Safari', 'Copy the address'],
  ],
]
for (const [name, userAgent, words] of browsers)
  test.describe(name, () => {
    test.use({ ...phone, userAgent })
    test('has steps of its own', async ({ page }) => {
      await start(page)
      await install(page)
      for (const text of words) await expect(dialog(page)).toContainText(text)
      const { width } = (await dialog(page).boundingBox())!
      expect(await dialog(page).evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(Math.ceil(width))
    })
  })

test.describe('with a browser that asks by itself', () => {
  test.use({ ...phone, userAgent: android + 'Chrome/146.0.0.0 Mobile Safari/537.36' })

  test('the offer waits until it can, and opens its question', async ({ page }) => {
    await start(page, { back: true, prompt: true })
    // Safari and Firefox do not have this at all.
    await page.evaluate(() => ((window as any).onbeforeinstallprompt ??= null))
    await rest(page)
    // The app may be there already.
    await expect(offer(page)).toBeHidden()
    await page.evaluate(() => {
      const event = new Event('beforeinstallprompt', { cancelable: true })
      const prompt = async () => void (document.title = 'Asked')
      window.dispatchEvent(Object.assign(event, { prompt }))
    })
    await rest(page)
    await offer(page).getByRole('button', { name: 'Install' }).tap()
    await expect(page).toHaveTitle('Asked')
    await expect(offer(page)).toBeHidden()
    await expect(dialog(page)).toBeHidden()
  })
})

test.describe('sharing', { tag: '@offline' }, () => {
  type Taken = { text: string; sounds: { type: string; sound: string }[] }[]
  let code: string
  test.beforeAll(async () => {
    const [{ output }] = (await build({
      configFile: false,
      base: '/markdown/',
      logLevel: 'silent',
      build: {
        write: false,
        lib: { entry: 'src/ui/shared.ts', formats: ['iife'], name: 'shared' },
      },
    })) as { output: { code: string }[] }[]
    code = output[0].code
  })
  /** What the editor gets, with the sounds as text. */
  const take = (page: Page): Promise<Taken> =>
    page.evaluate(`(async () => {
      ${code}
      const all = await shared.takeShared()
      return all.map(({ text, sounds }) => ({
        text,
        sounds: sounds.map(({ type, sound }) => ({ type, sound: new TextDecoder().decode(sound) })),
      }))
    })()`)
  /** Share something without leaving the page. Tells where the worker leads. */
  const share = (page: Page, words: Record<string, string>, files: [string, string, string][] = []) =>
    page.evaluate(
      async ([words, files]) => {
        const body = new FormData()
        for (const [name, value] of Object.entries(words)) body.append(name, value)
        for (const [name, type, sound] of files) body.append('files', new File([sound], name, { type }))
        const response = await fetch('./share', { method: 'POST', body })
        const { searchParams } = new URL(response.url)
        return [response.redirected, searchParams.get('shared')]
      },
      [words, files] as const,
    )
  test.beforeEach(async ({ page }) => {
    await page.goto('./')
    await expect(page.locator('.cm-content')).toBeVisible()
    await page.waitForFunction(() => navigator.serviceWorker.controller)
  })

  test('text and sounds from other apps wait for the editor and arrive once', async ({ page }) => {
    const link = { title: 'A page', text: 'https://a.org/b', url: '' }
    expect(await share(page, link)).toEqual([true, expect.stringMatching(/^[\da-f-]{36}$/)])
    await share(page, { title: '', text: 'Listen' }, [
      ['one.opus', '', 'first'],
      ['two.m4a', 'audio/x-m4a', 'second'],
    ])
    expect(await take(page)).toEqual([
      { text: 'A page\nhttps://a.org/b', sounds: [] },
      {
        text: 'Listen',
        sounds: [
          { type: 'audio/ogg', sound: 'first' },
          { type: 'audio/x-m4a', sound: 'second' },
        ],
      },
    ])
    expect(await take(page)).toEqual([])
  })

  test('two windows do not both get it, and nothing at all is nothing', async ({ page }) => {
    await share(page, { title: '', text: ' ' })
    expect(await take(page)).toEqual([])
    await share(page, { text: 'One' })
    const both = await Promise.all([take(page), take(page)])
    expect(both.flat()).toEqual([{ text: 'One', sounds: [] }])
  })

  test('the phone opens the editor with it, also offline', async ({ page, context, baseURL }) => {
    await context.setOffline(true)
    const other = await context.newPage()
    await other.setContent(`<form action="${baseURL}share" method="post" enctype="multipart/form-data">
      <input name="text" value="Hello"><input name="files" type="file"><button>Share</button></form>`)
    const buffer = Buffer.from('words')
    await other
      .locator('[type=file]')
      .setInputFiles({ name: 'voice.m4a', mimeType: 'audio/mp4', buffer })
    await other.getByRole('button', { name: 'Share' }).click()
    // Any website could do that in a tab, so the editor asks. The app takes it right away.
    await expect(other.locator('#toast')).toContainText('Add this to your notes? “Hello”')
    await other.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(other.locator('#toast')).toContainText('It is written down when you are online again')
    expect((await recordings(other)).sounds).toEqual(['words'])
    expect(await take(page)).toEqual([])
  })

  test('the editor hears of something that could not stay', async ({ page }) => {
    // The worker cannot open this one, as with a full disk.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const opening = indexedDB.open('folio-shared:/markdown/', 2)
          opening.onsuccess = () => {
            opening.result.close()
            resolve()
          }
        }),
    )
    expect(await share(page, { text: 'Hello' })).toEqual([true, 'failed'])
  })
})
