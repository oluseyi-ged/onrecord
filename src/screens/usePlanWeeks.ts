import { collection, getDocs } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { db } from '../firebase'

/** Ids of the weeks already ticked. A second tick is refused by the rules anyway. */
export function usePlanWeeks(uid: string, planId: string) {
  const [weeks, setWeeks] = useState<Set<string>>()
  useEffect(() => {
    getDocs(collection(db, 'users', uid, 'plans', planId, 'events')).then(
      (snap) => setWeeks(new Set(snap.docs.map((d) => d.id).filter((id) => id.startsWith('week-')))),
      () => setWeeks(new Set()),
    )
  }, [uid, planId])
  return weeks
}
