import type { Message } from '@earendil-works/pi-ai'
import { icon } from '../ui/icons'
import { $, notify, message } from '../ui/ui'
import { settings, touch } from '../core/config'
import { logProblem } from '../core/problems'
import { showGuide } from '../ui/guide'
import { editorTools } from './editorTools'
import { showContext } from './snapshot'
import { editorPrompt, imagesWait, promptText } from './context'
import type { EditorPosition, EditorSnapshot } from '../core/editorContext'
import { editorEvents } from '../core/events'
import type { preview } from '../editor/preview'
import { attachments } from './attachments'
import { createTranscript } from './transcript'
import { traceChannel, type Store } from '../notebook/store'
import { undoRun, type Entry, type Notebook } from './notebook'
import { changedLines } from './changeCard'
import { changedLine } from './diff'
import { picturesOf, withoutImages, type Picture } from './images'
import { imageModel, modelLimits } from './models'
import { readPhotos, writeText, type PhotoJob } from './photoText'
import { shrinkPictures } from './pictures'
import { callsOf } from './usage'
import { fillPrompt, savedPrompts } from './prompts'
import { follow } from './follow'
import { explain } from './errors'
import { questionBox, type Question } from './question'
import type { createRun } from './runtime'
import { credentials, type RepoKey } from './access'
import { slashMenu } from './slash'
import { chatPanels, panelNames, type Panel } from './panels'
import { checkRemark, proofPrompt } from './checkProof'
import { agentComments, openRemark } from './comments'
import { requestHistory, type RequestEntry } from './requests'
import './chat.css'

// Leave a little overlap between pages so readers can keep their place.
const scrollPages: Record<string, number> = {
  PageUp: -0.9,
  PageDown: 0.9,
  'ctrl u': -0.5,
  'ctrl d': 0.5,
}
const help = [
  ['/', 'All commands'],
  ['/guide', 'Editor guide'],
  ['Ctrl F', 'Search chat'],
  ['Page Up / Down', 'Scroll'],
  ['Ctrl U / D', 'Scroll half a page'],
  ['Ctrl Shift Enter', 'Full trace'],
  ['Esc', 'Back to the note'],
  ['Ctrl K', 'Hide chat'],
  ['Ctrl C', 'Stop'],
]

export type Host = Notebook & {
  store: Store
  applySettings: Parameters<typeof editorTools>[0]
  clearActivity: () => void
  position: () => EditorPosition
  context: () => EditorSnapshot
  /** All selected text. The one in `context` is cut to a modest size. */
  selection: () => string
  focusEditor: () => void
  openNote: (path: string, line?: number) => void
  references: ReturnType<typeof preview>['references']
  trace: () => void
  repositoryKey: () => RepoKey | undefined
}

/** How to open chat: with a panel, with text for the message box, or with a command to run. */
export type Opening = { panel?: Panel; draft?: string; command?: string }

