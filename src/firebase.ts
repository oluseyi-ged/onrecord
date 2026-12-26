import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth } from 'firebase/auth'
import {
  clearIndexedDbPersistence,
  connectFirestoreEmulator,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  type DocumentReference,
  type DocumentSnapshot,
  type FirestoreError,
} from 'firebase/firestore'
import * as lite from 'firebase/firestore/lite'

const env = import.meta.env
// The dev server with no config talks to the local emulators. Production always needs config.
const emulated = env.DEV && !env.VITE_FIREBASE_API_KEY

const app = initializeApp(
  emulated
    ? { apiKey: 'demo-key', authDomain: 'demo-onrecord.firebaseapp.com', projectId: 'demo-onrecord', appId: 'demo' }
    : {
        apiKey: env.VITE_FIREBASE_API_KEY,
        authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: env.VITE_FIREBASE_PROJECT_ID,
        appId: env.VITE_FIREBASE_APP_ID,
      },
)

export const auth = getAuth(app)
// Kept on the device so the app opens offline with what it last loaded.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
})

/** For the letter: same project, nothing cached. */
export const vault = lite.getFirestore(app)

if (emulated) {
  lite.connectFirestoreEmulator(vault, '127.0.0.1', 8080)
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
}

/** Removes what was kept on this device, then starts clean. */
export async function forgetDevice() {
  await terminate(db)
  // Refused while another tab has the app open; that tab still needs it.
  await clearIndexedDbPersistence(db).catch(() => {})
  location.assign('/')
}

/** Like onSnapshot, but "it isn't there" is only believed from the server, never from an empty cache. */
export const watchDoc = (ref: DocumentReference, next: (snap: DocumentSnapshot) => void, fail: (e: FirestoreError) => void) =>
  onSnapshot(
    ref,
    { includeMetadataChanges: true },
    (snap) => {
      if (snap.exists() || !snap.metadata.fromCache) next(snap)
    },
    fail,
  )
