import { withoutImages } from './images.ts'

// Pi's onPayload hook receives the JSON request body after context compaction
// and provider translation. Never capture fetch options or authorization headers.
export type RequestEntry = {
  kind: 'request'
  purpose: 'chat' | 'compaction' | 'photo'
  prefix: number
  messages: string[]
  options?: string
}

// Each model round usually adds only a tool call and its result. Store that
// suffix and reuse the previous prefix instead of duplicating the whole chat.
export function requestHistory() {
  let previous: string[] = []
  let settings = '{}'
  return {
    capture(body: unknown, purpose: RequestEntry['purpose'], key: string): RequestEntry {
      const { messages, ...options } = body as { messages: unknown[] }
      // The chat has the images already, and every round would add them again.
      const encode = (value: unknown) =>
        withoutImages(JSON.stringify(value)).replaceAll(key, '[redacted]')
      const next = messages.map(encode)
      const params = encode(options)
      let prefix = 0
      while (prefix < next.length && previous[prefix] === next[prefix]) prefix++
      return {
        kind: 'request',
        purpose,
        prefix,
        messages: next.slice(prefix),
        options: settings === params ? undefined : params,
      }
    },
    append(entry: RequestEntry) {
      const messages = previous.slice(0, entry.prefix).concat(entry.messages)
      const options = entry.options ?? settings
      previous = messages
      settings = options
      // Expanding the raw payload can be expensive. Decode only on demand.
      return {
        length: messages.length,
        body: () => ({ ...JSON.parse(options), messages: messages.map((m) => JSON.parse(m)) }),
        matches: (q: string) =>
          options.toLowerCase().includes(q) || messages.some((m) => m.toLowerCase().includes(q)),
      }
    },
  }
}
