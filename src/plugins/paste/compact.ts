// A photo has more pixels than any screen shows here, and every one of them ends
// up in the note. Save a smaller copy.

const longest = 1600 // pixels
const small = 100_000 // bytes
const embeddable = /^image\/(png|jpeg|gif|webp)$/

async function animated(file: Blob) {
  if (file.type === 'image/gif') return true
  // The chunks that say so come first in a PNG or WebP file.
  return /acTL|ANIM/.test(await file.slice(0, 65536).text())
}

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

async function redraw(file: Blob) {
  const img = await decode(file)
  const { naturalWidth: width, naturalHeight: height } = img
  const fit = longest / Math.max(width, height)
  if (fit >= 1 && file.size < small && embeddable.test(file.type)) return file
  // A drawing without pixels stays sharp at any size.
  const scale = file.type === 'image/svg+xml' ? fit : Math.min(fit, 1)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  context.drawImage(img, 0, 0, canvas.width, canvas.height)
  const encode = (type: string) =>
    new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Too large'))), type, 0.9),
    )
  const copy = await encode('image/webp')
  // Safari writes PNG instead, which is too large for photos.
  if (copy.type !== 'image/webp' && file.type === 'image/jpeg') return encode('image/jpeg')
  return copy
}

/** An image that is small enough to embed, in a format that every browser shows. */
export async function compact(file: Blob) {
  if (!embeddable.test(file.type)) return redraw(file)
  if (await animated(file)) return file
  // The browser may not be able to redraw it, but it can still be embedded.
  const copy = await redraw(file).catch(() => file)
  return copy.size < file.size ? copy : file
}
