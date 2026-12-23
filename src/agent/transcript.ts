import type { Message, UserMessage } from '@earendil-works/pi-ai'
import { icon } from '../ui/icons'
import { allMacros } from '../core/macros'
import { activePlugins } from '../core/syntax'
import { logProblem } from '../core/problems'
import { workingLinks } from '../editor/drawing'
import { fillOutside, type Elsewhere } from '../render/equations'
import { documentRenderer, type Block } from '../render/render'
import { traceChannel } from '../notebook/store'
import { isGoOn, plain, promptText, readEditorContext, reasoning } from './context'
import { createProgress } from './progress'
import { changeCard, changedLines } from './changeCard'
import { explain, refused } from './errors'
import { countImages, picturesOf } from './images'
import { cleanPath, type Change, type Entry, type Remark } from './notebook'
import { drawPictures } from './pictures'
import { remarkCard } from './remarkCard'
import { count } from '../ui/importNotes'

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
        const no = refused(value)
        summary.querySelector('span')!.textContent = (no ? 'Not allowed · ' : 'Failed · ') + label
        if (!no) el.className = 'error'
      }
      text = [text, value].filter(Boolean).join('\n\n')
      refresh()
    },
  })
}

// Tool arguments as people would write them. JSON doubles every backslash.
function readable(value: unknown): string {
  if (Array.isArray(value)) return value.map(readable).join('\n')
  if (!value || typeof value !== 'object') return String(value)
  return Object.entries(value)
    .map(([key, v]) => key + ':' + (v && typeof v === 'object' ? '\n' : ' ') + readable(v))
    .join('\n')
}

