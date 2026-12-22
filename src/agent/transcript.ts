import type { Message } from '@earendil-works/pi-ai'
import { icon } from '../ui/icons'
import { settings } from '../core/config'
import { renderer } from '../render/render'
import { traceChannel } from '../notebook/store'
import { plain, reasoning } from './context'
import { createProgress } from './progress'
import type { Entry } from './notebook'

function element(tag: string, text = '', cls = '') {
  const el = document.createElement(tag)
  el.className = cls
  el.textContent = text
  return el
}

function detail(label: string, text: string, expanded = false) {
  const el = document.createElement('details')
  const summary = element('summary')
  summary.append(icon('ChevronUp'), element('span', label))
  el.append(summary)
  const refresh = () => {
    el.querySelector('pre')?.remove()
    if (el.open) el.append(element('pre', text))
  }
  if (expanded) {
    el.open = true
    refresh()
  }
  el.ontoggle = refresh
  return Object.assign(el, {
    result(value: string, failed: boolean) {
      if (failed) {
        summary.querySelector('span')!.textContent = 'Failed · ' + label
        el.className = 'error'
      }
      text += '\n\n' + value
      refresh()
    },
  })
}

export function promptText(m: Message) {
  const last = typeof m.content === 'string' ? undefined : m.content.at(-1)
  return last?.type === 'text' ? last.text : plain(m)
}

type ChatEntry = Extract<Entry, { kind: 'message' | 'summary' | 'undo' }>
function inChat(entry: Entry): entry is ChatEntry {
  return (
    entry.kind === 'summary' ||
    entry.kind === 'undo' ||
    (entry.kind === 'message' && entry.message.role !== 'system')
  )
}

