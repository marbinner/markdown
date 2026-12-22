import { test, type Page } from '@playwright/test'
const log = (...a: unknown[]) => console.log('PROBE', ...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))))
const look = (page: Page) => page.evaluate(() => [matchMedia('(prefers-contrast: more)').matches, matchMedia('(prefers-color-scheme: dark)').matches, getComputedStyle(document.documentElement).getPropertyValue('--muted'), [...document.styleSheets].flatMap((s) => [...s.cssRules].filter((r) => r instanceof CSSMediaRule && /contrast/.test(r.conditionText)).map((r) => (r as CSSMediaRule).conditionText))])
test('contrast', async ({ page }) => {
  await page.goto('./'); await page.locator('.cm-content').waitFor()
  await page.emulateMedia({ colorScheme: 'light', contrast: 'more' }); await page.waitForTimeout(300)
  log('live', await look(page))
  await page.evaluate(() => { document.documentElement.style.display = 'none'; document.body.offsetHeight; document.documentElement.style.display = '' }); log('restyled', await look(page))
  await page.reload(); await page.locator('.cm-content').waitFor(); log('reloaded', await look(page))
  await page.emulateMedia({ colorScheme: 'dark', contrast: 'more' }); await page.waitForTimeout(300); log('dark', await look(page))
  await page.reload(); await page.locator('.cm-content').waitFor(); log('dark reloaded', await look(page))
  await page.goto('about:blank'); await page.setContent('<style>:root{--muted:1}@media (prefers-contrast: more){:root{--muted:2}}</style><p>x'); log('small page', await look(page))
  await page.emulateMedia({ contrast: 'no-preference' }); log('small page, off', await look(page))
})
