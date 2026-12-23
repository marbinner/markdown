import type { Page } from '@playwright/test'

/** The errors of a page that nobody caught, as they come. */
export function pageErrors(page: Page, errors: string[] = []) {
  page.on('pageerror', ({ message }) => {
    // WebKit says this when a page is left while a worker still loads.
    if (!message.endsWith('due to access control checks.')) errors.push(message)
  })
  return errors
}
