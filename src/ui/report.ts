import { bindings, plugins } from '../core/commands'
import { settings, touch } from '../core/config'
import { problems, type Problem } from '../core/problems'
import type { Note } from '../notebook/notebook'
import { count } from './importNotes'
import { $, actions, modal, notify, submit } from './ui'
import './styles/report.css'

// The commit of this build and its date. See vite.config.ts.
declare const __VERSION__: string

/** What the notebook adds. Only sizes and states, never names or text. */
export type Notebook = { notes: Iterable<Note>; current: Note; sync: string }

const onOff = (on: boolean) => (on ? 'on' : 'off')
const matches = (query: string) => matchMedia(query).matches
const megabytes = (bytes = 0) => (bytes / 1e6).toFixed(bytes < 1e8 ? 1 : 0) + ' MB'
const time = (at: number) => new Date(at).toISOString().slice(0, 19).replace('T', ' ')

async function storage() {
  try {
    const { usage, quota } = await navigator.storage.estimate()
    const kept = await navigator.storage.persisted()
    return `${megabytes(usage)} of ${megabytes(quota)}, ${kept ? 'protected' : 'not protected'}`
  } catch {
    return 'unknown'
  }
}

async function facts(notebook?: Notebook) {
  const { theme, vim, layout, editorWidth, font, fontSize, alignment, wrap, lineNumbers } = settings
  const off = plugins.filter(({ id }) => !settings.plugins[id]).map(({ id }) => id)
  const keys = Object.entries(settings.keys).filter(([id, key]) => bindings[id] !== key)
  const list: [string, string][] = [
    ['Version', __VERSION__],
    [
      'Time',
      time(Date.now()) + ` UTC, open for ${count(Math.round(performance.now() / 60000), 'minute')}`,
    ],
    ['Browser', navigator.userAgent],
    ['Window', `${innerWidth} × ${innerHeight}, scale ${devicePixelRatio}, touch ${onOff(touch())}`],
    ['Theme', `${theme}, shown ${document.documentElement.dataset.theme}`],
    ['Vim', onOff(vim)],
    [
      'Layout',
      `${layout}, ${alignment}, width ${editorWidth}, font ${font}, size ${fontSize}, wrap ${onOff(wrap)}`,
    ],
    [
      'Shown',
      `line numbers ${lineNumbers}, files ${onOff(settings.sidebar)}, outline ${onOff(settings.outline)}, numbering ${onOff(settings.numbered)}`,
    ],
    ['Plugins off', off.join(', ') || 'none'],
    ['Settings', `${count(keys.length, 'own shortcut')}, ${count(settings.macros.length, 'macro')}`],
    ['Storage', await storage()],
    [
      'Connection',
      [
        navigator.onLine ? 'online' : 'offline',
        navigator.serviceWorker?.controller ? 'works offline' : 'needs the internet',
        matches('(display-mode: standalone)') ? 'installed' : 'in a browser tab',
      ].join(', '),
    ],
  ]
  if (!notebook) return [...list, ['Notebook', 'could not open']]
  const notes = [...notebook.notes]
  const { text } = notebook.current
  const total = notes.reduce((sum, note) => sum + note.text.length, 0)
  list.push(
    ['Notes', `${notes.length} with ${total} characters`],
    ['Open note', `${text.length} characters, ${text.split('\n').length} lines`],
    ['Sync', notebook.sync],
  )
  return list
}

const describe = ({ time: at, where, text, stack, count: times }: Problem) =>
  [
    `${time(at)}  ${where}${times > 1 ? `, ${times} times` : ''}`,
    ...[text, ...stack].filter(Boolean).map((line) => '  ' + line),
  ].join('\n')

async function collect(notebook?: Notebook) {
  const known = await facts(notebook)
  const latest = [...problems()].reverse().map(describe)
  return [
    ...known.map(([name, value]) => name + ': ' + value),
    '\nLatest errors',
    ...(latest.length ? latest : ['None']),
  ].join('\n')
}

/** Show the report, exactly as it will be copied. */
export function showReport(notebook?: Notebook) {
  modal(
    'Problem report',
    `<form id="report"><label>What happened?<textarea name="happened" rows="3" placeholder="What did you do, and what went wrong?"></textarea></label>
     <p>This is exactly what will be copied. Text and names from your notes, keys and chats are left out. Look it over before you send it.</p>
     <pre tabindex="0" aria-label="Report"></pre>
     ${actions('Copy report')}</form>`,
  )
  const form = $<HTMLFormElement>('#report')
  const field = form.querySelector('textarea')!
  const report = form.querySelector('pre')!
  let details = 'Collecting the rest …'
  const show = () => {
    report.textContent = 'What happened\n' + (field.value.trim() || '—') + '\n\n' + details
  }
  const collected = collect(notebook).then((text) => {
    details = text
    show()
  })
  field.oninput = show
  field.onkeydown = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) form.requestSubmit()
  }
  field.focus()
  show()
  submit(async () => {
    await collected
    try {
      await navigator.clipboard.writeText(report.textContent!)
    } catch {
      getSelection()!.selectAllChildren(report)
      throw new Error(
        'This browser does not allow copying here. The report is selected, so press Ctrl C.',
      )
    }
    notify('Problem report copied. Paste it into a message.')
  })
}
