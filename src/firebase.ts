import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'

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
export const db = getFirestore(app)

if (emulated) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
}
