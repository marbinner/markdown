import type { Message, UserMessage } from '@earendil-works/pi-ai'
import { $, icon, notify, message } from '../ui'
import { settings } from '../config'
import { renderer } from '../render'
import { traceChannel, type Store } from '../store'
import { undoRun, type Entry, type Notebook } from './notebook'
import { plain } from './context'
import { createRun } from './runtime'
import { credentials, type RepoKey } from './access'
import { slashMenu } from './slash'
import './chat.css'

type Host = Notebook & {
  store: Store
  context: () => { path: string; line: number; selection?: string; lines?: string }
  focusEditor: () => void
  trace: () => void
  repositoryKey: () => RepoKey | undefined
}

function element(tag: string, text = '', cls = '') {
  const el = document.createElement(tag)
  el.className = cls
  el.textContent = text
  return el
}

function detail(label: string, text: string) {
  const el = document.createElement('details')
  const summary = element('summary')
  summary.append(icon('ChevronUp'), element('span', label))
  el.append(summary)
  const refresh = () => {
    el.querySelector('pre')?.remove()
    if (el.open) el.append(element('pre', text))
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

function prompt(text: string, context: ReturnType<Host['context']>): UserMessage {
  return {
    role: 'user',
    timestamp: Date.now(),
    content: [
      { type: 'text', text: 'Editor context: ' + JSON.stringify(context) },
      { type: 'text', text },
    ],
  }
}

function promptText(m: Message) {
  const last = typeof m.content === 'string' ? undefined : m.content.at(-1)
  return last?.type === 'text' ? last.text : plain(m)
}

export async function createChat(host: Host) {
  const { store } = host
  const log = await store.db.getAll('chat')
  const keys = await credentials(store, host.repositoryKey)
  let activity = '',
    shown = 80
  let run: ReturnType<typeof createRun> | undefined
  let render = renderer(settings.macros.join('\n'))
  const root = element('section')
  root.id = 'chat'
  root.setAttribute('role', 'complementary')
  root.setAttribute('aria-label', 'Notebook agent')
  root.innerHTML = `
    <div class="chat-bar">
      <span id="chat-title">Agent</span>
      <span id="chat-state" role="status"></span>
      <button id="chat-close" title="Close agent · Esc" aria-label="Close agent"></button>
    </div>
    <div id="chat-search" hidden><input type="search" aria-label="Search chat" placeholder="Search chat…" autocomplete="off"><button aria-label="Close search">Esc</button></div>
    <div id="chat-history" tabindex="0" aria-label="Conversation">
      <div id="chat-log"></div>
      <div id="chat-stream"></div>
      <div id="chat-queue"></div>
    </div>
    <div id="chat-alert" role="status"></div>
    <form id="chat-key">
      <input name="password" aria-label="OpenRouter API key" type="password" placeholder="OpenRouter API key" autocomplete="off" required>
      <div>
        <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">Get key ↗</a>
        <button id="chat-save-key" type="submit" title="Remember on this browser">Save key</button>
        <button type="submit" id="chat-once" title="Forget on reload">Use once</button>
      </div>
      <small>Save only on trusted devices. Note content goes to the model. Edits sync automatically.</small>
    </form>
    <div id="chat-compose">
      <div id="chat-note"></div>
      <div class="chat-entry">
        <textarea rows="1" aria-label="Message agent" placeholder="Ask or edit…" spellcheck="true"></textarea>
        <button id="chat-stop" hidden title="Stop · Ctrl C" aria-label="Stop agent"></button>
        <button id="chat-send" title="Send · Enter" aria-label="Send message"></button>
      </div>
    </div>`
  const get = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>(id)!
  const list = get('#chat-history'),
    transcript = get('#chat-log'),
    stream = get('#chat-stream')
  const field = get<HTMLTextAreaElement>('textarea'),
    keyForm = get<HTMLFormElement>('#chat-key')
  const password = get<HTMLInputElement>('[name=password]')
  const alert = get('#chat-alert'),
    stop = get('#chat-stop'),
    send = get<HTMLButtonElement>('#chat-send')
  const statusButton = $('#agent-status')
  function bottom() {
    list.scrollTop = list.scrollHeight
  }
  function following() {
    return list.scrollHeight - list.scrollTop - list.clientHeight < 90
  }
  function info(text = '') {
    alert.textContent = text
  }
  function note() {
    if (!root.isConnected) return
    const { lines } = host.context()
    get('#chat-note').textContent = lines ? 'selection · ' + lines : ''
  }
  function status(state: string) {
    activity = state
    traceChannel?.postMessage({ activity })
    statusButton.textContent = state ? 'Agent · ' + state : ''
    statusButton.hidden = !state || root.isConnected
    get('#chat-state').textContent = state
    stop.hidden = !state
    field.placeholder = state ? 'Add an instruction…' : 'Ask or edit…'
  }

  const calls = new Map<string, ReturnType<typeof detail>>()
  const searchBox = get('#chat-search')
  const search = get<HTMLInputElement>('#chat-search input')
  function drawEntry(entry: Entry) {
    if (entry.kind === 'summary') return detail('Earlier context summarized', entry.text)
    if (entry.kind === 'change') return
    if (entry.kind === 'undo')
      return element('div', 'Undid changes to ' + entry.paths.join(', '), 'chat-event')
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
  function append(entry: Entry) {
    const row = drawEntry(entry)
    if (row) transcript.append(row)
  }
  function draw() {
    calls.clear()
    transcript.replaceChildren()
    const query = search.value.trim().toLowerCase()
    const entries = query
      ? log.filter((e) => {
          if (e.kind === 'message') {
            const m = e.message
            const text =
              m.role === 'assistant'
                ? plain(m) + ' ' + JSON.stringify(m.content.filter((b) => b.type === 'toolCall'))
                : m.role === 'user'
                  ? promptText(m)
                  : plain(m)
            return text.toLowerCase().includes(query)
          }
          return (e.kind === 'summary' ? e.text : e.kind === 'undo' ? e.paths.join(' ') : e.path)
            .toLowerCase()
            .includes(query)
        })
      : log
    if (query && !entries.length) transcript.append(element('p', 'No matches.'))
    if (entries.length > shown) {
      const older = element('button', 'Load earlier messages')
      older.onclick = () => {
        const h = list.scrollHeight
        shown += 80
        draw()
        list.scrollTop += list.scrollHeight - h
      }
      transcript.append(older)
    }
    for (const entry of entries.slice(-shown)) append(entry)
  }
  function toggleSearch(enabled: boolean) {
    searchBox.hidden = !enabled
    if (enabled) {
      search.focus()
      search.select()
    } else {
      search.value = ''
      draw()
      bottom()
      field.focus()
    }
  }
  get('#chat-search button').onclick = () => toggleSearch(false)
  search.oninput = () => {
    draw()
    bottom()
  }
  traceChannel?.addEventListener('message', (e) => {
    if (e.data === 'ready') traceChannel?.postMessage({ activity })
  })
  function recorded(e: Entry) {
    traceChannel?.postMessage('append')
    const follow = following()
    log.push(e)
    if (log.length === 1 || search.value) draw()
    else append(e)
    if (follow) bottom()
  }
  async function record(e: Entry) {
    await store.db.add('chat', e)
    recorded(e)
  }
  const book: Notebook = {
    notes: host.notes,
    async commit(entry, ...notes) {
      await host.commit(entry, ...notes)
      recorded(entry)
      if (root.isConnected) note()
    },
  }
  function queue() {
    get('#chat-queue').textContent =
      run
        ?.pending()
        .map((m) => 'Queued · ' + promptText(m))
        .join('\n') ?? ''
  }
  function update(m?: Message) {
    const follow = following()
    stream.textContent = m ? plain(m) : ''
    queue()
    if (follow) bottom()
  }
  function access(show: boolean) {
    keyForm.hidden = !show
    password.value = ''
    if (show) password.focus()
    else field.focus()
  }
  function refreshAccess() {
    if (!root.isConnected && host.repositoryKey()) return
    void keys.refresh(() => {
      if (!root.isConnected || password.value) return
      const focused = root.contains(document.activeElement)
      keyForm.hidden = !!keys.current()
      if (focused && document.activeElement === password && keyForm.hidden) field.focus()
      if (keys.error) info(keys.error)
    })
  }
  function key() {
    if (store.agentBusy) return info('Stop the agent before changing keys.')
    if (!keyForm.hidden && keys.current()) return access(false)
    access(true)
  }
  get<HTMLButtonElement>('#chat-save-key').disabled = !crypto.subtle
  keyForm.onsubmit = async (e) => {
    e.preventDefault()
    if (store.agentBusy) return
    const value = password.value.trim()
    if (!value.startsWith('sk-or-') || /\s/.test(value))
      return info('Use an OpenRouter API key starting with sk-or-.')
    store.agentBusy = true
    try {
      await keys.set(value, !!crypto.subtle && e.submitter?.id !== 'chat-once')
      info()
      access(false)
    } catch {
      info('Could not save the key. Try Use once.')
    } finally {
      store.agentBusy = false
    }
  }
  const help =
    '/ · commands     Ctrl F · search     Ctrl Shift Enter · trace     Esc · hide chat     Ctrl C · stop'
  get('#chat-close').append(icon('X'))
  get('#chat-close').onclick = close
  function resize() {
    field.style.height = 'auto'
    field.style.height = field.scrollHeight + 'px'
    send.disabled = !field.value.trim()
  }
  field.oninput = resize
  const hideCommands = slashMenu(field, () => void submit())
  function reset() {
    hideCommands()
    field.value = ''
    resize()
    field.focus()
  }
  async function submit() {
    const text = field.value.trim()
    if (!text) return
    if (!searchBox.hidden) toggleSearch(false)
    if (/sk-or-v1-[a-z0-9]{10,}/i.test(text))
      return info('Remove the API key from your message. Use /key to enter it privately.')
    info()
    if (text === '/trace') {
      reset()
      host.trace()
      return
    }
    if (text === '/search') {
      reset()
      toggleSearch(true)
      return
    }
    if (text.startsWith('/') && text !== '/stop' && store.agentBusy)
      return info('Stop this run before using a command.')
    if (text === '/stop') {
      reset()
      run?.stop()
      return
    }
    if (text === '/help') {
      reset()
      info(help)
      return
    }
    if (text === '/key') {
      refreshAccess()
      reset()
      key()
      return
    }
    if (text === '/forget') {
      store.agentBusy = true
      try {
        await keys.set('', false)
        reset()
        access(true)
        info('Browser key removed.')
        refreshAccess()
      } catch {
        info('Could not remove the saved key.')
      } finally {
        store.agentBusy = false
      }
      return
    }
    if (text === '/clear') {
      reset()
      info('Type /clear yes to erase this notebook’s chat and undo history from this browser.')
      return
    }
    if (text.startsWith('/') && !['/undo', '/clear yes', '/compact'].includes(text)) return info(help)
    const local = text === '/undo' || text === '/clear yes'
    const apiKey = keys.current()
    if (!local && !apiKey && !run) {
      refreshAccess()
      return access(true)
    }
    const input = prompt(text, host.context())
    if (store.agentBusy) {
      if (!run) return
      run.steer(input)
      reset()
      queue()
      bottom()
      return
    }
    reset()
    store.agentBusy = true
    try {
      if (text === '/clear yes') {
        await store.db.clear('chat')
        traceChannel?.postMessage('clear')
        log.length = 0
        draw()
        return
      }
      if (text === '/undo') {
        const { entry, changes } = undoRun(log, host.notes)
        await book.commit(entry, ...changes)
        bottom()
        return
      }
      status('Thinking')
      run = createRun({ book, log, apiKey, modelId: settings.agent.model, record, status, update })
      if (text === '/compact') await run.compact()
      else await run.send(input)
      const pending = run.pending()
      if (pending.length) {
        field.value = [...pending.map(promptText), field.value].filter(Boolean).join('\n')
        resize()
      }
      if (!root.isConnected)
        notify('Agent · ' + (activity === 'Stopping' ? 'Stopped' : 'Open chat to see the result'))
    } catch (e) {
      info(activity === 'Stopping' ? 'Stopped.' : message(e).replaceAll(apiKey || '\0', '[redacted]'))
      if (!root.isConnected) notify('Agent stopped. Open chat for details.')
    } finally {
      store.agentBusy = false
      run = undefined
      status('')
      update()
    }
  }
  stop.append(icon('Square'))
  stop.onclick = () => {
    status('Stopping')
    run?.stop()
  }
  send.append(icon('ArrowUp'))
  send.onclick = () => void submit()
  field.onkeydown = (e) => {
    if (!e.defaultPrevented && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      void submit()
    }
  }
  root.onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault()
      toggleSearch(true)
      return
    }
    if (e.key === 'Escape' && !e.isComposing) {
      e.preventDefault()
      if (!searchBox.hidden) toggleSearch(false)
      else if (!keyForm.hidden && keys.current()) access(false)
      else close()
      return
    }
    if (
      run &&
      e.ctrlKey &&
      e.key.toLowerCase() === 'c' &&
      !window.getSelection()?.toString() &&
      field.selectionStart === field.selectionEnd
    ) {
      e.preventDefault()
      stop.click()
    }
  }

  function close() {
    password.value = ''
    hideCommands()
    root.remove()
    status(activity)
    host.focusEditor()
  }
  function open() {
    if (root.isConnected) {
      refreshAccess()
      if (keyForm.hidden) field.focus()
      else password.focus()
      return
    }
    $('#source').append(root)
    get('#chat-title').title = settings.agent.model + ' · /help'
    status(activity)
    render = renderer(settings.macros.join('\n'))
    note()
    searchBox.hidden = true
    search.value = ''
    draw()
    resize()
    access(!keys.current())
    if (keys.error) info(keys.error)
    refreshAccess()
    bottom()
  }
  return { open, note, refreshAccess }
}
