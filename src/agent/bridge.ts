import { $, dialog, message, notify } from '../ui/ui'
import type { Host, Opening, SortJob } from './chat'
import type { PhotoJob } from './photoText'

type Chat = Awaited<ReturnType<typeof import('./chat').createChat>>
type EditorHost = Omit<Host, 'notes' | 'trace'>

// Keep the chat runtime off the startup path. The trace has its own read-only window.
export function connectAgent(host: EditorHost) {
  let traceWindow: Window | null = null
  function openTrace() {
    if (traceWindow && !traceWindow.closed) {
      traceWindow.focus()
      return
    }
    traceWindow = window.open(new URL('./?trace', location.href), '_blank', 'popup,width=820,height=850')
    if (!traceWindow) notify('Allow pop-ups for this site to open the agent trace.')
    else traceWindow.opener = null
  }
  let panel: Chat | undefined
  let chat: Promise<Chat> | undefined
  async function load() {
    try {
      chat ??= import('./chat').then(({ createChat }) =>
        createChat({
          ...host,
          notes: host.store.notes,
          trace: openTrace,
        }),
      )
      return (panel = await chat)
    } catch (e) {
      chat = undefined
      throw new Error('Could not open the agent. ' + message(e), { cause: e })
    }
  }
  async function open(opening?: Opening) {
    try {
      const panel = await load()
      if (!dialog.open) panel.open(opening)
    } catch (e) {
      notify(message(e))
    }
  }
  /** Let the agent comment on the open note, without the chat. */
  async function comment(command: string) {
    // Someone may go to another note before the agent is ready.
    const place = host.context()
    try {
      const chat = await load()
      if (!dialog.open) await chat.comment(command, place)
    } catch (e) {
      notify(message(e))
    }
  }
  /** Let the agent sort the stream of thought into the notes, without the chat. */
  async function sort(job: SortJob) {
    try {
      await (await load()).sort(job)
    } catch (e) {
      notify(message(e))
    }
  }
  /** Take back what the agent did last, without the chat. */
  async function undo() {
    try {
      await (await load()).undo()
    } catch (e) {
      notify(message(e))
    }
  }
  $('#agent-status').onclick = () => void open()

  return {
    open,
    comment,
    sort,
    undo,
    close: () => panel?.close(),
    trace: openTrace,
    transcribe: async (job: PhotoJob) => (await load()).transcribe(job),
    /** Write down voice messages. */
    speech: {
      ready: async () => (await load()).hasKey(),
      async askForKey(why: string) {
        const chat = await load()
        // Chat would open behind it.
        if (dialog.open) dialog.close()
        chat.askForKey(why)
      },
      writeDown: async (...args: Parameters<Chat['hear']>) => (await load()).hear(...args),
    },
    configure: () => panel?.configure(),
    refreshAccess: () => panel?.refreshAccess(),
  }
}
