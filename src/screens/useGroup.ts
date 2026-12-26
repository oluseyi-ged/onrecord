import { collection, doc, onSnapshot, orderBy, query } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { isDenied, type Group, type Member } from '../data/groups'
import { db, watchDoc } from '../firebase'
import { errorMessage } from '../ui'

/** Live while the screen is open. `group` is null once it's gone or you're out of it. */
export function useGroup(gid: string) {
  const [group, setGroup] = useState<Group | null>()
  const [members, setMembers] = useState<Member[]>()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const fail = (e: unknown) => (isDenied(e) ? setGroup(null) : setError(errorMessage(e)))
    const stopGroup = watchDoc(
      doc(db, 'groups', gid),
      (snap) => setGroup(snap.exists() ? ({ id: gid, ...snap.data() } as Group) : null),
      fail,
    )
    const stopMembers = onSnapshot(
      query(collection(db, 'groups', gid, 'members'), orderBy('joinedAt')),
      (snap) => setMembers(snap.docs.map((d) => d.data({ serverTimestamps: 'estimate' }) as Member)),
      fail,
    )
    return () => {
      stopGroup()
      stopMembers()
    }
  }, [gid])

  return { group, members, error }
}
