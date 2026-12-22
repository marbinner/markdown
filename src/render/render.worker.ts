import { equationsOf } from './equations'
import { documentRenderer, type RenderInput, type Block } from './render'

const render = documentRenderer()
let previous: Block[] = []
self.onmessage = ({ data }: MessageEvent<RenderInput>) => {
  try {
    const blocks = render(data)
    // KaTeX can produce megabytes of markup. A single-line edit normally
    // needs just one new block, even when every formula remains in view.
    self.postMessage(
      blocks.map((block, i) => {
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
      }),
    )
    previous = blocks
  } catch {
    previous = []
    self.postMessage(null)
  }
}
