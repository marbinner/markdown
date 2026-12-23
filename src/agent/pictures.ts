import type { Store } from '../notebook/store'
import { dataUrl } from '../render/export'
import { forModel } from '../ui/photos'
import { maxPictures, picturesOf, type Picture } from './images'

export async function picture(file: File): Promise<Picture & { thumb: string }> {
  const { full, thumb } = await forModel(file)
  const [url, small] = await Promise.all([dataUrl(full), dataUrl(thumb)])
  return { type: 'image', mimeType: full.type, data: url.slice(url.indexOf(',') + 1), thumb: small }
}

/** Without a source, only the room for an image. */
export function drawPictures(thumbs: (string | undefined)[]) {
  const row = document.createElement('div')
  row.className = 'chat-pictures'
  for (const [i, src] of thumbs.entries()) {
    const img = document.createElement('img')
    if (src) img.src = src
    img.alt = 'Image ' + (i + 1)
    row.append(img)
  }
  return row
}

/** Keep only the images at full size that a request can still repeat. */
export const shrinkPictures = ({ db }: Pick<Store, 'db'>) => db.sure(() => shrink(db))
async function shrink(db: Store['db']) {
  const { store, done } = db.transaction('chat', 'readwrite')
  let seen = 0
  let cursor = await store.openCursor(null, 'prev')
  while (cursor) {
    const { value } = cursor
    const pictures = value.kind === 'message' ? picturesOf(value.message) : []
    if (pictures.length && seen >= maxPictures) {
      // Whatever is older was done before.
      if (!pictures[0].data) break
      for (const picture of pictures) picture.data = ''
      await cursor.update(value)
    }
    seen += pictures.length
    cursor = await cursor.continue()
  }
  await done
}
