import { ViewPlugin, type EditorView } from '@codemirror/view'
import { touch } from '../../core/config'
import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import { findLinks, headingLine, labelLine, resolveLink, type Target } from '../../notebook/links'
import { lineFeeds } from '../../notebook/notebook'
import { equationAddress, labelOf, referenceAt } from '../../render/equations'
import { linkSuggestions } from './completion'
import { openButton } from './open'
import { readingLinks } from './reading'
import './style.css'

function follow(editor: PluginEditor, target: Target) {
  if ('url' in target) {
    window.open(target.url, '_blank', 'noopener,noreferrer')
    return
  }
  const { path, heading } = target
  const note = editor.notes().find((note) => note.path === path)
  if (!note) return editor.notify('There is no note called ' + path)
  const label = labelOf(heading)
  const line = label
    ? labelLine(note.text, label)
    : heading
      ? headingLine(note.text, heading)
      : undefined
  editor.open(path, line)
  if (!heading || line) return
  editor.notify(`There is no ${label ? 'label' : 'heading'} “${label ?? heading}” in ${path}`)
}

function linkAt(editor: PluginEditor, offset: number, text = editor.text()) {
  const note = { path: editor.position().path, text }
  const label = referenceAt(note.text, offset)
  if (label) return { path: note.path, heading: equationAddress(label) }
  return findLinks(note).find(({ from, to }) => from <= offset && to >= offset)?.target
}

// Ctrl or Cmd with a click follows a link, both in rendered text and in the
// source. Capture the press as well, since it would add a second cursor.
function clicks(view: EditorView, editor: PluginEditor) {
  let pressed: Target | undefined
  function targetOf(event: MouseEvent) {
    if (!(event.ctrlKey || event.metaKey) || event.button || !(event.target instanceof Element)) return
    const block = event.target.closest('.live-block')
    if (block) {
      const href = event.target.closest<HTMLElement>('a[data-href]')?.dataset.href
      return href && block.contains(event.target) ? resolveLink(editor.position().path, href) : undefined
    }
    if (!view.contentDOM.contains(event.target)) return
    const offset = view.posAtCoords({ x: event.clientX, y: event.clientY })
    return offset === null ? undefined : linkAt(editor, offset)
  }
  function press(event: MouseEvent) {
    pressed = targetOf(event)
    if (!pressed) return
    event.preventDefault()
    event.stopPropagation()
  }
  function click(event: MouseEvent) {
    if (!pressed) return
    event.preventDefault()
    event.stopPropagation()
    follow(editor, pressed)
    pressed = undefined
  }
  view.dom.addEventListener('mousedown', press, true)
  view.dom.addEventListener('click', click, true)
  return {
    destroy() {
      view.dom.removeEventListener('mousedown', press, true)
      view.dom.removeEventListener('click', click, true)
    },
  }
}

async function incoming(editor: PluginEditor, target: string) {
  const matches = new Map<string, { line: number; column: number }>()
  let start = performance.now()
  for (const note of editor.notes()) {
    if (note.path === target) continue
    const hit = findLinks(note).find(({ target: to }) => 'path' in to && to.path === target)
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
  description:
    'Suggests notes and headings as you type, follows links and finds the notes that link here.',
  commands: {
    follow: {
      label: 'Follow the link at the cursor',
      vim: 'gf',
      phrases: 'open link, go to link, follow note link, jump to linked note, open web page, open url',
      run(editor) {
        const target = linkAt(editor, editor.position().offset)
        if (target) follow(editor, target)
        else editor.notify('Place the cursor on a link')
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
  extensions(editor) {
    const open = (target?: Target) => target && follow(editor, target)
    return [
      ViewPlugin.define((view) => clicks(view, editor)),
      readingLinks((href) => open(resolveLink(editor.position().path, href))),
      touch() ? openButton((text, offset) => linkAt(editor, offset, text), open) : [],
    ]
  },
  start: (editor) => void editor.complete(linkSuggestions(editor)),
}
