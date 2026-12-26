import { collection, onSnapshot } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { goalQueries, type Goal, type Request } from '../data/reach'
import { db } from '../firebase'
import { errorMessage } from '../ui'

/** A group's goals with other groups and, for its admin, who is waiting to join. */
export function useReach(gid: string, admin: boolean) {
  const [sides, setSides] = useState<Goal[][]>([[], []])
  const [requests, setRequests] = useState<Request[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const fail = (e: unknown) => setError(errorMessage(e))
    const stops = goalQueries(db, gid).map((q, side) =>
      onSnapshot(
        q,
        (snap) => {
          const found = snap.docs.map((d) => ({ code: d.id, ...d.data({ serverTimestamps: 'estimate' }) }) as Goal)
          setSides((before) => before.map((goals, i) => (i === side ? found : goals)))
        },
        fail,
      ),
    )
    return () => stops.forEach((stop) => stop())
  }, [gid])

  useEffect(() => {
    if (!admin) return
    return onSnapshot(
      collection(db, 'groups', gid, 'requests'),
      (snap) => setRequests(snap.docs.map((d) => ({ gid, ...d.data() }) as Request)),
      (e) => setError(errorMessage(e)),
    )
  }, [gid, admin])

  return { goals: sides.flat(), requests: admin ? requests : [], error }
}
