import type { Session } from './github'

export type Binding = Pick<Session, 'repo' | 'id'>
type Encrypted = { key: CryptoKey; iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer }
// Older versions stored GitHub App sessions directly in the same IndexedDB entry.
export type StoredSession = Session | (Binding & { saved?: Encrypted })

export function binding({ repo, id }: Binding): Binding {
  return { repo, id }
}

function algorithm({ repo, id }: Binding, iv: Encrypted['iv']) {
  const additionalData = new TextEncoder().encode(JSON.stringify([repo, id]))
  return { name: 'AES-GCM', iv, additionalData }
}

// Keep plaintext credentials out of the database. Scripts on this origin can
// still use the stored key, so only remember sessions on trusted devices.
export async function seal(session: Session): Promise<StoredSession> {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const { token, refresh, expires } = session
  const data = new TextEncoder().encode(JSON.stringify({ token, refresh, expires }))
  const ciphertext = await crypto.subtle.encrypt(algorithm(session, iv), key, data)
  return { ...binding(session), saved: { key, iv, ciphertext } }
}

export async function restore(record: StoredSession): Promise<Session | undefined> {
  if ('token' in record) return record.token ? record : undefined
  if (!record.saved) return
  const { key, iv, ciphertext } = record.saved
  const data = await crypto.subtle.decrypt(algorithm(record, iv), key, ciphertext)
  return { ...JSON.parse(new TextDecoder().decode(data)), ...binding(record) }
}
