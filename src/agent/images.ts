import type { ImageContent, Message } from '@earendil-works/pi-ai'

// An embedded image is tens of thousands of characters that nobody reads. Leave
// its data out of what the agent and the chat show, and never save the stand-in.
const imageData = /(data:image\/[\w.+-]+;base64,)[\w+/=]{64,}/g
const omitted = '[image data omitted]'

export const withoutImages = (text: string) => text.replace(imageData, '$1' + omitted)

export function keepImages(text: string) {
  if (text.includes(omitted))
    throw new Error('Keep embedded images. Use edit on the text around them and leave their data alone.')
}

/** An image that someone sent, with a small copy that stays in the chat. */
export type Picture = ImageContent & { thumb?: string }

/** As many go into one message. A request repeats those of earlier messages until it has as many. */
export const maxPictures = 8

export const picturesOf = ({ content }: Message): Picture[] =>
  typeof content === 'string' ? [] : content.filter((block) => block.type === 'image')

export const countImages = (count: number) => (count === 1 ? '1 image' : count + ' images')

/** Replace the images of older messages by a remark. */
export function latestPictures(messages: Message[]) {
  let seen = 0
  return messages
    .toReversed()
    .map((m): Message => {
      const pictures = picturesOf(m)
      const count = pictures.length
      const old = seen >= maxPictures || pictures.some(({ data }) => !data)
      seen += count
      if (!count || !old || m.role !== 'user' || typeof m.content === 'string') return m
      const rest = m.content.filter(({ type }) => type !== 'image')
      const remark = '[' + countImages(count) + ' from earlier, no longer attached]'
      return { ...m, content: [...rest, { type: 'text', text: remark }] }
    })
    .reverse()
}
