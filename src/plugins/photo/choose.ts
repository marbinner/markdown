import type { PluginEditor } from '../../core/pluginEditor'
import { imageModel } from '../../agent/models'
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

/** Come back once there is another model for images, unless someone goes on in a note first. */
function comeBack(editor: PluginEditor, start: (job: Job) => void) {
  const model = imageModel()
  const stops = [
    editor.on('selection.changed', stop),
    editor.on('note.opened', stop),
    editor.on('settings.changed', () => {
      if (imageModel() === model) return
      stop()
      // The list of models has to close first.
      queueMicrotask(() => choosePhotos(editor, start))
    }),
  ]
  function stop() {
    for (const off of stops) off()
  }
}

/** Ask for photos. Their text will go to where the cursor is now. */
export function choosePhotos(editor: PluginEditor, start: (job: Job) => void) {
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
    start({ photos, place: place!, keep: keep.querySelector('input')!.checked })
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
    comeBack(editor, start)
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
