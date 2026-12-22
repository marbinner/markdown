import './diagram-environment'
import { renderMermaidSVG } from 'beautiful-mermaid'

self.onmessage = ({ data }: MessageEvent<{ id: number; text: string }>) => {
  try {
    const svg = renderMermaidSVG(data.text, {
      bg: '#f8fafb',
      fg: '#24353b',
      accent: '#137263',
      muted: '#627079',
      transparent: true,
      padding: 20,
      font: 'sans-serif',
    }).replace(/@import\s+url\([^)]*\);/g, '')
    // Keep SVG in an isolated image document. Never insert user-derived SVG
    // markup, CSS, or element IDs into the notebook or standalone export.
    self.postMessage({ id: data.id, src: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg) })
  } catch {
    self.postMessage({ id: data.id })
  }
}
