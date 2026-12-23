import { ViewPlugin, type EditorView } from '@codemirror/view'
import { touch } from '../../core/config'
import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import { lineAt, linkAt, resolveLink, targetLine, type Target } from '../../notebook/links'
import { labelOf } from '../../render/equations'
import { incoming } from './backlinks'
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
  const line = heading ? targetLine(note.text, heading) : undefined
  if (label && !line && path === editor.position().path) return followOutside(editor, label)
  editor.open(path, line)
  if (!heading || line) return
  editor.notify(`There is no “${label ?? heading}” in ${path}`)
}

/** Go to a label that the open note does not have. */
function followOutside(editor: PluginEditor, label: string) {
  const labels = editor.otherLabels().filter(({ name }) => name === label)
  const places = new Map(
    labels.map(({ at, note }) => [note.path, { line: lineAt(note.text, at), column: 0 }]),
  )
  const paths = [...places.keys()]
  const open = (path: string) => editor.open(path, places.get(path)!.line)
  if (!paths.length) editor.notify(`No note has the label “${label}”`)
  else if (paths.length === 1) open(paths[0])
  else editor.chooseNote(`Notes with the label “${label}”`, paths, ({ path }) => open(path), places)
}

// Ctrl or Cmd with a click follows a link, both in rendered text and in the
// source. Capture the press as well, since it would add a second cursor. What a
// card over the text says cannot be edited, so a click is enough there.
function clicks(view: EditorView, editor: PluginEditor) {
  let pressed: Target | undefined
  const open = () => ({ path: editor.position().path, text: editor.text() })
  function targetOf(event: MouseEvent) {
    if (event.button || !(event.target instanceof Element)) return
    if (!event.ctrlKey && !event.metaKey && !event.target.closest('.over-text')) return
    const block = event.target.closest('.live-block')
    if (block) {
      const href = event.target.closest<HTMLElement>('a[data-href]')?.dataset.href
      return href && block.contains(event.target) ? resolveLink(editor.position().path, href) : undefined
    }
    if (!view.contentDOM.contains(event.target)) return
    const offset = view.posAtCoords({ x: event.clientX, y: event.clientY })
    return offset === null ? undefined : linkAt(open(), offset)?.target
  }
  function press(event: MouseEvent) {
    pressed = targetOf(event)
    if (!pressed) return
    event.preventDefault()
    event.stopPropagation()
  }
  function click(event: MouseEvent) {
    const target = pressed ?? targetOf(event)
    if (!target) return
    event.preventDefault()
    event.stopPropagation()
    follow(editor, target)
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

const backlinksLabel = 'Find notes linking here'

export const links: Plugin = {
  id: 'links',
  label: 'Links between notes',
  description:
    'Suggests notes, headings and labels as you type, follows links and finds the notes that link here.',
  commands: {
    follow: {
      label: 'Follow the link at the cursor',
      vim: 'gf',
      phrases: 'open link, go to link, follow note link, jump to linked note, open web page, open url',
      run(editor) {
        const { path, offset } = editor.position()
        const link = linkAt({ path, text: editor.text() }, offset)
        if (link) follow(editor, link.target)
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
        editor.chooseNote(
          backlinksLabel,
          matches.keys(),
          ({ path }) => {
            const { line, column } = matches.get(path)!
            editor.open(path, line, column)
          },
          matches,
        )
      },
    },
  },
  extensions(editor) {
    const open = (target?: Target) => target && follow(editor, target)
    return [
      ViewPlugin.define((view) => clicks(view, editor)),
      readingLinks((href) => open(resolveLink(editor.position().path, href))),
      touch()
        ? openButton(
            (text, offset) => linkAt({ path: editor.position().path, text }, offset)?.target,
            open,
          )
        : [],
    ]
  },
  start: (editor) => void editor.complete(linkSuggestions(editor)),
}
