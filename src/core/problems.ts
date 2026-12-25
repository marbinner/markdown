// What went wrong lately, for the problem report. It must never hold text from
// a note, the name of a note or repository, a key or a chat. So everything is
// cleaned before it is kept, and leaving out too much is fine.
export type Problem = {
  time: number
  where: string
  text: string
  stack: string[]
  count: number
}
/** Errors also arrive from the worker, where only these fields survive. */
type Thrown = { name?: string; message?: string; stack?: string }
type Private = { names: Iterable<string>; text: string }

const storageKey = 'folio:' + import.meta.env?.BASE_URL + 'problems'
const limit = 20

function parts(error: unknown): Thrown {
  if (error && typeof error === 'object') return error
  return { message: String(error) }
}

/** A mistake in the code. Its message comes from the browser and is of no use to people. */
export const isBug = (error: unknown) =>
  ['TypeError', 'RangeError', 'ReferenceError', 'InternalError'].includes(parts(error).name ?? '') &&
  !isOffline(error) &&
  !isMissing(error)
// Each browser has its own words for a request that failed.
export const isOffline = (error: unknown) =>
  /^(Failed to fetch|NetworkError when|Load failed)/.test(parts(error).message ?? '')
// A part of the app that loads when it is needed first.
const isMissing = (error: unknown) =>
  /dynamically imported module|Importing a module script failed|Unable to preload/i.test(
    parts(error).message ?? '',
  )

/** iOS can cut a page in the background off from its database. */
export const isCutOff = (error: unknown) =>
  ['InvalidStateError', 'UnknownError'].includes(parts(error).name ?? '')

/** What to tell people about an error, and what they can do. */
export function explain(error: unknown) {
  if (isMissing(error))
    return navigator.onLine
      ? 'Part of the editor could not be loaded. Reload the page and try again.'
      : 'This part of the editor is not on your device yet. Connect to the internet and try again.'
  if (isOffline(error)) return 'Could not connect. Check your internet connection and try again.'
  if (isBug(error)) return 'Something unexpected went wrong. “Copy problem report” has the details.'
  const { name, message } = parts(error)
  if (name === 'TimeoutError') return 'GitHub is taking too long to answer. Try again in a moment.'
  if (isCutOff(error)) return 'The browser has closed its storage. Reload the page and try again.'
  if (name === 'SecurityError')
    return 'This browser does not let the page store anything. Allow that in its settings for this site, or leave private browsing.'
  if (name === 'QuotaExceededError') return 'This device has no space left for notes.'
  return message || String(error)
}

// Words from browsers and CodeMirror that say what broke. A note may have them, too.
const usual = new Set(
  `access before call cannot constructor defined document evaluating exceeded failed function
  initialization invalid iterable length maximum null object outside points position properties
  property range read reading selection setting size stack undefined value`.split(/\s+/),
)
const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
const hidden = '…'

