import { getRedirectResult, onAuthStateChanged, type User } from 'firebase/auth'
import { doc, onSnapshot } from 'firebase/firestore'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Person, Profile } from './data/groups'
import { auth, db } from './firebase'
import { errorMessage } from './ui'

interface Session {
  /** undefined while loading, null when signed out */
  user: User | null | undefined
  /** undefined while loading, null when the person hasn't chosen a name yet */
  profile: Profile | null | undefined
  error: string | null
}

const SessionContext = createContext<Session>({ user: undefined, profile: undefined, error: null })

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>()
  const [profile, setProfile] = useState<Profile | null>()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getRedirectResult(auth).catch((e: unknown) => setError(errorMessage(e)))
    return onAuthStateChanged(auth, (next) => {
      setProfile(undefined)
      setUser(next)
    })
  }, [])

  useEffect(() => {
    if (!user) return
    return onSnapshot(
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
