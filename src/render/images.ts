/** Whether a note shows the image at an address, rather than its description. */
export const isShown = (src: string) =>
  src === 'gaussian.svg' || /^data:image\/(png|gif|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(src)

/** `![Plot|400](...)` shows an image 400 pixels wide. */
export function imageSize(text: string) {
  const [, alt, width] = /^([^]*?)(?:\|\s*(\d{1,4})(?:x\d+)?\s*)?$/.exec(text)!
  return { alt: alt.trim(), width: Number(width) || undefined }
}
