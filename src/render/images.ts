/** `![Plot|400](...)` shows an image 400 pixels wide. */
export function imageSize(text: string) {
  const [, alt, width] = /^([^]*?)(?:\|\s*(\d{1,4})(?:x\d+)?\s*)?$/.exec(text)!
  return { alt: alt.trim(), width: Number(width) || undefined }
}
