const aboutImages = /\bimages?\b|image_url|\bvision\b|multimodal/i
const imageAdvice = 'Choose a model for images with /image-model in chat.'
const advice: Record<string, string> = {
  401: 'Enter another key with /key.',
  402: 'Add credits at OpenRouter, or choose another model with /model.',
  429: 'Wait a moment, then try again.',
}

/**
 * Show what OpenRouter says about a failure instead of its raw answer. The trace
 * keeps that. `command` chooses the model that failed.
 */
export function explain(error: string, command = '/model') {
  // The words of the model client and of the browser, which help nobody.
  if (/^Connection error\.:/.test(error))
    return 'Could not reach OpenRouter. Check your internet connection, then try again.'
  if (/^Stream ended/.test(error)) return 'The answer broke off. Try again.'
  const [, status, json] = /^(\d{3}):?\s*(\{.*\})$/s.exec(error) ?? []
  try {
    const data = JSON.parse(json)
    const said = (data.error ?? data).message
    if (typeof said !== 'string') return error
    const hint = aboutImages.test(said) ? imageAdvice : advice[status]?.replace('/model', command)
    return [`OpenRouter: ${said.replace(/\.$/, '')} (${status}).`, hint].filter(Boolean).join(' ')
  } catch {
    return error
  }
}

/** The same without the commands of chat, for people who have not opened it. */
export const withoutCommands = (advice: string) =>
  advice.replace(/ with \/key\b/, '').replace(/ with \/(?:image-)?model\b/, ' in chat')

/** The agent reads one of these after the person said no. That is not a failure. */
export const refused = (result: string) => /^The user (did not allow|declined)/.test(result)
