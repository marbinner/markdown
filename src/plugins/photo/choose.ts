import type { PluginEditor } from '../../core/pluginEditor'
import { imageReader } from '../../agent/reader'
import { maxPictures } from '../../agent/images'
import { touch } from '../../core/config'
import { $, dialog, item, modal, notify } from '../../ui/ui'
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

/** Ask for photos. Their text will go to where the cursor is now. */
export function choosePhotos(editor: PluginEditor, start: (job: Job) => void) {
  const place = editor.place()
  if (!place) return
  modal(
    'Photo to LaTeX',
    `<div id="photo-to-text">
      <p>Writes down at your cursor what a page says, as text and formulas. It copies mistakes, too, and marks what it cannot read with [?].</p>
      <label class="check"><input type="checkbox"><span>Keep the photo below the text</span></label>
    </div>`,
  )
  const form = $('#photo-to-text')
  const keep = form.querySelector('input')!
  const closed = new AbortController()
  let chosen = false

  function take(photos: File[]) {
    if (!photos.length || chosen) return
    if (photos.length > maxPictures) return notify('Choose up to ' + maxPictures + ' photos at once.')
    chosen = true
    dialog.close()
    start({ photos, place: place!, keep: keep.checked })
  }
  async function takeCopied() {
    const photos = await copiedImages().catch(() => [])
    if (photos.length) take(photos)
    else notify('There is no copied image. Copy one first, or choose a file.')
  }
  const reader = imageReader(() => {
    dialog.close()
    editor.run('model images')
  })
  const pages = item('Take or choose photos', 'Several are read as pages, in order', () =>
    chooseImages(take),
  )
  pages.autofocus = true
  form
    .querySelector('label')!
    .before(
      pages,
      ...('read' in (navigator.clipboard ?? {})
        ? [
            item(
              'Use the copied image',
              touch() ? 'From the clipboard' : 'Ctrl V and dropped files work, too',
              takeCopied,
            ),
          ]
        : []),
    )
  form.append(reader.line)
  void reader.check()
  pages.focus()
  receiveImages(document, take, closed.signal)
  const { signal } = closed
  dialog.addEventListener(
    'close',
    () => {
      closed.abort()
      if (!chosen) place.release()
    },
    { signal },
  )
}
