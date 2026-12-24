import type { AssistantMessage, Message, UserMessage } from '@earendil-works/pi-ai'
import { estimateMessageTokens } from '@earendil-works/pi-ai/utils/estimate'
import type { EditorSnapshot } from '../core/editorContext.ts'
import { countImages, picturesOf, type Picture } from './images.ts'
import type { Entry, Summary } from './notebook.ts'

export function user(content: string): UserMessage {
  return { role: 'user', content, timestamp: Date.now() }
}

export function plain(message: Message) {
  if (typeof message.content === 'string') return message.content
  return message.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
}

/** The editor says this, not the person, after a reply that was too long. */
export const goOn =
  '[Editor event] Your last reply reached the length limit, which includes thinking, and was cut off. Go on exactly where it stopped. Do not repeat what is there or comment on the cut. Think briefly.'
export const isGoOn = (m: { role: string; content?: unknown }) => m.role === 'user' && m.content === goOn

/** All there was room for in this reply was thinking. The model never sees it again. */
const onlyThinking = (m: Message): m is AssistantMessage =>
  m.role === 'assistant' &&
  m.content.every((b) => b.type === 'thinking' || (b.type === 'text' && !b.text.trim()))

/** Leave out requests to go on that nothing came of. The next message is about something else. */
export function dropOldGoOn(messages: Message[]) {
  return messages.filter((m, i) => {
    if (!isGoOn(m)) return true
    const next = messages.slice(i + 1).find((later) => !onlyThinking(later))
    return next?.role !== 'user'
  })
}

const editorPrefix = 'Editor context: '
const oldBrief =
  '[The instructions and the text for this are left out here. Read the note for what it says now.]'

/** The place in the note, with the comment that is there. */
export type ChatContext = EditorSnapshot & { comment?: { id: string; passage: string; text: string } }

/**
 * What someone asks, with the place in the note. The text comes last, and the
 * chat shows it with the pictures. The `brief` is for the agent only.
 */
export function editorPrompt(
  text: string,
  context: ChatContext,
  { brief = '', pictures = [] }: { brief?: string; pictures?: Picture[] } = {},
): UserMessage {
  return {
    role: 'user',
    timestamp: Date.now(),
    content: [
      { type: 'text', text: editorPrefix + JSON.stringify(context) },
      ...(brief ? [{ type: 'text' as const, text: brief }] : []),
      ...pictures,
      ...(text ? [{ type: 'text' as const, text }] : []),
    ],
  }
}

/** What the person typed, without the editor context. */
export function promptText(m: Message) {
  const last = typeof m.content === 'string' ? undefined : m.content.at(-1)
  if (last?.type === 'image') return ''
  return last?.type === 'text' ? last.text : plain(m)
}

// Unversioned snapshots are still present in older local transcripts.
export function readEditorContext(text: string) {
  if (!text.startsWith(editorPrefix)) return
  try {
    const value = JSON.parse(text.slice(editorPrefix.length))
    if (typeof value?.path === 'string' && Number.isInteger(value.line))
      return value as Pick<ChatContext, 'path' | 'line'> & Partial<ChatContext>
  } catch {
    // Leave malformed messages untouched in the trace and replay.
  }
  return undefined
}

/** The note that was open when someone asked. The answer is about that one. */
export function noteAsked({ content }: UserMessage) {
  const [first] = content
  return typeof first === 'object' && first.type === 'text'
    ? readEditorContext(first.text)?.path
    : undefined
}

// Keep only the newest automatic excerpts. Preserve the original local trace
// and the user's explicit selections in earlier requests.
export function latestEditorContext(messages: Message[]) {
  let latest = true
  let briefed = false
  const result = messages.slice()
  for (let i = result.length - 1; i >= 0; i--) {
    const m = result[i]
    if (m.role !== 'user' || typeof m.content === 'string' || m.content.length < 2) continue
    const [first, ...rest] = m.content
    if (first.type !== 'text') continue
    const context = readEditorContext(first.text)
    if (!context) continue
    // A brief can hold a whole note. Only the last one is still about what is there.
    const [brief] = rest.length > 1 ? rest : []
    if (brief?.type === 'text') {
      if (briefed) rest[0] = { type: 'text', text: oldBrief }
      briefed = true
    }
    if (latest) {
      latest = false
      continue
    }
    const { version, path, line, lines, selection, comment } = context
    const text = editorPrefix + JSON.stringify({ version, path, line, lines, selection, comment })
    result[i] = { ...m, content: [{ type: 'text', text }, ...rest] }
  }
  return result
}

