// Draws the icon of the browser tab and those of the installed app. Run it by
// hand after a change here: node scripts/icons.mjs
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'

const folder = 'public/app/'
const line = (x, y, width) => `<path d="M${x} ${y}h${width}"/>`
// Maths and words on a sheet of paper. Everything is drawn around the middle of 512 × 512.
const paper = 'M158 92H300L384 176V390a30 30 0 0 1-30 30H158a30 30 0 0 1-30-30V122a30 30 0 0 1 30-30Z'
const fold = 'M300 92V156a20 20 0 0 0 20 20H384Z'
const integral = (place, color) => `
  <g transform="${place}" fill="none" stroke="${color}" stroke-linecap="round">
    <path d="M54-68C54-100 13-108 6-64L-6 64C-13 108-54 100-54 68" stroke-width="26"/>
    <path d="M54-68h.1M-54 68h.1" stroke-width="35"/>
  </g>`
const text = (letter, words) => `
  ${integral('translate(214 249) scale(.76)', letter)}
  <g stroke="${words}" stroke-width="21" stroke-linecap="round">${line(281, 230, 50) + line(281, 278, 50) + line(181, 356, 150)}</g>`
const sheet = (written) => `
  <path d="${paper}" fill="#fff"/>
  <path d="${fold}" fill="#b5dbd2"/>
  ${written}`
const note = sheet(text('#116f62', '#8fc2b7'))
// A tab has room for one letter only.
const letter = sheet(integral('translate(251 276) scale(1.12)', '#116f62'))
const scaled = (size, drawing) =>
  `<g transform="translate(256 256) scale(${size}) translate(-256 -256)">${drawing}</g>`
const svg = (drawing) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <linearGradient id="green" x2="0" y2="1"><stop stop-color="#1f9684"/><stop offset="1" stop-color="#0c5d51"/></linearGradient>${drawing}
</svg>`
const ground = (radius = 0) => `<rect width="512" height="512" rx="${radius}" fill="url(#green)"/>`

/** A symbol from lucide for what a long press on the icon offers. */
const symbol = (paths) => `
  <g transform="translate(256 256) scale(10.5) translate(-12 -12)" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`
const microphone =
  '<path d="M12 19v3M19 10v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3" fill="#fff"/>'
const waves = [6, 12, 18]
  .map(
    (y) =>
      `<path d="M2 ${y}c.6.5 1.2 1 2.5 1C7 ${y + 1} 7 ${y - 1} 9.5 ${y - 1}c2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/>`,
  )
  .join('')

const any = svg(ground(112) + scaled(1.08, note))
// Android cuts these to the shape of its icons. A circle of 80 % always stays.
const maskable = svg(ground() + scaled(0.95, note))
// Android fills this one with a color of its own.
const monochrome = svg(`
  <mask id="holes"><path d="${paper}" fill="#fff"/>${text('#000', '#000')}</mask>
  ${scaled(0.95, '<rect width="512" height="512" mask="url(#holes)"/>')}`)
const icons = [
  ['icon-192', 192, any],
  ['icon-512', 512, any],
  ['maskable-192', 192, maskable],
  ['maskable-512', 512, maskable],
  ['monochrome-512', 512, monochrome],
  // An iPhone rounds the corners by itself.
  ['apple-touch-icon', 180, svg(ground() + scaled(1.08, note))],
  ['record', 192, svg(ground() + symbol(microphone))],
  ['stream', 192, svg(ground() + symbol(waves))],
]

await writeFile('public/document.svg', svg(ground(112) + scaled(1.25, letter)) + '\n')
await mkdir(folder, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const page = await browser.newPage()
for (const [name, size, drawing] of icons) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>body{margin:0}svg{display:block}</style>${drawing}`)
  const opaque = drawing.includes(ground())
  await writeFile(`${folder}${name}.png`, await page.screenshot({ omitBackground: !opaque }))
}
await browser.close()
