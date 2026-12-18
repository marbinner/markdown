import { documentRenderer, type RenderInput } from './render'

const render = documentRenderer()
self.onmessage = ({ data }: MessageEvent<RenderInput>) => {
  try {
    self.postMessage(render(data))
  } catch {
    self.postMessage(null)
  }
}
