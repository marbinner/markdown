// An embedded image is tens of thousands of characters that nobody reads. Leave
// its data out of what the agent and the chat show, and never save the stand-in.
const imageData = /(data:image\/[\w.+-]+;base64,)[\w+/=]{64,}/g
const omitted = '[image data omitted]'

export const withoutImages = (text: string) => text.replace(imageData, '$1' + omitted)

export function keepImages(text: string) {
  if (text.includes(omitted))
    throw new Error('Keep embedded images. Use edit on the text around them and leave their data alone.')
}
