import type { documentRenderer, RenderInput, Block } from './render'
import type { Answer } from './render.worker'
import { logProblem } from '../core/problems'
import { Labels } from './equations'

/** An answer, nothing if that failed, or what went wrong on the way to one. */
type Reply = Answer | null | { where: string; error: unknown }

// Render in a worker, one request at a time. A blocked or failed worker falls
// back to the same parser the chat uses, without interrupting editing or export.
export function backgroundRenderer() {
  let worker: Worker | undefined
  let fallback: ReturnType<typeof documentRenderer> | undefined
  let previous: Block[] = []
  let turn: Promise<unknown> = Promise.resolve()

  function ask(input: RenderInput) {
    worker ??= new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' })
    const current = worker
    return new Promise<Answer | null>((resolve, reject) => {
      current.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (data && 'where' in data) logProblem(data.where, data.error)
        else resolve(data)
      }
      current.onmessageerror = reject
      current.onerror = (event) => {
        event.preventDefault()
        reject(event)
      }
      current.postMessage(input)
    })
  }
  async function answer(input: RenderInput): Promise<Answer | null> {
    if (!fallback) {
      try {
        return await ask(input)
      } catch (error) {
        logProblem('The preview worker failed', error)
        worker?.terminate()
        worker = undefined
        fallback = (await import('./render')).documentRenderer()
      }
    }
    const labels = new Labels()
    return { blocks: fallback(input, labels), labels }
  }
  function send(input: RenderInput) {
    const next = turn.then(() => answer(input))
    turn = next.catch(() => {})
    return next
  }
  return {
    /** Draw the open note. */
    async render(input: RenderInput) {
      const reply = await send(input)
      // Always advance the baseline of the worker, even for superseded requests.
      previous = reply?.blocks.map((block, i) => block ?? previous[i]) ?? []
      return reply && previous
    },
    /** Draw some lines of any note, and list all its labels with their numbers. */
    async look(input: RenderInput & Required<Pick<RenderInput, 'only'>>) {
      const reply = await send(input)
      return { blocks: (reply?.blocks ?? []) as Block[], labels: reply?.labels ?? new Labels() }
    },
  }
}