// The settings tools answer in JSON, some of them after a short sentence.
function resultText(m: Extract<Message, { role: 'toolResult' }>) {
  const text = plain(m)
  const start = m.toolName.endsWith('_settings') ? text.search(/[[{]/) : -1
  if (start < 0) return text
  try {
    return (text.slice(0, start).trimEnd() + '\n' + readable(JSON.parse(text.slice(start)))).trim()
  } catch {
    return text
  }
}

function queued(m: Message) {
  const images = picturesOf(m).length
  return ['Queued', images && countImages(images), promptText(m)].filter(Boolean).join(' · ')
}

type ChatEntry = Extract<
  Entry,
  { kind: 'message' | 'summary' | 'undo' | 'change' | 'comment' | 'photo' }
>
function inChat(entry: Entry): entry is ChatEntry {
  return (
    entry.kind === 'summary' ||
    entry.kind === 'undo' ||
    entry.kind === 'change' ||
    entry.kind === 'comment' ||
    entry.kind === 'photo' ||
    (entry.kind === 'message' && entry.message.role !== 'system')
  )
}

function searchText(entry: ChatEntry) {
  switch (entry.kind) {
    case 'summary':
      return entry.text + ' ' + (entry.thinking ?? '')
    case 'undo':
      return [...entry.paths, ...(entry.kept ?? [])].join(' ')
    case 'change':
      return [entry.path, ...changedLines(entry).map(({ text }) => text)].join('\n')
    case 'comment':
      return [entry.path, entry.comment.quote, entry.comment.text, entry.comment.replacement].join('\n')
    case 'photo':
      return entry.path + '\n' + entry.text
  }
  const m = entry.message
  if (m.role === 'user') return promptText(m)
  if (m.role === 'toolResult') return resultText(m)
  if (m.role !== 'assistant') return plain(m)
  const calls = m.content.filter((b) => b.type === 'toolCall')
  return [plain(m), reasoning(m), ...calls.map((b) => b.name + ' ' + readable(b.arguments))].join(' ')
}

/** What a screen reader reads out when an answer is complete. Formulas are read as TeX. */
function spoken(reply: HTMLElement) {
  const copy = reply.cloneNode(true) as HTMLElement
  for (const formula of copy.querySelectorAll('.katex'))
    formula.replaceWith(formula.querySelector('annotation')?.textContent ?? '')
  return Array.from(copy.querySelectorAll(':scope > :not(details)'), (el) => el.textContent).join('\n')
}

type Actions = {
  openChange: (change: Change | Remark) => void
  /** Open what a link in a text `about` a note leads to, unless that is in the text itself. */
  openLink: (href: string, about?: string) => void
  /** Find out what references to the notes show there. */
  references: (blocks: readonly Block[], about?: string) => Promise<Elsewhere>
}
type Call = { row: HTMLElement; path: unknown; result: (value: string, failed: boolean) => void }

export function createTranscript(
  root: HTMLElement,
  log: Entry[],
  { openChange, openLink, references }: Actions,
) {
  const get = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>(id)!
  const field = get<HTMLTextAreaElement>('textarea')
  const list = get('#chat-history'),
    transcript = get('#chat-log'),
    stream = get('#chat-stream')
  const queue = get('#chat-queue')
  const said = get('#chat-said')
  let shown = 80
  let hasEarlier = false
  const render = documentRenderer()
  let rules = { macros: allMacros(), plugins: activePlugins() }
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
  /** Draw an answer again. The line at the top stays, also below an answer that grows. */
  function keepLine(article: HTMLElement, change: () => void) {
    if (position() === undefined) {
      change()
      return bottom()
    }
    const top = list.getBoundingClientRect().top
    const first = [...article.children].findIndex((el) => el.getBoundingClientRect().bottom > top)
    const place = () =>
      first < 0
        ? article.getBoundingClientRect().bottom
        : article.children[first].getBoundingClientRect().top
    const before = place()
    change()
    list.scrollTop += place() - before
  }
  const progress = createProgress(root, (change) => {
    const top = position()
    change()
    restore(top)
  })
  // Tool calls of the latest reply that have no result yet.
  const calls = new Map<string, Call>()
  const searchBox = get('#chat-search')
  const search = get<HTMLInputElement>('#chat-search input')
  function thought(text: string, expanded: boolean, count?: number) {
    const query = search.value.trim().toLowerCase()
    const label = count ? 'Reasoning · ' + count.toLocaleString() + ' tokens' : 'Reasoning'
    const row = detail(label, text, expanded || (!!query && text.toLowerCase().includes(query)))
    row.className = 'chat-reasoning'
    return row
  }
  /** What references showed last. They go on showing it while the notes are asked again. */
  const known = new Map<string | undefined, Elsewhere>()
  /** Done when the references of the last text show what they mean. */
  let asking = Promise.resolve()
  let question: UserMessage | undefined
  /** The note that was open when someone asked. The answer is about that one. */
  function asked() {
    const [first] = question?.content ?? []
    return typeof first === 'object' && first.type === 'text'
      ? readEditorContext(first.text)?.path
      : undefined
  }
  function drawText(text: string, about = asked()) {
    const article = document.createElement('article')
    article.dataset.about = about ?? ''
    let blocks: Block[]
    try {
      blocks = render({ text, ...rules })
    } catch {
      article.textContent = text
      return article
    }
    function fill(answers: Elsewhere) {
      article.innerHTML = blocks.map((block) => fillOutside(block, answers).html).join('')
      workingLinks(article)
    }
    fill(known.get(about) ?? new Map())
    if (!blocks.some(({ outside }) => outside)) return article
    // A reference is not missing before the notes have been asked.
    article.ariaBusy = 'true'
    asking = references(blocks, about)
      .then((answers) => {
        known.set(about, new Map([...(known.get(about) ?? []), ...answers]))
        keepLine(article, () => fill(answers))
      })
      .catch((error) => logProblem('References in chat could not be read', error))
      .finally(() => (article.ariaBusy = null))
    return article
  }
  transcript.onclick = ({ target }) => {
    const link = target instanceof Element && target.closest<HTMLElement>('a[data-href]')
    if (!link) return
    const href = link.dataset.href!
    // An answer can have footnotes and labels of its own.
    const near =
      href.startsWith('#') &&
      link.closest('article')!.querySelector(`[id="${CSS.escape(href.slice(1))}"]`)
    if (near) near.scrollIntoView({ block: 'nearest' })
    else openLink(href, link.closest('article')!.dataset.about || undefined)
  }
  // A saved change takes the place of the call that asked for it. Of the result
  // only a failure or a report about formulas is news.
  function drawChange(change: Change | Remark) {
    const open = () => openChange(change)
    const card =
      change.kind === 'comment'
        ? remarkCard(change, (text) => drawText(text, change.path), open)
        : changeCard(change, open)
    const call = [...calls.values()].find(
      ({ path }) => typeof path === 'string' && cleanPath(path) === change.path,
    )
    if (!call) return card
    call.row.replaceWith(card)
    call.row = card
    call.result = (value, failed) => {
      const report = failed ? value : value.split('\n\n').slice(1).join('\n\n')
      if (report) card.append(element('p', report, 'chat-report'))
    }
    return undefined
  }
  function drawEntry(entry: ChatEntry, expanded: boolean) {
    if (entry.kind === 'summary') {
      const row = element('div')
      if (entry.thinking) row.append(thought(entry.thinking, expanded, entry.usage?.reasoning))
      row.append(
        detail('Earlier context summarized', entry.text),
        element(
          'div',
          'The agent now works from this summary. It may no longer have the full text of notes it read earlier, and can read them again.',
          'chat-event',
        ),
      )
      return row
    }
    if (entry.kind === 'undo') {
      const removed = entry.comments && 'Removed ' + count(entry.comments, 'comment')
      const undid = entry.paths.length && 'Undid changes to ' + entry.paths.join(', ')
      const row = element('div', [undid, removed].filter(Boolean).join(' · '), 'chat-event')
      if (entry.kept)
        row.append(element('div', 'Left as is because of later changes: ' + entry.kept.join(', ')))
      return row
    }
    if (entry.kind === 'change' || entry.kind === 'comment') return drawChange(entry)
    if (entry.kind === 'photo') {
      const row = element('div', '', 'chat-photo')
      row.append(drawPictures(entry.images))
      const what = entry.images.length === 1 ? 'photo' : entry.images.length + ' photos'
      if (entry.text) row.append(detail('Text of ' + what + ' for ' + entry.path, entry.text))
      if (entry.error) row.append(element('div', explain(entry.error, '/image-model'), 'error'))
      return row
    }
    const m = entry.message
    if (m.role === 'user') {
      if (isGoOn(m)) return element('div', 'The agent was asked to go on.', 'chat-event')
      question = m
      const row = element('div', promptText(m), 'chat-user')
      const pictures = picturesOf(m)
      if (pictures.length) row.prepend(drawPictures(pictures.map(({ thumb }) => thumb)))
      return row
    }
    if (m.role === 'toolResult') {
      const call = calls.get(m.toolCallId)
      if (call) {
        call.result(resultText(m), m.isError)
        calls.delete(m.toolCallId)
        return
      }
      const row = detail((m.isError ? 'Failed · ' : '') + m.toolName + ' result', resultText(m))
      if (m.isError) row.className = 'error'
      return row
    }
    if (m.role !== 'assistant') return
    calls.clear()
    const row = element('div', '', 'chat-reply')
    const thinking = reasoning(m)
    if (thinking) row.append(thought(thinking, expanded, m.usage?.reasoning))
    const text = plain(m)
    if (text) row.append(drawText(text))
    for (const block of m.content)
      if (block.type === 'toolCall') {
        const { path, ...rest } = block.arguments
        const call = detail(block.name + (typeof path === 'string' ? '  ' + path : ''), readable(rest))
        calls.set(block.id, { row: call, path, result: call.result })
        row.append(call)
      }
    if (m.errorMessage || m.stopReason === 'aborted')
      row.append(
        element('div', m.stopReason === 'aborted' ? 'Stopped.' : explain(m.errorMessage!), 'error'),
      )
    else if (m.stopReason === 'length')
      row.append(element('div', 'This reply was too long and got cut off.', 'chat-event'))
    return row
  }
  function append(entry: ChatEntry, expanded = false) {
    const row = drawEntry(entry, expanded)
    if (row) transcript.append(row)
    return row
  }
  function loadEarlier() {
    const fromBottom = list.scrollHeight - list.scrollTop
    shown += 80
    draw()
    list.scrollTop = list.scrollHeight - fromBottom
  }
  function draw() {
    calls.clear()
    question = undefined
    transcript.replaceChildren()
    const query = search.value.trim().toLowerCase()
    const visible = log.filter(inChat)
    const entries = query
      ? visible.filter((entry) => searchText(entry).toLowerCase().includes(query))
      : visible
    if (query && !entries.length) transcript.append(element('p', 'No matches.'))
    hasEarlier = entries.length > shown
    if (hasEarlier) {
      const older = element('button', 'Load earlier messages')
      older.onclick = loadEarlier
      transcript.append(older)
    }
    const drawn = new Set(entries.slice(-shown))
    for (const entry of visible) {
      if (drawn.has(entry)) append(entry)
      // Its answer can show without it.
      else if (entry.kind === 'message' && entry.message.role === 'user' && !isGoOn(entry.message))
        question = entry.message
    }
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
    const message = entry.kind === 'message' ? entry.message : undefined
    const assistant = message?.role === 'assistant'
    if (assistant) stream.textContent = ''
    said.textContent = ''
    const expanded = (assistant || entry.kind === 'summary') && progress.finish()
    if (search.value) draw()
    else {
      if (hasEarlier) shown++
      const row = append(entry, expanded)
      const complete = assistant && message.stopReason !== 'toolUse'
      if (row && complete) void asking.then(() => row.isConnected && (said.textContent = spoken(row)))
    }
    restore(top)
  }
  function showQueue(pending: Message[]) {
    queue.textContent = pending.map(queued).join('\n')
  }
  function update(message: Message | undefined, pending: Message[] = []) {
    const top = position()
    stream.textContent = message ? plain(message) : ''
    showQueue(pending)
    restore(top)
  }
  function configure() {
    const next = { macros: allMacros(), plugins: activePlugins() }
    if (JSON.stringify(next) === JSON.stringify(rules)) return
    const top = position()
    rules = next
    draw()
    restore(top)
  }
  draw()
  return {
    progress,
    /** Change something outside the messages without losing the place in them. */
    keepPlace(change: () => void) {
      const top = position()
      change()
      restore(top)
    },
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
      said.textContent = ''
      draw()
    },
    close() {
      if (!searchBox.hidden) toggleSearch(false)
      said.textContent = ''
      saved = position()
    },
    open() {
      configure()
      restore(saved)
    },
  }
}