/** The message of an error without anything that could come from a note. */
export function cleanMessage(error: unknown, { names, text }: Private, home: string) {
  const { message = '' } = parts(error)
  const note = text.replace(/\s+/g, ' ')
  let clean = message
    .slice(0, 2000)
    .replace(/\s+/g, ' ')
    .replace(/\b[a-z-]+:\/\/[^\s'"“”)]+/gi, (url) =>
      url.startsWith(home) ? url.split(/[?#]/)[0].split('/').pop()! : hidden,
    )
  const words = [...names].flatMap((name) => [name, ...name.replace(/\.md$/i, '').split('/')])
  for (const word of new Set(words.sort((a, b) => b.length - a.length)))
    if (word && clean.includes(word))
      clean = clean.replace(
        new RegExp(`(?<![\\p{L}\\p{N}])${escaped(word)}(?![\\p{L}\\p{N}])`, 'gu'),
        hidden,
      )
  if (/\.md\b/i.test(clean)) return hidden // A note that is gone by now.

  // Browsers quote names from the code, and in these two cases also any text.
  // Everyone else may quote a note.
  if (isBug(error))
    clean = clean
      .replace(/( to search for| (?:on|of) string) .*/, '$1 ' + hidden)
      .replace(/(?<!\w)["'`“‘]([\w$.[\]()]+)["'`”’](?!\w)/g, (_, code) =>
        note.includes(code) ? hidden : `‹${code}›`,
      )
  else clean = clean.split(':')[0]
  clean = clean.replace(/(?<!\w)["'`“‘].*["'`”’]|(?<!\w)["'`“‘].*/, hidden)

  // Words that the note has as well, also short ones in a row, formulas and keys.
  const list = clean.split(' ')
  const own = new Set<number>()
  for (let i = 0; i + 2 < list.length; i++)
    if (note.includes(list.slice(i, i + 3).join(' '))) for (const at of [i, i + 1, i + 2]) own.add(at)
  for (const [i, word] of list.entries()) {
    const plain = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    if (plain.length > 3 && !usual.has(plain.toLowerCase()) && note.includes(plain)) own.add(i)
  }
  return list
    .map((word, i) => (own.has(i) || /[\\^{}$#*|=@~]|[\w-]{20,}|^sk-|^gh\w_/.test(word) ? hidden : word))
    .join(' ')
    .replace(/…( …)+/g, hidden)
    .replace(/[‹›]/g, "'")
    .slice(0, 200)
}

/** Where in the app an error came from. Extensions and messages are left out. */
export function cleanStack({ stack = '', message = '' }: Thrown, home: string) {
  return stack
    .replace(message, '')
    .split('\n')
    .flatMap((line) => {
      const at = line.indexOf(home)
      const place = at >= 0 && /([\w.-]+)(?:\?[^:]*)?:(\d+):(\d+)\)?$/.exec(line.slice(at + home.length))
      if (!place) return []
      const name = /^\s*(?:at (?:async )?)?([\w$.<>]+)(?: \(|@)/.exec(line.slice(0, at))?.[1]
      return (name ? name + ' ' : '') + place.slice(1).join(':')
    })
    .slice(0, 6)
}

function load(): Problem[] {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}
let kept = load()
const known = new Map<string, Problem>()
let secrets = (): Private => ({ names: [], text: '' })

function keep(where: string, thrown: Thrown) {
  // The same thing can go wrong with every key. Clean it only once.
  const id = [where, thrown.name, thrown.message, thrown.stack].join('\n')
  let problem = known.get(id)
  if (!problem) {
    const home = new URL(import.meta.env.BASE_URL, location.href).href
    // A file that was thrown has a name, too.
    const name = /^\w*Error$/.test(thrown.name ?? '') && thrown.name
    const text = [name, cleanMessage(thrown, secrets(), home)].filter(Boolean).join(': ')
    const stack = cleanStack(thrown, home)
    problem = kept.find((p) => p.where === where && p.text === text && p.stack[0] === stack[0])
    problem ??= { time: 0, where, text, stack, count: 0 }
    known.set(id, problem)
  }
  problem.time = Date.now()
  problem.count++
  kept = [...kept.filter((p) => p !== problem), problem].slice(-limit)
  try {
    localStorage.setItem(storageKey, JSON.stringify(kept))
  } catch {
    // It still lasts until the page is closed.
  }
}

let record = keep
/** For the worker, which leaves its problems to the page. */
export function passProblems(send: typeof keep) {
  record = send
}

/** Remember an error that was caught, so that a problem report can tell. */
export function logProblem(where: string, error: unknown) {
  console.error(where, error)
  remember(where, error)
}
function remember(where: string, error: unknown) {
  // Nothing may go wrong here. The console has it, too.
  try {
    const { name, message, stack } = parts(error)
    record(where, { name, message, stack })
  } catch {}
}
export const problems = (): readonly Problem[] => kept
export function forgetProblems() {
  kept = []
  known.clear()
  try {
    localStorage.removeItem(storageKey)
  } catch {
    // Nothing was kept there.
  }
}

// These are no fault of the editor, or do no harm.
const harmless = ({ name, message = '', stack = '' }: Thrown) =>
  name === 'AbortError' ||
  /^(ResizeObserver loop|Script error)/.test(message) ||
  (/-extension:\/\//.test(stack) && !stack.includes(location.origin))

/**
 * Remember errors that nobody caught. `tell` hears of the first one only, since
 * the next may come with every key. `hide` names what must stay private.
 */
export function watchProblems(hide: typeof secrets, tell: (error: unknown) => void) {
  secrets = hide
  let told = false
  function unexpected(where: string, error: unknown) {
    if (harmless(parts(error))) return
    remember(where, error)
    if (told) return
    told = true
    tell(error)
  }
  // CodeMirror calls this handler for errors in its extensions, with a
  // description in place of the address and no line.
  window.onerror = (event, source, line, _column, error) =>
    unexpected((line === undefined && source) || 'Unexpected error', error ?? event)
  window.addEventListener('unhandledrejection', ({ reason }) => unexpected('Unexpected error', reason))
}
