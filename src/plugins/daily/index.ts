import type { Plugin } from '../../core/plugin'
import type { PluginEditor } from '../../core/pluginEditor'
import { fillTemplate, formatDate } from '../templates/fill'

const template = 'Templates/Daily.md'
const isDaily = /^Daily\/\d{4}-\d\d-\d\d\.md$/

/** Where today's note is, and how it starts if it is not there yet. */
export function todaysNote(editor: PluginEditor, now = new Date()) {
  const path = `Daily/${formatDate(now)}.md`
  const own = editor.notes().find((note) => note.path === template)?.text
  const heading = '# ' + now.toLocaleDateString(undefined, { dateStyle: 'full' }) + '\n\n'
  return { path, ...fillTemplate(own || heading, { path, now }) }
}
function today(editor: PluginEditor) {
  const { path, text, cursor } = todaysNote(editor)
  // Another device may have started today's note and not told this one yet.
  editor.create(path, text, { cursor, draft: true })
}

function nearest(editor: PluginEditor, direction: 'previous' | 'next') {
  const { path } = editor.position()
  const from = isDaily.test(path) ? path : `Daily/${formatDate(new Date())}.md`
  // Names that hold a date also sort by date.
  const others = editor
    .notes()
    .map((note) => note.path)
    .filter((path) => isDaily.test(path) && (direction === 'next' ? path > from : path < from))
    .sort()
  const target = others.at(direction === 'next' ? 0 : -1)
  if (target) editor.open(target)
  else editor.notify(`There is no ${direction === 'next' ? 'later' : 'earlier'} daily note.`)
}

export const daily: Plugin = {
  id: 'daily',
  label: 'Daily notes',
  description:
    'Keeps one note per day in the Daily folder. It starts from Templates/Daily.md if you have one.',
  commands: {
    daily: {
      label: 'Open today’s daily note',
      phrases: 'today, daily note, journal, diary, open today, new journal entry, log for today',
      run(editor, argument) {
        if (!argument) today(editor)
        else if (argument === 'previous' || argument === 'next') nearest(editor, argument)
        else editor.notify('Use :daily, :daily previous or :daily next.')
      },
    },
    'daily previous': {
      label: 'Open the previous daily note',
      phrases: 'yesterday, last daily note, earlier journal entry, day before, previous day',
      run: (editor) => nearest(editor, 'previous'),
    },
    'daily next': {
      label: 'Open the next daily note',
      phrases: 'tomorrow, later journal entry, day after, next day',
      run: (editor) => nearest(editor, 'next'),
    },
  },
}
