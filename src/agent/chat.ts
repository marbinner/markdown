import type { Message, UserMessage } from '@earendil-works/pi-ai'
import { icon } from '../ui/icons'
import { $, clearMessage, notify, message, withdraw } from '../ui/ui'
import { settings, touch } from '../core/config'
import { logProblem } from '../core/problems'
import { showGuide } from '../ui/guide'
import { editorTools } from './editorTools'
import { showContext } from './snapshot'
import { editorPrompt, imagesWait, promptText, type ChatContext } from './context'
import type { EditorPosition, EditorSnapshot } from '../core/editorContext'
import { editorEvents } from '../core/events'
import type { preview } from '../editor/preview'
import { attachments } from './attachments'
import { createTranscript } from './transcript'
import { traceChannel, type Store } from '../notebook/store'
import { lineFeeds, visible } from '../notebook/notebook'
import { streamPath } from '../notebook/stream'
import { undoRun, undoTitle, type Entry, type Notebook, type Remark } from './notebook'
import { changedLines } from './changeCard'
import { changedLine } from './diff'
import { picturesOf, withoutImages, type Picture } from './images'
import { imageModel, modelLimits } from './models'
import { readPhotos, writeText, type PhotoJob } from './photoText'
import { shrinkPictures } from './pictures'
import { callsOf } from './usage'
import { fillPrompt, savedPrompts } from './prompts'
import { follow } from './follow'
import { explain, withoutCommands } from './errors'
import { questionBox, type Question } from './question'
import type { createRun, Task } from './runtime'
import { sortedText, undoneText } from './sorted'
import type { Fallback } from './stream'
import { credentials, type RepoKey } from './access'
import { slashMenu } from './slash'
import { countThoughts } from './thoughts'
import { chatPanels, panelNames, type Panel } from './panels'
import { askedCheck, checkPrompt, type Check } from './checks'
import { agentComments, commentHere, firstSaid, openRemark, tally } from './comments'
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
  /** Wait for a moment until no sync is under way. */
  idle: () => Promise<void>
  /** Wait for a moment until nobody is in the middle of a word in the stream of thought. */
  calm: () => Promise<void>
}

/** How to open chat: with a panel, with text for the message box, or with a command to run. */
export type Opening = { panel?: Panel; draft?: string; command?: string }

