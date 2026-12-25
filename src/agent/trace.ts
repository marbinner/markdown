import { openDatabase, traceChannel } from '../notebook/store'
import { picturesOf } from './images'
import { remarkTitle, type Entry } from './notebook'
import { isGoOn, plain, readEditorContext } from './context'
import { drawPictures } from './pictures'
import { requestHistory, type RequestEntry } from './requests'
import './trace.css'

function el(tag: string, text = '', cls = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = cls
  return node
}

const requestNames: Record<RequestEntry['purpose'], string> = {
  chat: 'Model request',
  compaction: 'Compaction request',
  photo: 'Photo to LaTeX request',
}
type Requests = ReturnType<typeof requestHistory>
const matchesRequest = new WeakMap<Element, (term: string) => boolean>()

function traceRow(event: Entry, number: number, requests: Requests) {
  const row = el('section')
  const head = el('header')
  const label = el('strong')
  head.append(el('span', String(number).padStart(3, '0')), label)
  row.append(head)
  function text(value: string) {
    if (value) row.append(el('pre', value))
  }
  function extra(title: string, value: unknown) {
    const details = document.createElement('details')
    details.append(
      el('summary', title),
      el('pre', typeof value === 'string' ? value : JSON.stringify(value, null, 2)),
    )
    row.append(details)
  }
  if (event.kind === 'request') {
    const request = requests.append(event)
    label.textContent = requestNames[event.purpose]
    const details = document.createElement('details')
    details.append(el('summary', 'Request body · ' + request.length + ' messages'))
    details.ontoggle = () => {
      details.querySelector('pre')?.remove()
      if (details.open) details.append(el('pre', JSON.stringify(request.body(), null, 2)))
    }
    matchesRequest.set(row, request.matches)
    row.append(details)
  } else if (event.kind === 'failedSummary') {
    label.textContent = 'Compaction interrupted'
    extra('Usage', event.usage)
  } else if (event.kind === 'change') {
    label.textContent = (event.before ? 'Edited ' : 'Created ') + event.path
    if (event.before) extra('Before', event.before.text)
    extra('After', event.after)
  } else if (event.kind === 'comment') {
    const { kind, quote, text: remark, replacement } = event.comment
    label.textContent = remarkTitle(event) + ' ' + event.path + ' · ' + kind
    text(remark)
    extra('Passage', quote)
    if (replacement !== undefined) extra('Suggested instead', replacement)
  } else if (event.kind === 'undo') {
    label.textContent = 'Undo'
    text(event.paths.join('\n'))
    if (event.comments) text('Removed comments: ' + event.comments)
    if (event.restored) text('Restored comments: ' + event.restored)
    if (event.kept) extra('Left as is because of later changes', event.kept.join('\n'))
  } else if (event.kind === 'summary') {
    label.textContent = 'Context summary · ' + event.count + ' messages'
    text(event.text)
    if (event.thinking) extra('Reasoning returned by the model', event.thinking)
    if (event.usage) extra('Usage', event.usage)
  } else if (event.kind === 'photo') {
    label.textContent = 'Photo to LaTeX · ' + event.path
    row.append(drawPictures(event.images))
    text(event.text)
    if (event.error) row.append(el('pre', event.error, 'trace-error'))
    if (event.usage.length) extra('Usage', event.usage)
  } else if (event.kind === 'voice') {
    label.textContent = 'Wrote down a voice message · ' + event.model
    text(event.text || 'Nobody says anything in it.')
    extra('Recording', event.path)
    if (event.usage.length) extra('Usage', event.usage)
  } else if (event.kind === 'filed') {
    label.textContent = 'Moved thoughts into ' + event.archive
    text(event.thoughts.join(', '))
  } else if (event.kind === 'sorted') {
    label.textContent = 'Sorted the stream of thought'
    text(event.paths.join('\n'))
  } else {
    const m = event.message
    if (m.timestamp) head.append(el('time', new Date(m.timestamp).toLocaleTimeString()))
    switch (m.role) {
      case 'system':
        label.textContent = 'System'
        extra('System prompt', plain(m))
        if (m.toolsAdded) extra('Tool definitions', m.toolsAdded)
        break
      case 'user':
        label.textContent = isGoOn(m) ? 'Editor' : 'You'
        if (typeof m.content === 'string') text(m.content)
        else
          for (const b of m.content)
            if (b.type === 'text') {
              const context = b === m.content[0] && readEditorContext(b.text)
              if (context) extra('Editor context', context)
              else text(b.text)
            }
        row.append(drawPictures(picturesOf(m).map(({ thumb }) => thumb)))
        break
      case 'assistant':
        label.textContent = 'Agent'
        head.append(el('span', m.model, 'trace-model'))
        for (const b of m.content) {
          if (b.type === 'thinking' && !b.redacted && b.thinking)
            extra('Reasoning returned by the model', b.thinking)
          if (b.type === 'text') text(b.text)
          if (b.type === 'toolCall') {
            row.append(el('b', b.name + ' · ' + b.id))
            text(JSON.stringify(b.arguments, null, 2))
          }
        }
        if (m.errorMessage) row.append(el('pre', m.errorMessage, 'trace-error'))
        extra('Response details', {
          model: m.model,
          responseModel: m.responseModel,
          responseId: m.responseId,
          stopReason: m.stopReason,
          durationMs: m.durationMs,
          usage: m.usage,
        })
        break
      case 'toolResult':
        label.textContent = (m.isError ? 'Error · ' : 'Result · ') + m.toolName
        if (m.isError) label.className = 'trace-error'
        row.append(el('b', m.toolCallId))
        text(plain(m))
        break
    }
  }
  return row
}

