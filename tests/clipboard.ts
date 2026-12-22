import type { Page } from '@playwright/test'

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