export type SortJob = {
  /** Where thoughts go that belong nowhere else. */
  fallback?: Fallback
  /** When someone wrote a line of the stream, if that is known. */
  written?: (line: string) => Date | undefined
  /** Show where they all went. */
  show: () => void
  /** Hears when thoughts begin to wait for the agent and when it is done, also if someone lets it try again. */
  busy: (on: boolean) => void
  /** The agent begins with them. Whoever sees that on the page needs no message. */
  begin: (stop: () => void) => void
  /** Hears which lines each note got, without the signs in front of them. */
  filed: (lines: ReadonlyMap<string, ReadonlySet<string>>) => void
  /** Nobody waits for it, so it only says what is worth knowing. */
  calm?: boolean
  /** Hears how it went, also if someone lets it try again. */
  ended?: (how: 'done' | 'stopped' | 'failed') => void
}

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
      <small>Save it only on a device you trust. A message shares the text near your cursor, your selection and recent changes, including deleted text. Type /context to see it. Feedback shares the whole note and its comments. Images that you add are shared, too, without their location data.</small>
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
      if (change.kind === 'comment') return openRemark(host, change, nameOf)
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
  /** Show what goes along with the next message. */
  function note({ lines, path, offset }: EditorPosition) {
    if (!root.isConnected) return
    const comment = commentAt({ path, offset })
    const label = lines
      ? 'selection · ' + lines
      : comment
        ? 'comment · ' + comment.text.replace(/\s+/g, ' ')
        : ''
    const el = get('#chat-note')
    if (el.textContent !== label) el.textContent = label
  }
  store.comments.onChange(() => note(host.position()))
  editorEvents.on('comment.opened', () => note(host.position()))
  editorEvents.on('settings.changed', ({ fields }) => {
    if (fields.includes('comments')) note(host.position())
  })
  /** The comment that people see at a place. */
  const commentAt = (place: { path: string; offset: number }) =>
    settings.comments && book.comments ? commentHere(book.comments, place) : undefined
  /** The place in the note, and the comment that is there. */
  function context(): ChatContext {
    const place = host.context()
    // With a selection, the message is about that.
    const comment = place.ranges ? undefined : commentAt(place)
    return comment ? { ...place, comment } : place
  }
  // Someone can rename a note while the agent still knows it by its old name.
  const renamed = new Map<string, string>()
  editorEvents.on('notes.moved', ({ moves }) => {
    for (const [from, to] of moves) {
      renamed.set(from, to)
      renamed.delete(to)
    }
  })
  /** What a note is called now. */
  function nameOf(path: string): string {
    const next = renamed.get(path)
    return next === undefined || visible(host.notes.get(path)) ? path : nameOf(next)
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
  /** The run whose comments show, also after someone has hidden earlier ones. */
  let shown: string | undefined
  function showComments(run: string) {
    if (run === shown) return
    shown = run
    if (!settings.comments) host.applySettings({ comments: true })
  }
  async function remark(entry: Remark) {
    if (!entry.before && !entry.gone) showComments(entry.run)
    await record(entry)
  }
  const book: Notebook = {
    notes: host.notes,
    nameOf,
    get comments() {
      return agentComments(store.comments, remark, () => checking)
    },
    get checking() {
      return checking
    },
    async commit(entry, ...notes) {
      try {
        await host.commit(entry, ...notes)
      } catch (error) {
        if (store.failedEdit !== entry) throw error
        for (const one of [entry].flat()) recorded(one)
        throw new Error(
          'You can see the changes, but they are not saved yet. Press Ctrl S to try again.',
        )
      }
      for (const one of [entry].flat()) recorded(one)
    },
  }
  /** What someone asked for before there was a key. */
  let wanted: (() => unknown) | undefined
  function access(show: boolean) {
    if (!show) wanted = undefined
    keyForm.hidden = !show
    password.value = ''
    if (show) password.focus()
    else field.focus()
  }
  function refreshAccess() {
    if (!root.isConnected && host.repositoryKey()) return
    void keys.refresh().then((fresh) => {
      if (!fresh || !root.isConnected || password.value) return
      if (keys.current() && wanted) return goOn()
      const focused = root.contains(document.activeElement)
      keyForm.hidden = !!keys.current()
      if (focused && document.activeElement === password && keyForm.hidden) field.focus()
      if (keys.error) info(keys.error)
    })
  }
  /** There is a key now, so do what someone asked for before. */
  function goOn() {
    info()
    const next = wanted
    access(false)
    next?.()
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
    } catch {
      return info('Could not save the key. Try Use once.')
    } finally {
      store.agentBusy = false
    }
    editorEvents.publish({ type: 'key.added' })
    goOn()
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
    if (!askedCheck(field.value)) draft = field.value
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
      showContext(context(), images.count)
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
    const check = askedCheck(text)
    if (text.startsWith('/') && !check && !['/undo', '/clear yes', '/compact'].includes(text))
      return info('There is no command ' + text.split(/\s/)[0] + '. Type / to see them all.')
    const local = text === '/undo' || text === '/clear yes'
    const apiKey = keys.current()
    if (!local && !apiKey && !run) {
      refreshAccess()
      return access(true)
    }
    // Images wait for the next message.
    const command = local || text === '/compact' || !!check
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
    if (store.agentBusy && (!run || run.aside))
      return info('Wait until this is done, then send it again.')
    const pictures = command ? [] : images.take()
    const place = context()
    const asked = check && checkPrompt(book, place, check.check, check.remark)
    const input = asked ? asked.input : command ? undefined : editorPrompt(text, place, { pictures })
    if (check && !asked) {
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
    await alone(
      apiKey,
      async () => {
        if (text === '/clear yes') {
          await store.clearChat()
          clearConversation()
          traceChannel?.postMessage('clear')
          return
        }
        await refreshLog()
        if (text === '/undo') return void (await undoLast())
        const forImages = pictures.length > 0 || (!command && imagesWait(log))
        const { id } = await answer(input, { apiKey, forImages, check: check?.check })
        if (root.isConnected) return
        if (asked && book.comments) report(id, place.path, asked.what)
        else notify('Agent · ' + (activity === 'Stopping' ? 'Stopped' : 'Open chat to see the result'))
      },
      (reason) => {
        // Anything below the command would count as a remark for it.
        const sent = check && field.value ? [] : [text]
        if (!run && input) restore(sent, pictures)
        info(reason)
        if (!root.isConnected) notify('Agent stopped. Open chat for details.')
      },
    )
  }
  /** Keep every other use of the agent in this window away until some work is done. */
  async function alone(apiKey: string, work: () => Promise<void>, failed: (reason: string) => void) {
    store.agentBusy = true
    try {
      await work()
    } catch (e) {
      const reason = message(e).replaceAll(apiKey || '\0', '[redacted]')
      failed(activity === 'Stopping' ? 'Stopped.' : explain(reason))
    } finally {
      withdraw(atWork)
      store.agentBusy = false
      run = undefined
      status('')
      update()
    }
  }
  /** Let the agent answer, or summarize the conversation if there is nothing to answer. */
  async function answer(
    input: UserMessage | undefined,
    {
      apiKey,
      forImages = false,
      check,
      task,
    }: { apiKey: string; forImages?: boolean; check?: Check; task?: Task },
  ) {
    // The conversation, guide and context preview work without loading
    // the model client or search engine. Stop can cancel a cold start.
    status('Loading')
    const [{ createRun }, limits] = await Promise.all([
      import('./runtime'),
      forImages ? modelLimits(imageModel(), true) : modelLimits(settings.agent.model),
    ])
    if (activity === 'Stopping') throw new Error('Stopped.')
    status('Thinking')
    checking = !!check
    const current = (run = createRun({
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
      task,
    }))
    // Whoever asks for comments wants to see them.
    if (check && book.comments) showComments(current.id)
    if (input) await current.send(input)
    else await current.compact()
    const pending = current.pending()
    restore(pending.map(promptText), pending.flatMap(picturesOf))
    return current
  }

  const openChat = { label: 'Open chat', run: () => open() }
  const stopRun = { label: 'Stop', run: () => stop.click() }
  const atWork = 'The agent is still at work'
  /** Why the last answer broke off, if it did. */
  function trouble(): { stopped: true } | { error: string } | undefined {
    const last = log.findLast((e) => e.kind === 'message' && e.message.role === 'assistant')
    const reply =
      last?.kind === 'message' && last.message.role === 'assistant' ? last.message : undefined
    if (activity === 'Stopping' || reply?.stopReason === 'aborted') return { stopped: true }
    return reply?.errorMessage ? { error: explain(reply.errorMessage) } : undefined
  }
  /** Tell someone without the chat what has come of a check. */
  function report(run: string, asked: string, what: string) {
    const broken = trouble()
    if (broken && 'stopped' in broken) return notify('The agent stopped. ' + tally(log, run))
    if (broken) return notify('The agent stopped. ' + withoutCommands(broken.error), openChat)
    const path = nameOf(asked)
    const text = tally(log, run) + (what === 'note' ? '' : ' on the ' + what)
    if (path !== host.position().path)
      return notify(`${text}${what === 'note' ? ' on ' : ' in '}${path}`, {
        label: 'Open note',
        run: () => host.openNote(path),
      })
    const first = store.comments.of(path).find(({ id }) => firstSaid(log, run, id))
    notify(text, first && { label: 'Show', run: () => show(path, first.id) }, {
      label: 'Summary',
      run: () => open(),
    })
  }
  /** Open a comment, also if someone has gone to another note since. */
  function show(asked: string, id: string) {
    const path = store.comments.noteOf(id) ?? nameOf(asked)
    if (path !== host.position().path) host.openNote(path)
    store.comments.open(path, id)
  }
  function tellFailure(reason: string) {
    if (root.isConnected) return
    if (activity === 'Stopping') notify('The agent stopped')
    else notify(withoutCommands(reason), openChat)
  }
  /**
   * Use the agent without opening chat. If it does something else already, tell
   * so, or `wait` until it is free.
   */
  async function quietly(
    apiKey: string,
    work: () => Promise<void>,
    { failed = tellFailure, wait }: { failed?: (reason: string) => void; wait?: string } = {},
  ) {
    const busy = () => notify(atWork, stopRun)
    if (store.agentBusy && !(wait !== undefined && navigator.locks)) return busy()
    const start = () => {
      info()
      return alone(
        apiKey,
        async () => {
          await refreshLog()
          await work()
        },
        (reason) => {
          info(reason)
          failed(reason)
        },
      )
    }
    if (!navigator.locks) return start()
    const name = store.db.name + ':agent'
    const free = await navigator.locks.request(name, { ifAvailable: true }, async (lock) => {
      if (lock) await start()
      return !!lock
    })
    if (free) return
    if (wait === undefined)
      return store.agentBusy ? busy() : notify('The agent is at work in another window')
    if (wait) notify(wait)
    await navigator.locks.request(name, start)
  }
  let waitsForKey = false
  /** Says something to whoever closes chat without having entered a key. */
  let withoutKey: (() => void) | undefined
  /** The key, or nothing while chat asks for one. It goes on `again` by itself then. */
  async function ownKey(why: string, again: () => void, closed?: () => void) {
    if (!keys.current()) {
      if (waitsForKey) return undefined
      waitsForKey = true
      const text = 'Getting your key from GitHub…'
      if (host.repositoryKey()) notify(text)
      await keys.refresh()
      withdraw(text)
      waitsForKey = false
    }
    const apiKey = keys.current()
    if (apiKey) return apiKey
    open()
    info(why)
    withoutKey = closed
    wanted = () => {
      close()
      again()
    }
    return undefined
  }
  /**
   * Let the agent comment on a note while someone goes on with it. Chat only
   * opens if it has to ask for something. `place` is where they asked for it.
   */
  async function comment(command: string, place = host.context()) {
    const asked = askedCheck(command)
    // Without the comments, the answer in chat says it all.
    if (!asked || !book.comments) return open({ command })
    const apiKey = await ownKey(
      'The agent reads the note as soon as it has a key.',
      () => void comment(command, place),
    )
    if (!apiKey) return
    const ready = checkPrompt(book, place, asked.check, asked.remark)
    if (!ready) return notify('This note is still empty')
    await quietly(apiKey, async () => {
      const { input, what } = ready
      const told = `The agent is reading the ${what}. You can go on writing.`
      if (!root.isConnected) notify(told, stopRun)
      transcript.bottom()
      const { id } = await answer(input, { apiKey, check: asked.check })
      if (!root.isConnected) report(id, place.path, what)
      else withdraw(told)
    })
  }
  /** How many sorts wait for the agent. */
  let queued = 0
  /** How many there have been, and up to which of them someone has ended them. */
  let [sorts, ended] = [0, 0]
  /** What sorts have done that nobody has heard of, since the next one was waiting already. */
  let untold: { run: string; paths: string[]; missing: string[] }[] = []
  /** Move what people wrote in the stream of thought into the notes where it belongs. */
  async function sort(job: SortJob) {
    const onPage = () => host.position().path === streamPath
    const apiKey = await ownKey(
      'The agent sorts your thoughts as soon as it has a key. Until then, they wait in the stream. The agent gets their text, some whole notes, and the names and headings of others.',
      () => void sort(job),
      () => onPage() || notify('Your thoughts are waiting in the stream.'),
    )
    if (!apiKey) return
    const again = { label: 'Try again', run: () => void sort(job) }
    const newKey = {
      label: 'Change key',
      run() {
        open()
        access(true)
        wanted = () => {
          close()
          again.run()
        }
      },
    }
    /** What helps after something went wrong. */
    const help = (reason: string) =>
      /\s\/key\b/.test(reason) ? [newKey] : /\s\/model\b/.test(reason) ? [openChat, again] : [again]
    const inStream = () => countThoughts(lineFeeds(visible(host.notes.get(streamPath))?.text ?? ''))
    const mine = ++sorts
    let started = false
    let how: Parameters<NonNullable<SortJob['ended']>>[0] = 'done'
    const begin = () => {
      if (!started) queued--
      started = true
    }
    /** Say what has come of this sort and those before it, unless the next one is about to do so. */
    const tell = (open: number, broken?: ReturnType<typeof trouble>, left = 0) => {
      if (queued) return
      const runs = untold.map(({ run }) => run)
      const { text, some } = sortedText({
        paths: [...new Set(untold.flatMap(({ paths }) => paths.map(nameOf)))],
        daily: job.fallback?.path,
        open,
        missing: untold.flatMap(({ missing }) => missing),
        ...(broken && 'error' in broken ? { error: withoutCommands(broken.error) } : broken),
      })
      untold = []
      const failed = broken && 'error' in broken
      notify(
        text,
        ...(failed ? help(broken.error) : left && !broken ? [again] : []),
        some ? { label: 'Show', run: job.show, keep: true } : undefined,
        some && runs.length ? { label: 'Undo', run: () => undo(runs, job.fallback?.path) } : undefined,
      )
    }
    const work = async () => {
      begin()
      // Whoever stops one does not want the next one to go on with the same thoughts.
      if (mine <= ended) {
        how = 'stopped'
        return tell(inStream(), { stopped: true })
      }
      const [{ sorting }, { sortingPrompt }] = await Promise.all([
        import('./stream'),
        import('./instructions'),
      ])
      const run = crypto.randomUUID()
      const { recent } = store
      const { fallback, written } = job
      const all = sorting(book, { run, recent, fallback, written, calm: host.calm })
      if (!all.thoughts) {
        const kept = await all.keepVoices()
        if (untold.length) return tell(0)
        if (job.calm) return
        return notify(
          kept ? 'The recording is in the archive.' : 'Everything in the stream is sorted already.',
        )
      }
      const told = 'Sorting your thoughts into your notes…'
      job.begin(stopRun.run)
      if (onPage()) clearMessage()
      else notify(told, stopRun)
      transcript.bottom()
      const prompt = sortingPrompt(book, settings.agent.instructions)
      let broken: ReturnType<typeof trouble>
      // A long stream takes several rounds. Some models also stop too early.
      // After a failed save, the editor asks for another try by itself.
      const done = () => all.done() || store.needsRetry
      for (let left = all.open().length, idle = 0; left && !broken && idle < 2 && !store.needsRetry;) {
        await answer(all.input(), { apiKey, task: { run, prompt, tools: all.tools, done } })
        broken = trouble()
        const next = all.open().length
        idle = next < left ? 0 : idle + 1
        left = next
      }
      if (broken) how = 'stopped' in broken ? 'stopped' : 'failed'
      if (how === 'stopped') ended = sorts
      withdraw(told)
      const paths = all.places()
      if (paths.length) await record({ kind: 'sorted', run, paths, archive: all.archive })
      job.filed(all.lines())
      if (store.needsRetry) {
        how = 'failed'
        untold = []
        return
      }
      const open = all.open().length
      if (open < all.thoughts) untold.push({ run, paths, missing: all.missing() })
      // Someone who has left the page may have written on in the meantime.
      tell(onPage() ? open : inStream(), broken, open)
    }
    job.busy(true)
    queued++
    try {
      await quietly(apiKey, work, {
        wait: job.calm ? '' : 'The agent is still at work. Your thoughts come next.',
        failed(error) {
          const stopped = activity === 'Stopping'
          how = stopped ? 'stopped' : 'failed'
          if (stopped) ended = sorts
          tell(inStream(), stopped ? { stopped } : { error })
        },
      })
    } finally {
      begin()
      job.busy(false)
      job.ended?.(how)
    }
  }
  /** Take back a run that edited or commented on notes, which is the last one if nobody says which. */
  async function undoLast(run?: string) {
    // What it takes back may just be on its way to GitHub.
    await host.idle()
    const places = { find: store.comments.find, nameOf }
    const { entry, changes, remove, restore } = undoRun(log, host.notes, places, run)
    await book.commit(entry, ...changes)
    await store.comments.remove(...remove)
    for (const { path, comment } of restore) await store.comments.add(path, comment)
    transcript.bottom()
    return entry
  }
  /** Take back the last run, or some of them. */
  const undo = (runs: string[] = [], daily?: string) =>
    quietly('', async () => {
      const done: Awaited<ReturnType<typeof undoLast>>[] = []
      for (const run of runs.length ? runs.toReversed() : [undefined]) done.push(await undoLast(run))
      const every = (what: 'paths' | 'kept') => [...new Set(done.flatMap((one) => one[what] ?? []))]
      const all = { ...done.at(-1)!, paths: every('paths'), kept: every('kept') }
      notify(all.paths.includes(streamPath) ? undoneText(all, daily) : undoTitle(all))
    })

  /** Whether there is a key. */
  async function hasKey() {
    if (!keys.current()) await keys.refresh()
    return !!keys.current()
  }
  /** Ask for a key. The event `key.added` tells when there is one. */
  const askForKey = (why: string) => ownKey(why, () => {})
  /** Write down what a voice message says. The agent can be at work on something else. */
  async function hear(path: string, sound: ArrayBuffer, signal?: AbortSignal) {
    if (!(await hasKey())) throw new Error('Enter your OpenRouter key in chat, then try again.')
    const { writeDown } = await import('./speech')
    const { voiceModel: model } = settings.agent
    const spoken = await writeDown({ path, sound, apiKey: keys.current(), model, signal })
    const { usage, ...words } = spoken
    await record({ kind: 'voice', path, ...words, usage: usage ? [usage] : [] })
    return spoken.text
  }

  /** Write down in a note what photos say. This is no part of the conversation. */
  async function transcribe(job: PhotoJob) {
    await keys.refresh()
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
    // The button in a message can stay for longer than the run.
    if (!activity && !store.agentBusy) return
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
    // Without a key, chat still says that it goes on as soon as there is one.
    if (keys.current()) wanted = undefined
    clearPrompt.hidden = true
    hideCommands()
    transcript.close()
    root.remove()
    status(activity)
    host.focusEditor()
    if (!keys.current()) withoutKey?.()
    withoutKey = undefined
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
  return {
    open,
    close,
    refreshAccess,
    configure,
    transcribe,
    comment,
    sort,
    undo,
    hasKey,
    askForKey,
    hear,
  }
}