export async function createChat(host: Host) {
  const { store } = host
  const editor = editorTools(host.applySettings, ask, () => checking)
  const log = await store.db.getAll('chat')
  const keys = await credentials(store, host.repositoryKey)
  let activity = ''
  let run: ReturnType<typeof createRun> | undefined
  /** What stops the photos that are being read. */
  let reading: AbortController | undefined
  const root = document.createElement('section')
  root.id = 'chat'
  root.setAttribute('role', 'complementary')
  root.setAttribute('aria-label', 'Notebook agent')
  root.innerHTML = `
    <div id="chat-main"><div class="chat-bar">
      <span id="chat-title">Agent</span>
      <button id="chat-usage" aria-label="Chat usage"><span></span><span> · </span><span></span></button>
      <button id="chat-instructions" title="Agent instructions · /instructions" aria-label="Agent instructions"></button>
      <button id="chat-close" title="Close agent · Ctrl K" aria-label="Close agent"></button>
    </div>
    <div id="chat-search" hidden><input type="search" aria-label="Search chat" placeholder="Search chat…" autocomplete="off"><button aria-label="Close search">${touch() ? 'Close' : 'Esc'}</button></div>
    <div id="chat-history" role="region" tabindex="0" aria-label="Conversation" aria-keyshortcuts="PageUp PageDown Control+U Control+D Meta+U Meta+D">
      <div id="chat-log"></div>
      <div id="chat-stream"></div>
      <div id="chat-queue"></div>
    </div>
    <div id="chat-said" class="sr-only" role="status"></div>
    <div id="chat-alert" role="status"></div>
    <div id="chat-clear" hidden>
      Clear chat and agent undo history in this browser? Your notes stay unchanged.
      <div><button id="cancel-clear">Cancel</button><button id="confirm-clear" class="danger">Clear chat</button></div>
    </div>
    <div id="chat-question" role="group" aria-label="The agent needs your OK" hidden>
      <p></p><p></p>
      <div><button type="button">Don’t allow</button><button type="button" class="allow">Allow</button></div>
    </div>
    <form id="chat-key">
      <p>The agent reads and edits your notes through OpenRouter. It needs your own API key.</p>
      <input name="password" aria-label="OpenRouter API key" type="password" placeholder="OpenRouter API key" autocomplete="off" required>
      <div>
        <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">Get key ↗</a>
        <button id="chat-save-key" type="submit" title="Remember on this browser">Save key</button>
        <button type="submit" id="chat-once" title="Forget on reload">Use once</button>
      </div>
      <small>Save it only on a device you trust. A message shares the text near your cursor, your selection and recent changes, including deleted text. Type /context to see it. Images that you add are shared, too, without their location data.</small>
    </form>
    <div id="chat-progress-body" role="region" aria-label="Agent activity" tabindex="0" hidden></div>
    <button id="chat-progress" hidden aria-expanded="false" aria-controls="chat-progress-body">
      <span class="chat-dots" aria-hidden="true"><i></i><i></i><i></i></span>
      <span id="chat-state" role="status"></span><span id="chat-elapsed" aria-hidden="true"></span>
    </button>
    <div id="chat-compose">
      <div id="chat-note"></div>
      <div id="chat-images" hidden></div>
      <div class="chat-entry">
        <button id="chat-attach" title="Add images" aria-label="Add images"></button>
        <textarea rows="1" aria-label="Message agent" placeholder="Ask or edit…" spellcheck="true"></textarea>
        <button id="chat-stop" hidden title="Stop · Ctrl C" aria-label="Stop agent"></button>
        <button id="chat-send" title="Send · Enter" aria-label="Send message"></button>
      </div>
    </div></div>`
  const get = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>(id)!
  const field = get<HTMLTextAreaElement>('textarea'),
    keyForm = get<HTMLFormElement>('#chat-key')
  const password = get<HTMLInputElement>('[name=password]')
  const alert = get('#chat-alert'),
    clearPrompt = get('#chat-clear'),
    stop = get('#chat-stop'),
    send = get<HTMLButtonElement>('#chat-send')
  const statusButton = $('#agent-status')
  const statusLabel = $('#agent-activity')
  const question = questionBox(root)
  const transcript = createTranscript(root, log, {
    openChange(change) {
      if (change.kind === 'comment') return openRemark(host, change)
      const text = host.notes.get(change.path)?.text ?? ''
      host.openNote(change.path, changedLine(changedLines(change), change.after, text))
    },
    openLink: (href, about) => follow(host, href, about),
    references: host.references,
  })
  const { recorded, toggleSearch, searchBox, progress } = transcript
  const update = (message?: Message) => transcript.update(message, run?.pending())
  function info(text = '') {
    alert.textContent = text
  }
  editorEvents.subscribe((event) => {
    if (event.type === 'selection.changed' || event.type === 'note.opened') note(event)
  })
  function note({ lines }: EditorPosition) {
    if (!root.isConnected) return
    const label = lines ? 'selection · ' + lines : ''
    const el = get('#chat-note')
    if (el.textContent !== label) el.textContent = label
  }
  function status(state: string) {
    if (state && activity === 'Stopping') state = 'Stopping'
    activity = state
    traceChannel?.postMessage({ activity })
    statusLabel.textContent = state ? ' · ' + state : ''
    statusButton.title = state ? 'Open agent chat · ' + state : 'Open agent chat'
    statusButton.hidden = !state || root.isConnected
    progress.status(state)
    stop.hidden = !state
    field.placeholder = state && !reading ? 'Add an instruction…' : 'Ask or edit…'
  }

  // Hold the run until the person has seen a change that deserves a second look.
  async function ask(change: Question) {
    const state = activity
    let answer!: Promise<boolean>
    status('Waiting for you')
    transcript.keepPlace(() => (answer = question.ask(change)))
    if (!root.isConnected || panels.active) notify(change.title + ' Open chat to answer.')
    else if (document.activeElement === field && !field.value) question.focus()
    const allowed = await answer
    // Stop also answers the question, and has its own status by then.
    if (activity === 'Waiting for you') status(state)
    return allowed
  }

  const panels = chatPanels(root, host, log, ({ name }, forImages) => {
    configure()
    // The line above the images says it already.
    if (forImages && images.count) info()
    else if (forImages) info('Images now go to ' + name + '.')
    else info(`Now using ${name}. It answers your next message.`)
  })
  const images = attachments(root, {
    changed: resize,
    chooseModel: () => panels.show('image-model'),
    info,
  })
  let requests = requestHistory()
  for (const entry of log) if (entry.kind === 'request') requests.append(entry)
  let logChanged = false
  let generation = 0
  function clearConversation() {
    generation++
    logChanged = false
    clearPrompt.hidden = true
    info()
    editor.clear()
    host.clearActivity()
    transcript.clear()
    requests = requestHistory()
    panels.refresh()
  }
  traceChannel?.addEventListener('message', (e) => {
    if (e.data === 'clear') clearConversation()
    if (e.data === 'append') logChanged = true
    if (e.data === 'ready') traceChannel?.postMessage({ activity })
  })
  async function refreshLog() {
    if (!logChanged || store.failedEdit) return
    logChanged = false
    const version = generation
    const fresh = await store.db.getAll('chat')
    if (generation !== version) return
    log.length = 0
    requests = requestHistory()
    for (const entry of fresh) {
      log.push(entry)
      if (entry.kind === 'request') requests.append(entry)
    }
    transcript.redraw()
    panels.refresh()
  }
  async function capture(payload: unknown, purpose: RequestEntry['purpose'], key: string) {
    const entry = requests.capture(payload, purpose, key)
    await record(entry)
    requests.append(entry)
  }
  async function record(e: Entry) {
    await store.db.add('chat', e)
    recorded(e)
    if (e.kind === 'message' && picturesOf(e.message).length)
      void shrinkPictures(store).catch((error) => logProblem('Shrinking old images failed', error))
    if (callsOf(e).length) panels.refresh()
  }
  let checking = false
  const book: Notebook = {
    notes: host.notes,
    get comments() {
      return agentComments(store.comments, record)
    },
    get checking() {
      return checking
    },
    async commit(entry, ...notes) {
      try {
        await host.commit(entry, ...notes)
      } catch (error) {
        if (store.failedEdit !== entry) throw error
        recorded(entry)
        throw new Error(
          'You can see the changes, but they are not saved yet. Press Ctrl S to try again.',
        )
      }
      recorded(entry)
    },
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
  function showHelp() {
    const list = document.createElement('dl')
    // The rest needs a keyboard.
    for (const [keys, text] of touch() ? help.slice(0, 2) : help) {
      const key = document.createElement('dt')
      const about = document.createElement('dd')
      key.append(document.createElement('kbd'))
      key.firstElementChild!.textContent = keys
      about.textContent = text
      list.append(key, about)
    }
    alert.replaceChildren(list)
  }
  get('#chat-close').append(icon('X'))
  get('#chat-close').onclick = close
  function resize() {
    field.style.height = 'auto'
    field.style.height = field.scrollHeight + 'px'
    send.disabled = !field.value.trim() && !images.count
  }
  field.oninput = () => {
    clearPrompt.hidden = true
    // Someone has deleted the command instead of sending it.
    if (!field.value) [field.value, draft] = [draft, '']
    resize()
  }
  get('#cancel-clear').onclick = () => {
    clearPrompt.hidden = true
    field.focus()
  }
  get('#confirm-clear').onclick = () => {
    field.value = '/clear yes'
    void submit()
  }
  const hideCommands = slashMenu(
    field,
    () => void submit(),
    () => savedPrompts(host.notes),
    (prompt) => {
      const { text, caret, missing } = fillPrompt(prompt.text, withoutImages(host.selection()))
      field.value = text
      field.setSelectionRange(caret, caret)
      info(missing ? 'No text is selected. Type or paste it here, or select it in the note first.' : '')
    },
  )
  // What was in the message box before a command came from the note.
  let draft = ''
  function runCommand(command: string) {
    if (store.agentBusy) return info('Wait until the agent is done, or stop it first.')
    // A command that still waits for the key gives way to this one.
    if (checkRemark(field.value) === undefined) draft = field.value
    field.value = command
    void submit()
  }
  function reset() {
    hideCommands()
    field.value = draft
    draft = ''
    resize()
    field.focus()
  }
  /** Put back what was not sent, above anything that was typed since. */
  function restore(texts: string[], pictures: Picture[]) {
    field.value = [...texts, field.value].filter(Boolean).join('\n')
    images.put(pictures)
  }
  let waiting = false
  /** Send as soon as the images are small enough and someone can read them. */
  async function sendImages() {
    if (waiting) return
    waiting = true
    const preparing = 'Preparing…'
    info(preparing)
    const { value } = field
    const { count } = images
    await images.settled()
    waiting = false
    if (field.value === value && images.count === count) return submit()
    // If an image could not be read, it says so.
    if (alert.textContent === preparing) info('The message changed, so it is not sent yet.')
  }
  async function submit(locked = false): Promise<void> {
    const text = field.value.trim()
    if (!text && !images.count) return
    if (!searchBox.hidden) toggleSearch(false)
    if (/sk-or-v1-[a-z0-9]{10,}/i.test(text))
      return info('Remove the API key from your message. Use /key to enter it privately.')
    info()
    if (text === '/context') {
      reset()
      showContext(host.context(), images.count)
      return
    }
    if (text === '/guide') {
      reset()
      await showGuide()
      return
    }
    const panel = panelNames.find((name) => text === '/' + name)
    if (panel) {
      reset()
      panels.show(panel)
      return
    }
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
      if (activity) stop.click()
      return
    }
    if (text === '/help') {
      reset()
      showHelp()
      return
    }
    if (text === '/undo-settings') {
      reset()
      info(editor.undo())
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
      clearPrompt.hidden = false
      get('#cancel-clear').focus()
      return
    }
    const check = checkRemark(text)
    if (
      text.startsWith('/') &&
      check === undefined &&
      !['/undo', '/clear yes', '/compact'].includes(text)
    )
      return info('There is no command ' + text.split(/\s/)[0] + '. Type / to see them all.')
    const local = text === '/undo' || text === '/clear yes'
    const apiKey = keys.current()
    if (!local && !apiKey && !run) {
      refreshAccess()
      return access(true)
    }
    // Images wait for the next message.
    const command = local || text === '/compact' || check !== undefined
    if (!command && images.count) {
      if (!images.ready) return sendImages()
      if (images.blocked) return images.refuse()
      if (run && !run.reads(imageModel()))
        return info('This answer cannot use images. Send them when it is done.')
    }
    if (!store.agentBusy && !locked && navigator.locks) {
      // One conversation and one undo log are shared by all editor windows.
      return navigator.locks.request(store.db.name + ':agent', { ifAvailable: true }, async (lock) => {
        if (!lock) return info('An agent is running in another window. Your draft is still here.')
        if (field.value.trim() === text) await submit(true)
      })
    }
    if (store.agentBusy && !run) return info('Wait until this is done, then send it again.')
    const pictures = command ? [] : images.take()
    const input =
      check !== undefined
        ? proofPrompt(book, host.context(), check)
        : command
          ? undefined
          : editorPrompt(text, host.context(), { pictures })
    if (check !== undefined && !input) {
      reset()
      return info('This note is still empty.')
    }
    transcript.bottom()
    if (store.agentBusy) {
      if (!run || !input) return
      run.steer(input)
      reset()
      transcript.queue(run.pending())
      return
    }
    reset()
    store.agentBusy = true
    try {
      if (text === '/clear yes') {
        await store.clearChat()
        clearConversation()
        traceChannel?.postMessage('clear')
        return
      }
      await refreshLog()
      if (text === '/undo') {
        const { entry, changes, comments } = undoRun(log, host.notes, store.comments.has)
        await book.commit(entry, ...changes)
        await store.comments.remove(...comments)
        transcript.bottom()
        return
      }
      // The conversation, guide and context preview work without loading
      // the model client or search engine. Stop can cancel a cold start.
      status('Loading')
      const forImages = pictures.length > 0 || (!command && imagesWait(log))
      const [{ createRun }, limits] = await Promise.all([
        import('./runtime'),
        forImages ? modelLimits(imageModel(), true) : modelLimits(settings.agent.model),
      ])
      if (activity === 'Stopping') throw new Error('Stopped.')
      status('Thinking')
      checking = check !== undefined
      run = createRun({
        book,
        editorTools: editor.tools,
        log,
        apiKey,
        limits,
        // If nobody knows, the person has decided by sending images to this model.
        images: limits.images ?? limits.id === imageModel(),
        instructions: settings.agent.instructions,
        ask,
        capture,
        record,
        status,
        thinking: progress.thinking,
        update,
      })
      if (input) await run.send(input)
      else await run.compact()
      const pending = run.pending()
      restore(pending.map(promptText), pending.flatMap(picturesOf))
      if (!root.isConnected)
        notify('Agent · ' + (activity === 'Stopping' ? 'Stopped' : 'Open chat to see the result'))
    } catch (e) {
      // Anything below the command would count as a remark for it.
      const sent = check !== undefined && field.value ? [] : [text]
      if (!run && input) restore(sent, pictures)
      const reason = message(e).replaceAll(apiKey || '\0', '[redacted]')
      info(activity === 'Stopping' ? 'Stopped.' : explain(reason))
      if (!root.isConnected) notify('Agent stopped. Open chat for details.')
    } finally {
      store.agentBusy = false
      run = undefined
      status('')
      update()
    }
  }

  /** Write down in a note what photos say. This is no part of the conversation. */
  async function transcribe(job: PhotoJob) {
    await keys.refresh(() => {})
    const apiKey = keys.current()
    if (!apiKey) {
      open()
      throw new Error('Enter your OpenRouter key in chat, then try again.')
    }
    const limits = await modelLimits(imageModel(), true)
    if (limits.images === false) {
      open({ panel: 'image-model' })
      const { id, name = id } = limits
      throw new Error(name + ' cannot read images. Choose a model that can, then try again.')
    }
    const { signal } = job.stop
    const read = async () => {
      if (store.agentBusy) throw new Error('The agent is busy. Try again when it is done.')
      store.agentBusy = true
      reading = job.stop
      try {
        job.progress('')
        await refreshLog()
        const { thinking } = progress
        status('Reading photo')
        job.result ??= await readPhotos(job, limits, apiKey, { capture, record, thinking, update })
        return await writeText(job.result, job, book, store)
      } finally {
        store.agentBusy = false
        reading = undefined
        status('')
        update()
      }
    }
    if (!navigator.locks) return read()
    // It may be at work, also in another window.
    job.progress('Waiting for the agent…')
    return navigator.locks.request(store.db.name + ':agent', { signal }, read)
  }

  stop.append(icon('Square'))
  stop.onclick = () => {
    status('Stopping')
    run?.stop()
    reading?.abort()
    question.cancel()
  }
  get('#chat-attach').append(icon('ImagePlus'))
  get('#chat-attach').onclick = images.choose
  send.append(icon('ArrowUp'))
  send.onclick = () => void submit()
  field.onkeydown = (e) => {
    if (!e.defaultPrevented && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      void submit()
    }
  }
  root.onkeydown = (e) => {
    if (panels.active || e.defaultPrevented || e.isComposing) return
    const pages = scrollPages[e.ctrlKey || e.metaKey ? 'ctrl ' + e.key.toLowerCase() : e.key]
    if (pages && !e.altKey && !e.shiftKey && e.target !== get('#chat-progress-body')) {
      e.preventDefault()
      transcript.scroll(pages)
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault()
      toggleSearch(true)
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      if (!clearPrompt.hidden) get('#cancel-clear').click()
      else if (!searchBox.hidden) toggleSearch(false)
      else if (!keyForm.hidden && keys.current()) access(false)
      else host.focusEditor()
      return
    }
    if (
      activity &&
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
    clearPrompt.hidden = true
    hideCommands()
    transcript.close()
    root.remove()
    status(activity)
    host.focusEditor()
  }
  // Keep what was typed before. Text from a command joins it as a new line.
  function addDraft(text: string) {
    field.value = [field.value.trimEnd(), text].filter(Boolean).join('\n')
    field.setSelectionRange(field.value.length, field.value.length)
    resize()
  }
  function open({ panel, draft, command }: Opening = {}) {
    if (panels.active) panels.close()
    if (draft) addDraft(draft)
    if (root.isConnected) {
      refreshAccess()
      if (question.open) question.focus()
      else if (keyForm.hidden) field.focus()
      else password.focus()
      if (panel) panels.show(panel)
      if (command) runCommand(command)
      return
    }
    $('#source').append(root)
    get('#chat-title').title = settings.agent.model + ' · /help'
    status(activity)
    note(host.position())
    resize()
    access(!keys.current())
    if (question.open) question.focus()
    if (keys.error) info(keys.error)
    refreshAccess()
    transcript.open()
    if (!store.agentBusy) void refreshLog().catch((e) => info(message(e)))
    if (panel) panels.show(panel)
    if (command) runCommand(command)
  }
  function configure() {
    images.refresh()
    get('#chat-title').title = settings.agent.model + ' · /help'
    transcript.configure()
  }
  return { open, close, refreshAccess, configure, transcribe }
}