// Only render text the provider explicitly shared. A signature can contain opaque replay data.
export function reasoning(message: Pick<AssistantMessage, 'content'>) {
  return message.content
    .flatMap((b) => (b.type === 'thinking' && !b.redacted && b.thinking ? [b.thinking] : []))
    .join('\n')
}

// Only replay conversation messages. Local undo records and raw request traces stay on this device.
export function history(log: Entry[]) {
  const messages: Message[] = []
  let summary: Summary | undefined
  for (const e of log) {
    if ((e.kind === 'message' || e.kind === 'summary') && e.aside) continue
    if (e.kind === 'summary') summary = e
    if (e.kind === 'undo') {
      const undid = 'User undid agent changes to ' + JSON.stringify(e.paths) + '. Read before editing.'
      const removed = `User removed comments that you left: ${e.comments}.`
      const restored = `User brought back comments that you changed or removed: ${e.restored}.`
      const events = [e.paths.length && undid, e.comments && removed, e.restored && restored]
      if (events.some(Boolean))
        messages.push(user(['[Editor event]', ...events].filter(Boolean).join(' ')))
    }
    if (e.kind === 'sorted')
      messages.push(
        user(
          `[Editor event] The user’s stream of thought was sorted into ${JSON.stringify(e.paths)}. The original words are in ${JSON.stringify(e.archive)}. Read before editing.`,
        ),
      )
    if (e.kind !== 'message') continue
    const m = e.message
    if (
      m.role === 'system' ||
      (m.role === 'assistant' && (m.stopReason === 'error' || m.stopReason === 'aborted'))
    )
      continue
    messages.push(m)
  }
  // After a reload in the middle of tool execution, report any unanswered
  // calls without executing them again or leaving invalid tool-call pairs.
  const active = messages.slice(summary?.count ?? 0)
  for (let i = 0; i < active.length; i++) {
    const m = active[i]
    if (m.role !== 'assistant') continue
    const answered = new Set<string>()
    for (let j = i + 1; j < active.length; j++) {
      const result = active[j]
      if (result.role !== 'toolResult') break
      answered.add(result.toolCallId)
    }
    active[i] = {
      ...m,
      content: m.content.map((b) =>
        b.type === 'toolCall' && !answered.has(b.id)
          ? {
              type: 'text',
              text:
                '[Interrupted ' + b.name + ' call. Result unknown. Read files again before editing.]',
            }
          : b,
      ),
    }
  }
  return { active, summary }
}

/** Whether the latest images still wait for an answer, because it failed or was stopped. */
export function imagesWait(log: Entry[]) {
  const { active } = history(log)
  const answered = active.findLastIndex(({ role }) => role === 'assistant')
  return active.slice(answered + 1).some((m) => picturesOf(m).length)
}

export function summaryMessage(text: string) {
  return user('Summary of earlier conversation (historical context):\n' + text)
}

/** What goes out again, to estimate its size. Every message keeps its place. */
export function withoutLostThinking(messages: Message[]) {
  const none = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 }
  return messages.map((m) =>
    onlyThinking(m) ? { ...m, content: [], usage: { ...m.usage, ...none } } : m,
  )
}

/** Where the question starts whose answer has to go on, if that is what comes next. */
export function questionToGoOn(messages: Message[]) {
  const last = messages.at(-1)
  const asked = messages.findLastIndex((m) => m.role === 'user' && !isGoOn(m))
  if (!last || !isGoOn(last) || asked < 0) return undefined
  // It has used tools since. Then the usual cut leaves enough of its work.
  return messages.slice(asked).some(({ role }) => role === 'toolResult') ? undefined : asked
}

// A cut is legal only between complete tool rounds. Keep the newest exchanges
// verbatim, even when a single request spans many rounds of tool use.
export function compactionCut(messages: Message[], keepTokens: number) {
  let cut = messages.length,
    tokens = 0
  while (
    cut > 0 &&
    (tokens < keepTokens || cut === messages.length || messages[cut]?.role === 'toolResult')
  ) {
    tokens += estimateMessageTokens(messages[--cut])
  }
  return cut
}

export function serializeForSummary(messages: Message[]) {
  return messages
    .filter((m) => !isGoOn(m))
    .map((m) => {
      if (m.role === 'assistant')
        return (
          'assistant: ' +
          plain(m) +
          '\n' +
          m.content
            .filter((b) => b.type === 'toolCall')
            .map((b) => b.name + ' ' + JSON.stringify(b.arguments))
            .join('\n')
        )
      if (m.role === 'toolResult')
        return m.toolName + (m.isError ? ' error' : ' result') + ': ' + plain(m)
      const images = picturesOf(m).length
      return m.role + ': ' + (images ? '[' + countImages(images) + '] ' : '') + plain(m)
    })
    .join('\n\n')
}
