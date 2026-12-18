import { renderer } from './render'
let render: ReturnType<typeof renderer>
let macros: string
self.onmessage = ({ data }) => {
  try {
    if (!render || macros !== data.macros) {
      render = renderer(data.macros)
      macros = data.macros
    }
    self.postMessage({ id: data.id, blocks: render(data.text) })
  } catch {
    self.postMessage({ id: data.id, error: 'Preview unavailable. Markdown source is preserved.' })
  }
}
