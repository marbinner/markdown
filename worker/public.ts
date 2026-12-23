// Public GitHub App registration shared by the editor and the token exchange.
// CLIENT_SECRET belongs only in Cloudflare's secret storage.
export const clientId = 'Iv23liHCiYGj1To58N0y'
export const callbackUrl = 'https://marbinner.github.io/markdown/'
/** Where the token exchange runs for the address above. */
export const signInService = 'https://markdown-auth.marbinner.workers.dev'
