import { expect, type Page } from '@playwright/test'

/** Paste text or a file into the note, as the browser does after Ctrl V. */
export function paste(page: Page, item: string | { name: string; type: string; text: string }) {
  return page.locator('.cm-content').evaluate((target, item) => {
    const data = new DataTransfer()
    if (typeof item === 'string') data.setData('text/plain', item)
    else data.items.add(new File([item.text], item.name, { type: item.type }))
    // Firefox leaves the data out of a ClipboardEvent that a script makes.
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: data })
    target.dispatchEvent(event)
  }, item)
}

/**
 * Copy and return what the page puts on the clipboard. Only Chromium lets a test
 * read the clipboard, so this looks at the event.
 */
export async function copied(page: Page) {
  await page.evaluate(() => {
    const done = (event: ClipboardEvent) => {
      document.body.dataset.copied = event.clipboardData!.getData('text/plain')
    }
    addEventListener('copy', done, { once: true })
  })
  // In WebKit, the key of a test copies only while the text can be edited. Vim
  // needs the key in any case, to end its selection.
  if (page.context().browser()?.browserType().name() === 'webkit')
    await page.evaluate(() => document.execCommand('copy'))
  await page.keyboard.press('Control+c')
  const body = page.locator('body')
  await expect(body).toHaveAttribute('data-copied')
  return body.evaluate((el) => {
    const { copied } = el.dataset
    delete el.dataset.copied
    return copied!
  })
}

/** Let the page copy with a button. Some versions of Chromium ask first, and only Chromium has this permission. */
export async function allowCopying(page: Page) {
  const context = page.context()
  if (context.browser()?.browserType().name() === 'chromium')
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
}
