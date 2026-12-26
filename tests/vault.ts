import { initializeApp } from 'firebase/app'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore/lite'

let made = 0

/** The cache-free client the letter uses, signed in as `uid` against the emulator. */
export function vault(uid: string) {
  const app = initializeApp({ projectId: 'demo-onrecord', apiKey: 'demo' }, `vault-${made++}`)
  const db = getFirestore(app)
  connectFirestoreEmulator(db, '127.0.0.1', 8080, { mockUserToken: { sub: uid } })
  return db
}
