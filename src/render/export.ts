import type { Zippable } from 'fflate'
import { pluginStyles } from '../core/syntax'
import type { Note } from '../notebook/notebook'
import { fitToPage, mountPage } from './paper'

export function download(binary: Blob, name: string) {
  const a = document.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(binary)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}

export function dataUrl(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}
async function embed(url: string) {
  const res = await fetch(url)
  if (!res.ok) throw new Error('Export could not load ' + url)
  return dataUrl(await res.blob())
}
async function inlineStyles() {
  const [{ default: mathCss }, { default: documentCss }] = await Promise.all([
    import('katex/dist/katex.min.css?inline'),
    import('./document.css?inline'),
  ])
  let css = [mathCss, documentCss, pluginStyles()].join('\n')
  // Leave out the fonts for text that this note does not use.
  const root = getComputedStyle(document.documentElement)
  const used = root.getPropertyValue('--prose-font') + root.getPropertyValue('--mono')
  css = css.replace(/@font-face\s*{[^}]*}/g, (face) => {
    const [, family] = /font-family:\s*["']?([^;"'}]+)/.exec(face)!
    return family.startsWith('KaTeX') || used.includes(family.trim()) ? face : ''
  })
  // Keep the WOFF2 source only. The app precaches it for offline export.
  css = css.replace(/,\s*url\([^)]*\)\s*format\(["']?(?:woff|truetype)["']?\)/g, '')
  const urls = [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)]
  const fonts = new Map<string, string>()
  await Promise.all(
    urls.map(async ([full, url]) => {
      if (!url.startsWith('data:')) fonts.set(full, 'url("' + (await embed(url)) + '")')
    }),
  )
  for (const [key, value] of fonts) css = css.replaceAll(key, value)
  return css
}

/** Other files that go into an archive, by path, such as voice messages. */
export type Files = ReadonlyMap<string, ArrayBuffer>
/** Put the notes in an archive, in their folders. */
export async function downloadZip(notes: Note[], name = 'notes', others: Files = new Map()) {
  const { strToU8, zipSync } = await import('fflate')
  const files: Zippable = Object.create(null)
  for (const n of notes) {
    files[n.path] = strToU8(n.text)
    if (n.text.includes('](gaussian.svg)')) {
      files[n.path.replace(/[^/]+$/, 'gaussian.svg')] = new Uint8Array(
        await (await fetch('gaussian.svg')).arrayBuffer(),
      )
    }
  }
  // Sound is as small as it gets already.
  for (const [path, data] of others) files[path] = [new Uint8Array(data), { level: 0 }]
  const archive = new Blob([new Uint8Array(zipSync(files))], { type: 'application/zip' })
  download(archive, name.split('/').pop() + '.zip')
}

export async function exportNote(
  format: string,
  note: Note,
  notes: Note[],
  render: () => Promise<string>,
  /** What to call an archive, and what else goes in there. */
  archive: { name?: string; files?: Files } = {},
) {
  const filename = note.path.split('/').pop()!
  if (format === 'md') return download(new Blob([note.text], { type: 'text/markdown' }), filename)
  if (format === 'zip') return downloadZip(notes, archive.name, archive.files)
  if (format !== 'html' && format !== 'pdf') throw new Error('Choose html, pdf, md or zip')
  const page = mountPage(await render())
  // Parts of the note that were never on screen load their fonts only now.
  await document.fonts.ready
  fitToPage(page)
  page.remove()
  if (format === 'pdf') return window.print()
  const title = page.dataset.title ?? filename.replace(/\.md$/i, '')
  const doc = document.implementation.createHTMLDocument(title)
  doc.head.insertAdjacentHTML(
    'afterbegin',
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
  )
  doc.documentElement.dataset.font = document.documentElement.dataset.font
  const style = doc.createElement('style')
  style.textContent =
    (await inlineStyles()) + '\nbody{margin:0}\n@media screen {body{margin:clamp(20px,6vw,90px)}}'
  doc.head.append(style)
  const copy = doc.adoptNode(page)
  for (const img of copy.querySelectorAll('img[src="gaussian.svg"]'))
    img.setAttribute('src', await embed('gaussian.svg'))
  doc.body.append(copy)
  download(
    new Blob(['<!doctype html>\n', doc.documentElement.outerHTML], { type: 'text/html' }),
    filename.replace(/\.md$/i, '.html'),
  )
}
