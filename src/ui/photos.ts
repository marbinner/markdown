// Pictures that someone pastes, drops or chooses, for notes and for the agent.

const longest = 1600 // pixels
const small = 100_000 // bytes
const embeddable = /^image\/(png|jpeg|gif|webp)$/
// A phone writes down where and when a photo was taken, and with what. Nobody
// sees that in a note, so it must not come along.
const details =
  /(?:Exif\0\0|eXIf|EXIF[^]{1,8}?)(?:II|MM)|ns\.adobe\.com\/xap|com\.adobe\.xmp|Raw profile type|Photoshop 3\.0/
// The chunks that say so come first in a PNG or WebP file.
const moves = (type: string, content: string) =>
  type === 'image/gif' || /acTL|ANIM/.test(content.slice(0, 65536))

async function decode(file: Blob) {
  const img = new Image()
  img.src = URL.createObjectURL(file)
  try {
    await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(img.src)
  }
}

type Look = {
  /** The longest side in pixels. */
  size: number
  quality: number
  /** Where the browser cannot write WebP, prefer small files to transparency. */
  photo?: boolean
}

/** A new picture with the same content, and nothing else that the file knew. */
async function redraw(img: HTMLImageElement, { size, quality, photo }: Look, scale = 1) {
  const { naturalWidth: width, naturalHeight: height } = img
  const fit = Math.min(size / Math.max(width, height), scale)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * fit))
  canvas.height = Math.max(1, Math.round(height * fit))
  const context = canvas.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  if (photo) {
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  context.drawImage(img, 0, 0, canvas.width, canvas.height)
  const encode = (type: string) =>
    new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Too large'))), type, quality),
    )
  const copy = await encode('image/webp')
  // Safari writes PNG instead, which is too large for photos.
  return copy.type !== 'image/webp' && photo ? encode('image/jpeg') : copy
}

/**
 * An image that is small enough to embed, in a format that every browser shows.
 * A photo has more pixels than any screen shows here, and every one of them
 * would end up in the note.
 */
export async function compact(file: Blob) {
  const look = { size: longest, quality: 0.9, photo: /jpe?g|hei[cf]/.test(file.type) }
  // A drawing without pixels stays sharp at any size.
  if (file.type === 'image/svg+xml') return redraw(await decode(file), look, Infinity)
  if (!embeddable.test(file.type)) return redraw(await decode(file), look)
  const content = await file.text()
  if (moves(file.type, content)) return file
  const tells = details.test(content)
  try {
    const img = await decode(file)
    const fits = Math.max(img.naturalWidth, img.naturalHeight) <= longest && file.size < small
    if (fits && !tells) return file
    // Screenshots of a Mac have details, too. Their text stays sharp this way.
    if (fits && file.type === 'image/png') look.quality = 1
    const copy = await redraw(img, look)
    return tells || copy.size < file.size ? copy : file
  } catch (error) {
    // The browser may not be able to redraw it, but it can still be embedded.
    if (tells) throw error
    return file
  }
}

/**
 * The same picture for a model, and a small one for people to recognize. Models
 * make larger ones smaller themselves, and handwriting stays legible.
 */
export async function forModel(file: Blob) {
  const img = await decode(file)
  const [full, thumb] = await Promise.all([
    redraw(img, { size: 2048, quality: 0.82, photo: true }),
    redraw(img, { size: 320, quality: 0.7, photo: true }),
  ])
  return { full, thumb }
}

const pictures = (files: Iterable<File> = []) =>
  [...files].filter(({ type }) => type.startsWith('image/'))
/** The images among the things that someone pastes or drops. */
export const imagesIn = (data: DataTransfer | null) => pictures(data?.files)

/** Take the images that someone pastes or drops on an element. */
export function receiveImages(
  target: GlobalEventHandlers,
  receive: (images: File[]) => void,
  signal?: AbortSignal,
) {
  function take(event: Event, data: DataTransfer | null) {
    const images = imagesIn(data)
    if (!images.length) return
    event.preventDefault()
    event.stopPropagation()
    receive(images)
  }
  target.addEventListener('paste', (event) => take(event, event.clipboardData), { signal })
  target.addEventListener('drop', (event) => take(event, event.dataTransfer), { signal })
  // Without this, the browser leaves the page and opens the file.
  function over(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }
  target.addEventListener('dragover', over, { signal })
}

/** Let someone choose images. On a phone this also offers the camera. */
export function chooseImages(receive: (images: File[]) => void) {
  const input = document.createElement('input')
  Object.assign(input, { type: 'file', accept: 'image/*', multiple: true, hidden: true })
  input.onchange = () => {
    input.remove()
    receive([...input.files!])
  }
  input.oncancel = () => input.remove()
  // Safari forgets a field that is not on the page. A dialog blocks the rest of it.
  const { body } = document
  ;(document.querySelector('dialog[open]') ?? body).append(input)
  input.click()
}
