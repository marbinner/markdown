import { explain } from '../../core/problems'
import type { PluginEditor } from '../../core/pluginEditor'
import type { Recording } from '../../notebook/recordings'
import { recordingNames, voiceLink } from '../../notebook/voice'
import { lengthOf } from './length'
import { addMessage, archive, sortMessages } from '../stream/sort'

// A recording waits until a model has written it down. That can take until
// there is internet or a key. Its words then go into the stream of thought.

const nothing = 'No words found'
/** Those that wait for another key or for credit, so nobody tries them again by itself. */
const given = new Set<string>()
/** The one that a model writes down now. */
let current: string | undefined
let [working, again] = [false, false]
/** They wait for a key. */
let keyless = false
let retry: ReturnType<typeof setTimeout> | undefined
/** How often in a row the internet or OpenRouter had a problem. */
let failures = 0
const listeners = new Set<() => void>()

/** Hear when a model begins or ends to write. */
export function watchQueue(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function turn(path?: string) {
  current = path
  for (const listener of listeners) listener()
}
export const isWriting = () => current !== undefined

/** Whoever says something is louder than this at least once. */
const hushed = ({ levels = [] }: Recording) => levels.some(Boolean) && Math.max(...levels) < 0.15

const why =
  'With a key, the agent writes down your voice messages and sorts them into your notes. OpenRouter gets the sound, its text, some whole notes, and the names and headings of others.'

/** The recordings that no note leads to, the latest first. */
export function withoutNote(editor: PluginEditor) {
  const all = editor.recordings.list()
  if (!all.length) return all
  const names = recordingNames(editor.notes())
  return all.filter(({ path }) => !names.has(path.split('/').at(-1)!))
}

/** Tells whether the stream has its words now. If it is false, someone has to know why. */
async function write(editor: PluginEditor, one: Recording, news: boolean) {
  const { path } = one
  const { get, update, sound } = editor.recordings
  // Another device may have written it down, and someone may delete it at any time.
  const mentioned = () => !withoutNote(editor).some((other) => other.path === path)
  const gone = () => get(path)?.state !== 'waiting'
  let { text } = one
  async function fail(problem: string) {
    await update(path, { problem, final: true })
    return false
  }
  if (!text && !mentioned()) {
    // Some models make up words where there are none.
    if (hushed(one) && !news) return fail(nothing)
    const blob = await sound(path)
    if (!blob) return fail('Its sound is not here any more')
    if (!one.seconds) await update(path, { seconds: await lengthOf(blob) })
    text = await editor.speech.writeDown(path, await blob.arrayBuffer())
    if (gone()) return
    if (!text) return fail(nothing)
    await update(path, { text, problem: undefined })
  }
  const added = !!text && !mentioned()
  if (added && !(await addMessage(editor, voiceLink({ ...one, ...get(path) }) + '\n\n' + text)))
    return false
  if (!gone()) await update(path, { state: 'done', text: undefined, problem: undefined })
  return added || undefined
}

/** Say why a recording that someone has just made has no words. */
function tell(editor: PluginEditor, path: string) {
  const { problem = '' } = editor.recordings.get(path) ?? {}
  if (problem !== nothing)
    return editor.notify(
      `Your recording is saved, but nobody could write it down yet. ${problem}`,
      { label: 'Try again', run: () => void writeDown(editor, path) },
      /\bkey\b/.test(problem)
        ? { label: 'Change key', run: () => void editor.speech.askForKey(why) }
        : undefined,
    )
  editor.notify(
    'No words found in your recording.',
    { label: 'Listen', run: () => void archive(editor, true) },
    { label: 'Delete', run: () => void editor.recordings.remove(path) },
  )
}

/** Those that someone has just made, or wants to have tried again. They hear what becomes of these. */
const asked = new Set<string>()
/** How many recordings are not finished yet. */
let held = 0
/** A call can end a part of a recording. Nobody writes that down before the rest is there. Returns how to go on. */
export function hold() {
  held++
  let on = true
  return () => {
    if (on) held--
    on = false
  }
}
/** Write down all that wait, the oldest first. */
export async function writeDown(editor: PluginEditor, ...paths: string[]): Promise<void> {
  for (const path of paths) {
    asked.add(path)
    given.delete(path)
  }
  if (held) return
  if (working) return void (again = true)
  working = true
  clearTimeout(retry)
  let some = false
  try {
    some = await writeAll(editor)
  } finally {
    asked.clear()
    turn()
    working = false
    if (some) void sortMessages(editor, true)
    if (again) {
      again = false
      void writeDown(editor)
    }
  }
}
/** Tells whether the stream has new words. */
async function writeAll(editor: PluginEditor) {
  const { recordings, notify, speech } = editor
  const say = (...args: Parameters<typeof notify>) => {
    if (asked.size) notify(...args)
    return false
  }
  await recordings.ready()
  const waiting = () =>
    recordings
      .list()
      .filter(
        ({ path, state, final }) =>
          state === 'waiting' && (asked.has(path) || (!final && !given.has(path))),
      )
      .reverse()
  if (!waiting().length) return false
  if (!navigator.onLine)
    return say('Your recording is saved. It is written down when you are online again.')
  keyless = !(await speech.ready())
  if (keyless)
    return say(
      'Your recording is saved. The agent writes it down as soon as it has a key.',
      addKey(editor),
    )
  say('Writing down your words…')
  let some = false
  await alone(async () => {
    await recordings.refresh()
    for (const one of waiting()) {
      const { path } = one
      const news = asked.delete(path)
      turn(path)
      try {
        const written = await write(editor, one, news)
        failures = 0
        some ||= !!written
        if (written === false && news) tell(editor, path)
      } catch (error) {
        const { passes, status = 0 } = error as { passes?: boolean; status?: number }
        // It can be too long, or of a kind that no model knows.
        const final = [400, 413, 415, 422].includes(status)
        await recordings.update(path, { problem: explain(error), final })
        if (news && recordings.get(path)) tell(editor, path)
        if (passes) later(editor)
        else given.add(path)
        // The others would have the same problem.
        if (passes || (status > 400 && status < 404)) break
      }
    }
  })
  return some
}
/** What needed a key can go on. */
export function goOn(editor: PluginEditor) {
  given.clear()
  void writeDown(editor)
}
/** Try again after a minute, and then less and less often. */
function later(editor: PluginEditor) {
  retry = setTimeout(() => void writeDown(editor), 60000 * 3 ** Math.min(failures++, 4))
}
/** Another window may be at it. */
const alone = (work: () => Promise<void>) =>
  navigator.locks ? navigator.locks.request('folio:' + import.meta.env.BASE_URL + 'voice', work) : work()

/** How many wait for a key, and nothing else. */
export const waitForKey = ({ recordings }: PluginEditor) =>
  keyless ? recordings.list().filter(({ state, final }) => state === 'waiting' && !final).length : 0
/** Ask for the key that they wait for. */
export const addKey = (editor: PluginEditor) => ({
  label: 'Add key',
  run: () => void editor.speech.askForKey(why),
})

/** What is going on with a recording that no note mentions, for people. */
export function progressOf(
  editor: PluginEditor,
  { path, state, problem }: Recording,
): { text: string; again?: { label: string; run: () => void } } {
  if (path === current) return { text: 'Writing it down…' }
  if (state === 'elsewhere' || state === 'done')
    return {
      text: state === 'done' ? 'No note has its words' : 'From another device',
      again: {
        label: 'Write it down',
        async run() {
          await editor.recordings.update(path, { state: 'waiting', problem: undefined })
          await writeDown(editor, path)
        },
      },
    }
  if (!navigator.onLine) return { text: 'Waiting for the internet' }
  if (keyless) return { text: 'Waiting for an OpenRouter key', again: addKey(editor) }
  const again = { label: 'Try again', run: () => void writeDown(editor, path) }
  return { text: problem ?? 'Not written down yet', again }
}
