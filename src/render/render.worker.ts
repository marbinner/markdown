import { logProblem, passProblems } from '../core/problems'
import { equationsOf, Labels } from './equations'
import { documentRenderer, type RenderInput, type Block } from './render'

/** Blocks that are the same as the last time are null. */
export type Answer = { blocks: (Block | null)[]; labels: ReadonlyMap<string, string | undefined> }

const render = documentRenderer()
let previous: Block[] = []
const answer = (value: Answer | null) => self.postMessage(value)
passProblems((where, error) => self.postMessage({ where, error }))
self.onmessage = ({ data }: MessageEvent<RenderInput>) => {
  const labels = new Labels()
  try {
    const blocks = render(data, labels)
    // This is not the open note.
    if (data.only) return answer({ blocks, labels })
    // KaTeX can produce megabytes of markup. A single-line edit normally
    // needs just one new block, even when every formula remains in view.
    const changed = blocks.map((block, i) => {
      const last = previous[i]
      return last &&
        block.line === last.line &&
        block.endLine === last.endLine &&
        !block.fence &&
        !last.fence &&
        !block.heading &&
        !last.heading &&
        block.html === last.html &&
        JSON.stringify(equationsOf(block)) === JSON.stringify(equationsOf(last))
        ? null
        : block
    })
    answer({ blocks: changed, labels })
    previous = blocks
  } catch (error) {
    logProblem('Preview failed', error)
    if (!data.only) previous = []
    answer(null)
  }
}
