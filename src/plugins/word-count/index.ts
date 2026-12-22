import type { FeatureEditor } from '../../core/featureEditor'

export function wordCount(editor: Pick<FeatureEditor, 'on' | 'text' | 'status'>) {
  const item = editor.status('words')
  let timer: ReturnType<typeof setTimeout>
  function update() {
    clearTimeout(timer)
    timer = setTimeout(() => {
      const words =
        editor
          .text()
          .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
          .match(/[\p{L}\d]+/gu)?.length ?? 0
      item.textContent = words + ' word' + (words === 1 ? '' : 's')
    }, 180)
  }
  const offOpen = editor.on('note.opened', update)
  const offChange = editor.on('document.changed', update)
  update()
  return () => {
    offOpen()
    offChange()
    clearTimeout(timer)
    item.remove()
  }
}