export function createTranscript(root: HTMLElement, log: Entry[]) {
  const get = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>(id)!
  const field = get<HTMLTextAreaElement>('textarea')
  const list = get('#chat-history'),
    transcript = get('#chat-log'),
    stream = get('#chat-stream')
  const queue = get('#chat-queue')
  let shown = 80
  let hasEarlier = false
  let macros = settings.macros.join('\n')
  let render = renderer(macros)
  let saved: number | undefined
  let beforeSearch: number | undefined
  // An undefined position follows the latest reply. Otherwise keep the
  // reader's place, even while the sidebar is detached from the document.
  function position() {
    if (!root.isConnected) return saved
    const remaining = list.scrollHeight - list.clientHeight - list.scrollTop
    return remaining < 24 ? undefined : list.scrollTop
  }
  function restore(top: number | undefined) {
    if (root.isConnected) list.scrollTop = top ?? list.scrollHeight
  }
  function bottom() {
    restore(undefined)
  }
  const progress = createProgress(root, (change) => {
    const top = position()
    change()
    restore(top)
  })
  const calls = new Map<string, ReturnType<typeof detail>>()
  const searchBox = get('#chat-search')
  const search = get<HTMLInputElement>('#chat-search input')
  function thought(text: string, expanded: boolean, count?: number) {
    const query = search.value.trim().toLowerCase()
    const label = count ? 'Reasoning · ' + count.toLocaleString() + ' tokens' : 'Reasoning'
    const row = detail(label, text, expanded || (!!query && text.toLowerCase().includes(query)))
    row.className = 'chat-reasoning'
    return row
  }
  function drawEntry(entry: ChatEntry, expanded: boolean) {
    if (entry.kind === 'summary') {
      const summary = detail('Earlier context summarized', entry.text)
      if (!entry.thinking) return summary
      const row = element('div')
      row.append(thought(entry.thinking, expanded, entry.usage?.reasoning), summary)
      return row
    }
    if (entry.kind === 'undo') {
      const row = element('div', 'Undid changes to ' + entry.paths.join(', '), 'chat-event')
      if (entry.kept)
        row.append(element('div', 'Left as is because of later changes: ' + entry.kept.join(', ')))
      return row
    }
    const m = entry.message
    if (m.role === 'user') return element('div', promptText(m), 'chat-user')
    if (m.role === 'toolResult') {
      const call = calls.get(m.toolCallId)
      if (call) {
        call.result(plain(m), m.isError)
        calls.delete(m.toolCallId)
        return
      }
      const row = detail((m.isError ? 'Failed · ' : '') + m.toolName + ' result', plain(m))
      if (m.isError) row.className = 'error'
      return row
    }
    if (m.role !== 'assistant') return
    const row = element('div', '', 'chat-reply')
    const thinking = reasoning(m)
    if (thinking) row.append(thought(thinking, expanded, m.usage?.reasoning))
    const text = plain(m)
    if (text) {
      const article = document.createElement('article')
      try {
        article.innerHTML = render(text)
          .map((block) => block.html)
          .join('')
      } catch {
        article.textContent = text
      }
      row.append(article)
    }
    for (const block of m.content)
      if (block.type === 'toolCall') {
        const path = block.arguments.path
        const call = detail(
          block.name + (typeof path === 'string' ? '  ' + path : ''),
          JSON.stringify(block.arguments, null, 2),
        )
        calls.set(block.id, call)
        row.append(call)
      }
    if (m.errorMessage || m.stopReason === 'aborted')
      row.append(element('div', m.stopReason === 'aborted' ? 'Stopped.' : m.errorMessage, 'error'))
    else if (m.stopReason === 'length')
      row.append(element('div', 'Response limit reached. Send a message to continue.', 'chat-event'))
    return row
  }
  function append(entry: ChatEntry, expanded = false) {
    const row = drawEntry(entry, expanded)
    if (row) transcript.append(row)
  }
  function loadEarlier() {
    const fromBottom = list.scrollHeight - list.scrollTop
    shown += 80
    draw()
    list.scrollTop = list.scrollHeight - fromBottom
  }
  function draw() {
    calls.clear()
    transcript.replaceChildren()
    const query = search.value.trim().toLowerCase()
    const visible = log.filter(inChat)
    const entries = query
      ? visible.filter((e) => {
          if (e.kind === 'message') {
            const m = e.message
            const text =
              m.role === 'assistant'
                ? plain(m) +
                  ' ' +
                  reasoning(m) +
                  ' ' +
                  JSON.stringify(m.content.filter((b) => b.type === 'toolCall'))
                : m.role === 'user'
                  ? promptText(m)
                  : plain(m)
            return text.toLowerCase().includes(query)
          }
          return (e.kind === 'summary' ? e.text + ' ' + (e.thinking ?? '') : e.paths.join(' '))
            .toLowerCase()
            .includes(query)
        })
      : visible
    if (query && !entries.length) transcript.append(element('p', 'No matches.'))
    hasEarlier = entries.length > shown
    if (hasEarlier) {
      const older = element('button', 'Load earlier messages')
      older.onclick = loadEarlier
      transcript.append(older)
    }
    for (const entry of entries.slice(-shown)) append(entry)
  }
  function toggleSearch(enabled: boolean) {
    if (enabled && searchBox.hidden) beforeSearch = position()
    searchBox.hidden = !enabled
    if (enabled) {
      search.focus()
      search.select()
    } else {
      search.value = ''
      draw()
      restore(beforeSearch)
      field.focus()
    }
  }
  get('#chat-search button').onclick = () => toggleSearch(false)
  search.oninput = () => {
    draw()
    bottom()
  }
  function recorded(entry: Entry) {
    traceChannel?.postMessage('append')
    log.push(entry)
    if (!inChat(entry)) return
    const top = position()
    const assistant = entry.kind === 'message' && entry.message.role === 'assistant'
    if (assistant) stream.textContent = ''
    const expanded = (assistant || entry.kind === 'summary') && progress.finish()
    if (search.value) draw()
    else {
      if (hasEarlier) shown++
      append(entry, expanded)
    }
    restore(top)
  }
  function showQueue(pending: Message[]) {
    queue.textContent = pending.map((m) => 'Queued · ' + promptText(m)).join('\n')
  }
  function update(message: Message | undefined, pending: Message[] = []) {
    const top = position()
    stream.textContent = message ? plain(message) : ''
    showQueue(pending)
    restore(top)
  }
  function configure() {
    const next = settings.macros.join('\n')
    if (next === macros) return
    const top = position()
    macros = next
    render = renderer(macros)
    draw()
    restore(top)
  }
  draw()
  return {
    progress,
    redraw() {
      draw()
      bottom()
    },
    recorded,
    update,
    bottom,
    scroll(pages: number) {
      if (pages < 0 && list.scrollTop <= 1 && hasEarlier) loadEarlier()
      list.scrollTop += pages * list.clientHeight
    },
    configure,
    toggleSearch,
    searchBox,
    queue(pending: Message[]) {
      showQueue(pending)
      bottom()
    },
    clear() {
      log.length = 0
      shown = 80
      saved = beforeSearch = undefined
      search.value = ''
      if (searchBox.contains(document.activeElement)) field.focus()
      searchBox.hidden = true
      progress.finish()
      stream.replaceChildren()
      queue.replaceChildren()
      draw()
    },
    close() {
      if (!searchBox.hidden) toggleSearch(false)
      saved = position()
    },
    open() {
      configure()
      restore(saved)
    },
  }
}
