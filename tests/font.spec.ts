import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

const text = 'Mass can *escape* to **infinity** here, and `code` stays.'

async function start(page: Page) {
  await page.goto('./')
  await expect(page.locator('.cm-content')).toBeFocused()
  await page.locator('#upload').setInputFiles({
    name: 'Fonts.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('First\n\n' + text + '\n\n$$x \\tag{1}$$\n'),
  })
  await expect(page.locator('#filename')).toHaveText('Fonts.md')
  await page.locator('.cm-content').focus()
}
async function run(page: Page, command: string) {
  await page.keyboard.type(':' + command)
  await page.keyboard.press('Enter')
}
const style = (page: Page, selector: string, name: 'fontFamily' | 'fontSize') =>
  page
    .locator(selector)
    .first()
    .evaluate((el, name) => getComputedStyle(el)[name], name)

test('finished text has the font of LaTeX, or one that someone chooses', async ({ page }) => {
  await start(page)
  for (const [command, family, source, size] of [
    ['', 'CMU Serif', 'JetBrains Mono', '19.5px'],
    ['font', 'Source Serif', 'JetBrains Mono', '18px'],
    // If all letters are equally wide, finished text looks like its source.
    ['font ibm', 'IBM Plex Mono', 'IBM Plex Mono', '15px'],
    ['font jetbrains', 'JetBrains Mono', 'JetBrains Mono', '15px'],
    ['font', 'CMU Serif', 'JetBrains Mono', '19.5px'],
    ['font serif', 'Source Serif', 'JetBrains Mono', '18px'],
  ]) {
    if (command) await run(page, command)
    await expect.poll(() => style(page, '.live-block p', 'fontFamily')).toContain(family)
    expect(await style(page, '.cm-line', 'fontFamily')).toContain(source)
    expect(await style(page, '.live-block p', 'fontSize')).toBe(size)
    // The browser has the letters, also the slanted and the bold ones.
    for (const kind of ['', 'italic ', '700 '])
      expect(
        await page.evaluate(
          async (font) => (await document.fonts.load(font)).length,
          `${kind}15px "${family}"`,
        ),
      ).toBe(1)
  }
  // The text is as dark as the bolder letters of KaTeX.
  const stroke = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).webkitTextStrokeWidth)
  expect(await stroke('.live-block p')).toBe('0px')
  await run(page, 'font latex')
  await expect.poll(() => stroke('.live-block p')).not.toBe('0px')
  expect(await stroke('.live-block .katex')).toBe('0px')
  await run(page, 'font serif')
  // It stays, and an unknown name changes nothing.
  await run(page, 'font wingdings')
  await expect(page.locator('#toast')).toContainText('latex, serif, ibm, jetbrains')
  await page.reload()
  await expect.poll(() => style(page, '.live-block p', 'fontFamily')).toContain('Source Serif')
})

test('the layout menu names the font and changes it', async ({ page }) => {
  await start(page)
  await page.locator('#layout').click()
  await page.locator('#menu').getByRole('button', { name: 'Font · Computer Modern' }).click()
  await expect(page.locator('#toast')).toContainText('Source Serif')
  await expect(page.locator('html')).toHaveAttribute('data-font', 'serif')
})

test('an exported page keeps the font and holds no other one', async ({ page }) => {
  await start(page)
  for (const [font, family, other] of [
    ['ibm', 'IBM Plex Mono', 'CMU Serif'],
    ['latex', 'CMU Serif', 'IBM Plex Mono'],
  ]) {
    await run(page, 'font ' + font)
    await expect(page.locator('html')).toHaveAttribute('data-font', font)
    const download = page.waitForEvent('download')
    await run(page, 'export html')
    const html = await readFile(await (await download).path(), 'utf8')
    const faces = html.match(/@font-face\s*{[^}]*}/g)!
    expect(faces.some((face) => face.includes(family))).toBe(true)
    expect(faces.some((face) => face.includes(other))).toBe(false)
    expect(faces.some((face) => face.includes('KaTeX_Main'))).toBe(true)
    const copy = await page.context().newPage()
    await copy.setContent(html)
    expect(await style(copy, 'article p', 'fontFamily')).toContain(family)
    await copy.close()
  }
})
