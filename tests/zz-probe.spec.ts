import { test, type Page } from '@playwright/test'
import { open } from './typing'
const log = (...a: unknown[]) => console.log('PROBE', ...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))))
async function upload(page: Page, notes: Record<string, string>) {
  await page.locator('#upload').setInputFiles(Object.entries(notes).map(([name, body]) => ({ name: name + '.md', mimeType: 'text/markdown', buffer: Buffer.from(body) })))
  await page.waitForFunction((n) => document.querySelector('#filename')!.textContent === n, Object.keys(notes).at(-1) + '.md')
  await page.waitForTimeout(800)
}
const listen = (page: Page) => page.evaluate(() => {
  const w = window as any; w.seen = []
  for (const type of ['copy', 'beforecopy', 'keydown'])
    addEventListener(type, (e: any) => w.seen.push(type + (e.key ? ':' + e.key : '') + (e.defaultPrevented ? '!' : '')), type === 'keydown')
  addEventListener('copy', (e) => w.seen.push('data ' + (e.clipboardData?.getData('text/plain') ?? '').slice(0, 60)))
})
const seen = (page: Page) => page.evaluate(() => { const w = window as any; const s = w.seen; w.seen = []; const n = getSelection()!; return { events: s, selection: String(n).slice(0, 60), ranges: n.rangeCount, collapsed: n.isCollapsed, active: document.activeElement?.className } })

async function copying(page: Page, name: string) {
  await seen(page)
  for (const key of ['Control+c', 'Meta+c', 'ControlOrMeta+c']) { await page.keyboard.press(key); await page.waitForTimeout(200); log(name, key, await seen(page)) }
  log(name, 'exec', await page.evaluate(() => { const enabled = document.queryCommandEnabled('copy'); return [enabled, document.execCommand('copy')] }), await seen(page))
}
test('copy in the reading view', async ({ page }) => {
  await open(page, true)
  await upload(page, { Long: '# Long\n\nParagraph 1 about $x_1$.\n\nParagraph 2 about $x_2$.\n\n' + 'Text\n\n'.repeat(100) })
  await listen(page)
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+a'); await copying(page, 'editing')
  await page.keyboard.press('Escape'); await page.keyboard.press('Control+Shift+E'); await page.locator('.cm-reading').waitFor(); await page.waitForTimeout(300)
  await page.keyboard.press('Control+a'); await copying(page, 'reading, all')
})
test('copy a long press', async ({ page }) => {
  await open(page, false); await upload(page, { Long: '# Long\n\nParagraph 1 about $x_1$.\n\nParagraph 2 about $x_2$.' }); await listen(page)
  await page.keyboard.press('Control+Shift+E'); await page.locator('.cm-reading').waitFor(); await page.waitForTimeout(300)
  await page.getByText('Paragraph 1 about').evaluate((el) => getSelection()!.setBaseAndExtent(el.firstChild!, 10, el.lastChild!, el.lastChild!.textContent!.length))
  await copying(page, 'long press')
})
test('hover', async ({ page }) => {
  await open(page)
  await upload(page, { 'Measure theory': '# M\n\n> [!theorem] Fatou \\label{thm:fatou}\n> Let $f_n$.' + '\n\nText'.repeat(100), Index: 'By Theorem \\ref{thm:fatou}, [products](Measure%20theory.md#products).\n\n' + 'Text\n\n'.repeat(3) + 'In [source](Measure%20theory.md)' + '\n\nText'.repeat(60) })
  await page.keyboard.type('9G')
  await page.evaluate(() => {
    const w = window as any; const t0 = performance.now(); w.moves = []
    const note = (e: any) => w.moves.push([Math.round(performance.now() - t0), e.type, e.pointerType, e.buttons, e.clientX, e.clientY, e.x, (e.target as Element)?.nodeName + '.' + ((e.target as Element)?.className ?? '')])
    for (const type of ['pointermove', 'pointerdown', 'pointerout', 'mousemove', 'scroll', 'focusin', 'focusout']) document.addEventListener(type, note, true)
    addEventListener('resize', note); document.documentElement.addEventListener('pointerleave', note); document.documentElement.addEventListener('mouseleave', note)
    document.addEventListener('pointermove', (e) => setTimeout(() => w.moves.push(['later', e.x, e.y, e.clientX, e.clientY]), 300))
    new MutationObserver((list) => { for (const { addedNodes, removedNodes } of list) for (const [k, nodes] of [['added', addedNodes], ['removed', removedNodes]] as const) for (const n of nodes) w.moves.push([Math.round(performance.now() - t0), k, (n as Element).className]) }).observe(document.body, { childList: true })
  })
  const link = page.locator('.live-block a').first()
  log('link', await link.evaluate((el) => [el.outerHTML.slice(0, 200), [...el.getClientRects()].map((r) => [r.left, r.top, r.right, r.bottom].map(Math.round)), getComputedStyle(el).display]))
  await link.hover(); await page.waitForTimeout(1500)
  log('hover', await page.evaluate(() => (window as any).moves.splice(0)))
  await page.mouse.move(2, 2); await page.waitForTimeout(500); await link.hover(); await page.waitForTimeout(1500)
  log('hover again', await page.evaluate(() => (window as any).moves.splice(0)))
  await page.locator('.live-block a', { hasText: 'products' }).hover(); await page.waitForTimeout(1500)
  log('hover link', await page.evaluate(() => (window as any).moves.splice(0)))
})
test('contrast and parts', async ({ page }) => {
  await page.goto('./'); await page.locator('.cm-content').waitFor()
  for (const contrast of ['no-preference', 'more'] as const) { await page.emulateMedia({ colorScheme: 'light', contrast }); await page.waitForTimeout(200); log('contrast', contrast, await page.evaluate(() => [matchMedia('(prefers-contrast: more)').matches, matchMedia('(prefers-contrast)').matches, getComputedStyle(document.documentElement).getPropertyValue('--muted')])) }
  page.on('requestfailed', (r) => log('failed', r.url().slice(-40))); page.on('download', () => log('download'))
  await page.route(/assets\/(browser|chat)-[\w-]+\.js/, (route) => route.abort())
  await page.reload(); await page.locator('.cm-content:focus').waitFor()
  log('worker', await page.evaluate(() => [!!navigator.serviceWorker?.controller, typeof StorageManager, typeof navigator.storage]))
  await page.keyboard.type(':export zip'); await page.keyboard.press('Enter'); await page.waitForTimeout(1500)
  log('toast', await page.locator('#toast').textContent())
})
