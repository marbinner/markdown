import type { Plugin } from '../../core/plugin'

function count(text: string) {
  const words = text.replace(/!\[[^\]]*\]\([^)]+\)/g, '').match(/[\p{L}\d]+/gu)?.length ?? 0
  return words + ' word' + (words === 1 ? '' : 's')
}

export const wordCount: Plugin = {
  id: 'word-count',
  label: 'Word count',
  description: 'Shows the length of the note in the bottom bar.',
  start(editor) {
    const item = editor.status('words')
    let timer: ReturnType<typeof setTimeout>
    function update() {
      clearTimeout(timer)
      timer = setTimeout(() => (item.textContent = count(editor.text())), 180)
    }
    editor.on('note.opened', update)
    editor.on('document.changed', update)
    update()
    return () => clearTimeout(timer)
  },
}
