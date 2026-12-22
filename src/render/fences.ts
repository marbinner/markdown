import type { Block } from './render'
import { logProblem } from '../core/problems'
import { highlight } from '../editor/languages'
import { renderCache } from './cache'

let worker: Worker | undefined
let nextId = 0
const pending = new Map<number, (src?: string) => void>()
function diagram(text: string): Promise<string | undefined> {
  if (
    text.length > 16000 ||
    !/^\s*(?:graph|flowchart|sequenceDiagram|classDiagram|erDiagram|stateDiagram(?:-v2)?|xychart(?:-beta)?)\b/i.test(
      text,
    )
  )
    return Promise.resolve(undefined)
  if (!worker) {
    worker = new Worker(new URL('./diagram.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => pending.get(data.id)?.(data.src)
    worker.onerror = (e) => {
      e.preventDefault()
      logProblem('The diagram worker failed', e)
      reset()
    }
  }
  function reset() {
    worker?.terminate()
    worker = undefined
    for (const finish of pending.values()) finish()
  }
  const id = ++nextId
  return new Promise((resolve) => {
    const timer = setTimeout(reset, 5000)
    pending.set(id, (src) => {
      clearTimeout(timer)
      pending.delete(id)
      resolve(src && '<img class="diagram" alt="Mermaid diagram" src="' + src + '">')
    })
    worker!.postMessage({ id, text })
  })
}

const cache = renderCache<Promise<string | undefined>>(32)
export async function renderFences(blocks: Block[]) {
  await Promise.all(
    blocks
      .filter((b) => b.fence)
      .map(async (block) => {
        const { name, text } = block.fence!
        if (text.length > 64000) return
        const key = name + '\n' + text
        try {
          const html = cache.get(key, () => (name === 'mermaid' ? diagram(text) : highlight(name, text)))
          block.html = (await html) ?? block.html
        } catch {
          // Offline, blocked worker, malformed diagram: keep the escaped source.
          cache.delete(key)
        }
      }),
  )
  cache.settle()
}
