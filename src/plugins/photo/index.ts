import type { Plugin } from '../../core/plugin'
import { progressRows } from './progress'
import './style.css'

let start: ReturnType<typeof progressRows> | undefined

export const photo: Plugin = {
  id: 'photo',
  label: 'Photo to LaTeX',
  description:
    'Writes down in your note what a photo of handwriting or print says, as text and formulas. It needs the agent and a model that reads images.',
  commands: {
    transcribe: {
      label: 'Photo to LaTeX',
      phrases:
        'handwriting, convert handwriting to text, handwritten notes, scan, scan a page, transcribe, OCR, image to LaTeX, picture to formula, photo to Markdown, photo to text, read a photo, whiteboard, blackboard, digitize',
      aliases: ['ocr'],
      async run(editor) {
        const { choosePhotos } = await import('./choose')
        choosePhotos(editor, (job) => start?.(job))
      },
    },
  },
  start(editor) {
    const running = new Set<AbortController>()
    start = progressRows(editor, running)
    return () => {
      start = undefined
      for (const stop of running) stop.abort()
    }
  },
}
