import { relativePath, resolveLink } from './links.ts'
import { isoDay, streamPath } from './stream.ts'

// A voice message is a sound file next to the archive of the stream of thought.
// Notes lead to it with an ordinary link, which the editor shows as a player.

const folder = 'Stream of thought/Recordings/'
/** What browsers record and people share, by the end of the file name. */
const types: Record<string, string> = {
  webm: 'audio/webm',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  aac: 'audio/aac',
  flac: 'audio/flac',
}
const endOf = (path: string) => /\.([^./]+)$/.exec(path)?.[1].toLowerCase() ?? ''
/** The end of a file name for a type such as “audio/webm;codecs=opus”. */
export function endFor(type: string) {
  const plain = type
    .split(';')[0]
    .trim()
    .toLowerCase()
    .replace('audio/x-', 'audio/')
    .replace('video/', 'audio/')
  return Object.keys(types).find((end) => types[end] === plain || plain === 'audio/' + end)
}
export const typeOf = (path: string) => types[endOf(path)] ?? 'audio/mp4'

/** Whether a file in the repository, or what a link leads to, is a voice message. */
export const isRecording = (path: string) =>
  path.startsWith(folder) &&
  !path.slice(folder.length).includes('/') &&
  Object.hasOwn(types, endOf(path))

const two = (n: number) => String(n).padStart(2, '0')
/** A name that tells when someone said it, such as “2026-12-25-140512.webm”. */
export function recordingPath(time: Date, type: string, used: { has(path: string): boolean }) {
  const clock = [time.getHours(), time.getMinutes(), time.getSeconds()].map(two).join('')
  const stem = `${folder}${isoDay(time)}-${clock}`
  const end = '.' + (endFor(type) ?? 'm4a')
  for (let n = 1; ; n++) {
    const path = stem + (n > 1 ? '-' + n : '') + end
    if (!used.has(path)) return path
  }
}
/** When someone said it. */
export function saidAt(path: string) {
  const [, ...parts] =
    /^(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)(\d\d)/.exec(path.slice(folder.length))?.map(Number) ?? []
  const [year, month, day, hours, minutes, seconds] = parts
  return year ? new Date(year, month - 1, day, hours, minutes, seconds) : undefined
}

/** Such as “0:42” or “1:02:03”. */
export function duration(seconds: number) {
  const all = Math.max(0, Math.round(seconds))
  const [hours, minutes] = [Math.floor(all / 3600), Math.floor(all / 60) % 60]
  return [...(hours ? [hours, two(minutes)] : [minutes]), two(all % 60)].join(':')
}

/** The names of all recordings that these notes lead to. */
export function recordingNames(notes: Iterable<{ text: string }>) {
  const found = new Set<string>()
  for (const { text } of notes) {
    // Most notes have none, and this is faster than looking for a link.
    if (!text.includes('Recordings/')) continue
    for (const [, name] of text.matchAll(/Recordings\/([^)\s>#]+)/g)) {
      try {
        found.add(decodeURI(name))
      } catch {
        // This is no name of a file.
      }
    }
  }
  return found
}

export type Voice = { path: string; seconds: number }
const name = 'Voice message'
/** The link that stands above the words of a voice message. */
export const voiceLink = ({ path, seconds }: Voice, from = streamPath) =>
  `[${name} · ${duration(seconds)}](${relativePath(from, path)})`

/** The length that the text of such a link tells. */
export function secondsIn(text: string) {
  const [time] = /(?:\d+:)?\d+:\d\d/.exec(text) ?? []
  return time ? time.split(':').reduce((sum, part) => 60 * sum + Number(part), 0) : 0
}
/** The voice message that a paragraph consists of, if there is nothing else in it. */
export function voiceIn(paragraph: string, from = streamPath): Voice | undefined {
  const [, text, href] = /^\s*\[([^\]\n]*)\]\(<?([^()\s>]+)>?\)\s*$/.exec(paragraph) ?? []
  const target = href ? resolveLink(from, href) : undefined
  if (!target || !('path' in target) || !isRecording(target.path)) return
  return { path: target.path, seconds: secondsIn(text) }
}
