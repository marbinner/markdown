import { markdownLanguage } from '@codemirror/lang-markdown'
import { equationAddress, labelOf, referenceAt } from '../render/equations.ts'
import { namesIn } from './labels.ts'
import { lineFeeds, type Note } from './notebook.ts'

type Text = Pick<Note, 'path' | 'text'>
/** A place in the notebook, with a heading or a label after `#`, or a page on the web. */
export type Target = { path: string; heading: string } | { url: string }
/** `from` and `to` span the whole link, `href` just its address. */
export type Link = { from: number; to: number; href: { from: number; to: number }; target: Target }

const encode = (path: string) =>
  path
    .split('/')
    .map((part) => encodeURIComponent(part).replaceAll('(', '%28').replaceAll(')', '%29'))
    .join('/')

/** Write the address of one note as seen from another. */
export function relativePath(from: string, to: string) {
  const folder = from.split('/').slice(0, -1)
  const parts = to.split('/')
  while (folder.length && folder[0] === parts[0]) {
    folder.shift()
    parts.shift()
  }
  return '../'.repeat(folder.length) + encode(parts.join('/'))
}

/** Find out where an address in a note leads. Unsafe schemes lead nowhere. */
export function resolveLink(path: string, href: string): Target | undefined {
  if (/^(?:https?:\/\/|mailto:)/i.test(href)) return { url: href }
  if (!href || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href)) return
  try {
    const url = new URL(href, 'https://local/' + encode(path))
    if (url.origin !== 'https://local') return
    return {
      path: decodeURIComponent(url.pathname.slice(1)),
      heading: decodeURIComponent(url.hash.slice(1)),
    }
  } catch {
    return // An address that is still being typed.
  }
}

// Use the Markdown tree, so that examples inside code never count as links.
export function findLinks({ path, text }: Text) {
  const links: Link[] = []
  if (!/\]\(|\]:|:\/\//.test(text)) return links
  const source = lineFeeds(text)
  markdownLanguage.parser.parse(source).iterate({
    enter(node) {
      if (node.name === 'Image') return false
      if (node.name !== 'URL') return
      const parent = node.node.parent!
      const whole = ['Link', 'LinkReference', 'Autolink'].includes(parent.name) ? parent : node
      const pointy = source[node.from] === '<'
      const href = { from: node.from + Number(pointy), to: node.to - Number(pointy) }
      const target = resolveLink(path, source.slice(href.from, href.to))
      if (target) links.push({ from: whole.from, to: whole.to, href, target })
      return
    },
  })
  return links
}

/** Find the link or the `\ref` around an offset. A `\ref` leads to a label in this note, if it is there. */
export function linkAt(note: Text, offset: number): Omit<Link, 'href'> | undefined {
  const reference = referenceAt(lineFeeds(note.text), offset)
  if (!reference) return findLinks(note).find(({ from, to }) => from <= offset && to >= offset)
  const { from, to, name } = reference
  return { from, to, target: { path: note.path, heading: equationAddress(name) } }
}

/** The same names GitHub gives headings, so links work in both places. */
export function headingName(title: string) {
  return title
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replaceAll(' ', '-')
}

/** Tell apart headings with the same title by adding -1, -2 and so on. */
export function headingNames() {
  const used = new Set<string>()
  return (title: string) => {
    const base = headingName(title)
    let name = base
    for (let i = 1; used.has(name); i++) name = base + '-' + i
    used.add(name)
    return name
  }
}

/** List the headings with their levels, the names that links use and their lines, counted from 1. */
export function headings(text: string) {
  const source = lineFeeds(text)
  const nameOf = headingNames()
  const found: { title: string; level: number; name: string; line: number }[] = []
  let line = 1
  let at = 0
  markdownLanguage.parser.parse(source).iterate({
    enter(node) {
      if (!/^(?:ATX|Setext)Heading/.test(node.name)) return
      const [title] = source
        .slice(node.from, node.to)
        .replace(/^#+[ \t]*|[ \t]+#+[ \t]*$/g, '')
        .split('\n')
      line += source.slice(at, node.from).split('\n').length - 1
      at = node.from
      found.push({ title, level: Number(node.name.at(-1)), name: nameOf(title), line })
      return false
    },
  })
  return found
}

/** Find the line of a heading, counted from 1. */
export const headingLine = (text: string, heading: string) =>
  headings(text).find(({ name }) => name === heading.toLowerCase())?.line

/** Find the line of a \label, counted from 1. */
export function labelLine(text: string, name: string) {
  const at = namesIn(text).labels.get(name)
  return at === undefined ? undefined : lineAt(text, at)
}

/** The line of an offset, counted from 1. */
export const lineAt = (text: string, at: number) => lineFeeds(text.slice(0, at)).split('\n').length

/** Find the line that the part after `#` leads to, which is a heading or a label. */
export function targetLine(text: string, heading: string) {
  const label = labelOf(heading)
  if (label) return labelLine(text, label)
  return headingLine(text, heading) ?? labelLine(text, heading)
}

// Skip parsing most notes. An address may leave out the folder or escape some
// letters, but it always contains the longest plain word of the file name.
function mentions(path: string) {
  const words =
    path
      .split('/')
      .pop()!
      .replace(/\.md$/i, '')
      .match(/[a-z\d]+/gi) ?? []
  const word = words.reduce((a, b) => (b.length > a.length ? b : a), '')
  return (text: string) => text.includes(word)
}

/**
 * Follow a renamed note. Returns the new text of every note whose links have
 * to change, under its current path. The renamed note itself is included when
 * its own links would otherwise point somewhere else from the new folder.
 */
export function moveLinks(notes: Iterable<Text>, from: string, to: string) {
  const changed = new Map<string, string>()
  const mayLink = mentions(from)
  for (const note of notes) {
    const moved = note.path === from
    if (!moved && !mayLink(note.text)) continue
    const home = moved ? to : note.path
    let text = lineFeeds(note.text)
    for (const { href, target } of findLinks(note).reverse()) {
      if ('url' in target) continue
      const old = text.slice(href.from, href.to)
      if (old.startsWith('#')) continue
      const path = target.path === from ? to : target.path
      const now = resolveLink(home, old)
      if (now && 'path' in now && now.path === path) continue
      const hash = old.includes('#') ? old.slice(old.indexOf('#')) : ''
      text = text.slice(0, href.from) + relativePath(home, path) + hash + text.slice(href.to)
    }
    if (text !== lineFeeds(note.text)) changed.set(note.path, text)
  }
  return changed
}
