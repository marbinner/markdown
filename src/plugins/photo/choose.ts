import type { PluginEditor } from '../../core/pluginEditor'
import { imageReader } from '../../agent/reader'
import { maxPictures } from '../../agent/images'
import { touch } from '../../core/config'
import { $, dialog, item, modal } from '../../ui/ui'
import { chooseImages, receiveImages } from '../../ui/photos'

type Place = NonNullable<ReturnType<PluginEditor['place']>>
export type Job = { photos: File[]; place: Place; keep: boolean }

/** The image that was copied last. Browsers ask for this, or show a button of their own. */
async function copiedImages() {
  const items = await navigator.clipboard.read()
  const images = items.flatMap((item) => {
    const type = item.types.find((type) => type.startsWith('image/'))
    return type ? item.getType(type) : []
  })
  return (await Promise.all(images)).map(
    (blob) => new File([blob], 'the copied image', { type: blob.type }),
  )
}

/** Come back when the list of models closes, unless someone goes on in a note. */
function comeBack(again: () => void) {
  let listed = false
  function moved({ target }: FocusEvent) {
    const place = target instanceof Element ? target.closest('#chat, #chat-panel')?.id : undefined
    // The list takes the focus when it opens, and gives it back to chat.
    if (place === 'chat-panel') listed = true
    else if (listed) {
      document.removeEventListener('focusin', moved)
      // The list is still closing.
      if (place) queueMicrotask(again)
    }
  }
  document.addEventListener('focusin', moved)
}

/** Ask for photos. Their text will go to where the cursor is now. */
export function choosePhotos(editor: PluginEditor, start: (job: Job) => void, kept = false) {
  const place = editor.place()
  if (!place) return
  modal(
    'Photo to LaTeX',
    `<div id="photo-to-text">
      <p>Writes down at your cursor what a page says, as text and formulas. It copies mistakes, too, and marks what it cannot read with [?].</p>
      <p class="error" role="alert"></p>
      <label class="check"><input type="checkbox"><span>Keep the photo below the text</span></label>
    </div>`,
  )
  const form = $('#photo-to-text')
  const problem = form.querySelector('.error')!
  const keep = form.querySelector('label')!
  const control = keep.querySelector('input')!
  control.checked = kept
  const closed = new AbortController()
  const { signal } = closed
  let chosen = false

  function take(photos: File[]) {
    if (!photos.length || chosen) return
    if (photos.length > maxPictures) {
      problem.textContent = 'Choose up to ' + maxPictures + ' photos at once.'
      return
    }
    chosen = true
    dialog.close()
    start({ photos, place: place!, keep: control.checked })
  }
  async function takeCopied() {
    const photos = await copiedImages().catch(() => [])
    if (photos.length) take(photos)
    else problem.textContent = 'There is no copied image. Copy one first, or choose a file.'
  }
  const pages = item('Take or choose photos', 'Several are read as pages, in order', () =>
    chooseImages(take),
  )
  keep.before(pages)
  if ('read' in (navigator.clipboard ?? {})) {
    const others = touch() ? 'From the clipboard' : 'Ctrl V and dropped files work, too'
    keep.before(item('Use the copied image', others, takeCopied))
  }
  const reader = imageReader(() => {
    dialog.close()
    comeBack(() => choosePhotos(editor, start, control.checked))
    editor.run('model images')
  })
  form.append(reader.line)
  void reader.check()
  pages.focus()
  receiveImages(document, take, signal)
  dialog.addEventListener(
    'close',
    () => {
      if (form.isConnected) return // An earlier dialog closed.
      closed.abort()
      if (!chosen) place.release()
    },
    { signal },
  )
}
