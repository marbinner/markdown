import { markdownLanguage } from '@codemirror/lang-markdown'
import { lineFeeds } from '../../notebook/notebook.ts'
import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import { completeLinks } from './completion'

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

function findLinks(note: { path: string; text: string }) {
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

async function incoming(editor: PluginEditor, target: string) {
  const matches = new Map<string, { line: number; column: number }>()
  let start = performance.now()
  for (const note of editor.notes()) {
    if (note.path === target) continue
    const hit = findLinks(note).find((m) => m.path === target)
    if (hit) {
      const prefix = lineFeeds(note.text).slice(0, hit.from)
      matches.set(note.path, {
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

const backlinksLabel = 'Find notes linking here'

export const links: Plugin = {
  id: 'links',
  label: 'Links between notes',
  description: 'Completes note paths as you type, follows links and finds the notes that link here.',
  commands: {
    follow: {
      label: 'Follow a Markdown link',
      vim: 'gf',
      phrases: 'open link, go to link, follow note link, jump to linked note',
      run(editor) {
        const { path, offset } = editor.position()
        const target = findLinks({ path, text: editor.text() }).find(
          (m) => m.from <= offset && m.to >= offset,
        )
        if (target) editor.open(target.path)
        else editor.notify('Place the cursor on a Markdown note link')
      },
    },
    backlinks: {
      label: backlinksLabel,
      phrases:
        'backlinks, incoming links, references, links to this note, who links here, linked mentions',
      async run(editor) {
        const target = editor.position().path
        const matches = await incoming(editor, target)
        if (target !== editor.position().path) return
        if (!matches.size) return editor.notify('No other notes link here yet.')
        editor.chooseNote(backlinksLabel, matches.keys(), ({ path }) => {
          const { line, column } = matches.get(path)!
          editor.open(path, line, column)
        })
      },
    },
  },
  extensions: completeLinks,
}
