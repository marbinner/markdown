import type { Session } from './github'

export type Binding = Pick<Session, 'repo' | 'id'>
export type Encrypted = { key: CryptoKey; iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer }
// Older versions stored GitHub App sessions directly in the same IndexedDB entry.
export type StoredSession = Session | (Binding & { saved?: Encrypted })

export function binding({ repo, id }: Binding): Binding {
  return { repo, id }
}

function algorithm(context: string, iv: Encrypted['iv']) {
  const additionalData = new TextEncoder().encode(context)
  return { name: 'AES-GCM', iv, additionalData }
}

// Keep plaintext credentials out of the database. Scripts on this origin can
// still use the stored key, so only remember sessions on trusted devices.
export async function encrypt(context: string, value: string): Promise<Encrypted> {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = new TextEncoder().encode(value)
  const ciphertext = await crypto.subtle.encrypt(algorithm(context, iv), key, data)
  return { key, iv, ciphertext }
}

export async function decrypt(context: string, { key, iv, ciphertext }: Encrypted) {
  const data = await crypto.subtle.decrypt(algorithm(context, iv), key, ciphertext)
  return new TextDecoder().decode(data)
}

export async function seal(session: Session): Promise<StoredSession> {
  const { token, refresh, expires, repo, id } = session
  const saved = await encrypt(JSON.stringify([repo, id]), JSON.stringify({ token, refresh, expires }))
  return { ...binding(session), saved }
}

export async function restore(record: StoredSession): Promise<Session | undefined> {
  if ('token' in record) return record.token ? record : undefined
  if (!record.saved) return
  const data = await decrypt(JSON.stringify([record.repo, record.id]), record.saved)
  return { ...JSON.parse(data), ...binding(record) }
}
