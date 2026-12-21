import { autocompletion, acceptCompletion, type CompletionContext } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import { Prec } from '@codemirror/state'
import { keymap } from '@codemirror/view'
import { lineFeeds, type Note } from './notebook'
import { markdownLanguage } from '@codemirror/lang-markdown'

function relative(from: string, to: string) {
  const folder = from.split('/').slice(0, -1)
  const parts = to.split('/')
  while (folder.length && folder[0] === parts[0]) {
    folder.shift()
    parts.shift()
  }
  return (
    '../'.repeat(folder.length) +
    parts.map((p) => encodeURIComponent(p).replaceAll('(', '%28').replaceAll(')', '%29')).join('/')
  )
}

export function noteLinks(current: () => string, list: () => Note[]) {
  function complete(context: CompletionContext) {
    const match = context.matchBefore(/\]\([^()\n]*$/)
    if (!match) return null
    const { state, pos } = context
    const line = state.doc.lineAt(pos)
    if (!/(?<!!)\[[^\[\]]*$/.test(state.sliceDoc(line.from, match.from))) return null
    for (let node = syntaxTree(state).resolveInner(pos, -1); ;) {
      if (['FencedCode', 'CodeBlock', 'InlineCode'].includes(node.name)) return null
      if (!node.parent) break
      node = node.parent
    }
    const here = current()
    return {
      from: match.from + 2,
      options: list()
        .filter((n) => n.path !== here)
        .map((n) => ({
          label: n.path,
          type: 'text',
          apply: relative(here, n.path) + (state.sliceDoc(pos, pos + 1) === ')' ? '' : ')'),
        })),
    }
  }
  return [
    autocompletion({
      override: [complete],
      activateOnTypingDelay: 90,
      interactionDelay: 0,
      icons: false,
    }),
    Prec.highest(keymap.of([{ key: 'Tab', run: acceptCompletion }])),
  ]
}

// Resolve only notebook-relative Markdown links. Use the Markdown tree for
// both directions so examples inside code fences never become backlinks.
function destination(path: string, href: string) {
  if (!href || /^(?:[a-z]+:|\/\/)/i.test(href)) return
  try {
    const base = 'https://local/' + path.split('/').map(encodeURIComponent).join('/')
    const url = new URL(href, base)
    if (url.origin === 'https://local') return decodeURIComponent(url.pathname.slice(1))
  } catch {
    /* Incomplete URL while typing. */
  }
  return undefined
}

function links(note: Note) {
  const matches: { path: string; from: number; to: number }[] = []
  if (!note.text.includes('](')) return matches
  const source = lineFeeds(note.text)
  markdownLanguage.parser.parse(source).iterate({
    enter(node) {
      if (node.name !== 'Link') return
      const url = node.node.getChild('URL')
      if (!url) return
      const href = source.slice(url.from, url.to).replace(/^<|>$/g, '')
      const path = destination(note.path, href)
      if (path) matches.push({ path, from: node.from, to: node.to })
    },
  })
  return matches
}

export function linkAt(note: Note, position: number) {
  return links(note).find((m) => m.from <= position && m.to >= position)?.path
}

export async function backlinks(target: string, notes: Note[]) {
  const matches = new Map<string, { note: Note; line: number; column: number }>()
  let start = performance.now()
  for (const note of notes) {
    if (note.path === target) continue
    const hit = links(note).find((m) => m.path === target)
    if (hit) {
      const prefix = lineFeeds(note.text).slice(0, hit.from)
      matches.set(note.path, {
        note,
        line: prefix.split('\n').length,
        column: prefix.length - prefix.lastIndexOf('\n') - 1,
      })
    }
    if (performance.now() - start > 8) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      start = performance.now()
    }
  }
  return matches
}
