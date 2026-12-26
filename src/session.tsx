import { getRedirectResult, onAuthStateChanged, type User } from 'firebase/auth'
import { doc } from 'firebase/firestore'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Person, Profile } from './data/groups'
import { auth, db, forgetDevice, watchDoc } from './firebase'
import { errorMessage } from './ui'

interface Session {
  /** undefined while loading, null when signed out */
  user: User | null | undefined
  /** undefined while loading, null when the person hasn't chosen a name yet */
  profile: Profile | null | undefined
  error: string | null
}

const SIGNED_IN = 'onrecord-signed-in'
const SessionContext = createContext<Session>({ user: undefined, profile: undefined, error: null })

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>()
  const [profile, setProfile] = useState<Profile | null>()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getRedirectResult(auth).catch((e: unknown) => setError(errorMessage(e)))
    let here = false
    return onAuthStateChanged(auth, (next) => {
      // Signed out here, in another tab, or deleted elsewhere: nothing stays on this device.
      // The flag catches a sign-out that happened while the app was closed.
      if (!next && (here || localStorage.getItem(SIGNED_IN))) {
        localStorage.removeItem(SIGNED_IN)
        void forgetDevice()
        return
      }
      here = !!next
      if (next) localStorage.setItem(SIGNED_IN, '1')
      setProfile(undefined)
      setUser(next)
    })
  }, [])

  useEffect(() => {
    if (!user) return
    return watchDoc(
      doc(db, 'users', user.uid),
      (snap) => setProfile(snap.exists() ? (snap.data() as Profile) : null),
      (e) => setError(errorMessage(e)),
    )
  }, [user])

  return <SessionContext value={{ user, profile, error }}>{children}</SessionContext>
}

export const useSession = () => useContext(SessionContext)

/** For screens behind the sign-in gate, where both are known to exist. */
export function useMe(): { person: Person; profile: Profile } {
  const { user, profile } = useSession()
  if (!user || !profile) throw new Error('useMe used outside the sign-in gate')
  return { person: { uid: user.uid, name: profile.name, photo: profile.photo }, profile }
}