// This window only reads chat events. It never starts the editor or agent.
export async function showTrace() {
  document.title = 'Agent trace'
  const db = await openDatabase()
  const root = el('div')
  root.id = 'trace'
  const head = el('header'),
    status = el('span'),
    count = el('span')
  const search = document.createElement('input')
  search.type = 'search'
  search.placeholder = 'Search trace…'
  search.setAttribute('aria-label', 'Search trace')
  head.append(el('strong', 'Agent trace'), count, status, search)
  const log = el('div', '', 'trace-log')
  root.append(head, log)
  document.body.append(root)
  let last = 0
  let requests = requestHistory()
  function filter() {
    const q = search.value.toLowerCase().trim()
    let found = 0
    for (const row of log.children) {
      const entry = row as HTMLElement
      entry.hidden =
        !!q && !entry.textContent?.toLowerCase().includes(q) && !matchesRequest.get(entry)?.(q)
      if (!entry.hidden) found++
    }
    count.textContent = q ? found + ' / ' + log.childElementCount : String(found)
  }
  search.oninput = filter
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault()
      search.focus()
      search.select()
    } else if (e.key === 'Escape' && !search.value) window.close()
  })
  async function read(clear = false) {
    if (clear) {
      log.replaceChildren()
      last = 0
      requests = requestHistory()
    }
    const tx = db.transaction('chat')
    const range = IDBKeyRange.lowerBound(last, true)
    const [events, cursor] = await Promise.all([
      tx.store.getAll(range),
      tx.store.openKeyCursor(range, 'prev'),
    ])
    const follow = !search.value && log.scrollHeight - log.scrollTop - log.clientHeight < 80
    for (const event of events) log.append(traceRow(event, log.childElementCount + 1, requests))
    if (cursor) last = cursor.key
    if (search.value) filter()
    else count.textContent = String(log.childElementCount)
    if (follow) log.scrollTop = log.scrollHeight
  }
  let reading = read()
  function refresh(clear = false) {
    reading = reading
      .then(() => read(clear))
      .catch(() => {
        status.textContent = 'Reload to retry'
      })
  }
  if (traceChannel) {
    traceChannel.onmessage = (e) => {
      if (e.data === 'append' || e.data === 'clear') refresh(e.data === 'clear')
      else if (typeof e.data?.activity === 'string') status.textContent = e.data.activity
    }
    traceChannel.postMessage('ready')
  } else window.setInterval(() => refresh(true), 1500)
  db.onversionchange = () => {
    db.close()
    location.reload()
  }
  await reading
}
